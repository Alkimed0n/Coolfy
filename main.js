const { app, BrowserWindow, Tray, Menu, screen, nativeImage, session, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const POWERSHELL_EXE = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

const ALLOWED_CONTROLS = new Set(['prev', 'toggle', 'next']);

app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) app.quit();

let overlayWin, controlsWin, tray, smtcProc = null;
let smtcState = null, userHidden = false;
let lyricsCache = { key: null, lines: null };
let coverCache = { key: null, url: '' };
let updateState = 'idle', downloadPercent = 0, readyVersion = '', manualUpdateRequested = false;

function fetchWithTimeout(url, opts = {}, ms = 8000) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
}

function sendState(data) {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('state', data);
  if (controlsWin && !controlsWin.isDestroyed()) controlsWin.webContents.send('state', data);
}

// Eski sürümlerden kalma token dosyaları varsa temizle
function cleanupLegacyTokens() {
  for (const name of ['tokens.bin', 'tokens.json']) {
    try { fs.unlinkSync(path.join(app.getPath('userData'), name)); } catch {}
  }
}

// ---------- Win32 DWM & WS_EX_LAYERED koruması ----------
function getHwnd(w) {
  if (!w || w.isDestroyed()) return 0;
  const buf = w.getNativeWindowHandle();
  const val = buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
  return Number.isSafeInteger(val) && val > 0 ? val : 0;
}

function applyWin32Styles() {
  if (process.platform !== 'win32') return;
  const hOverlay = getHwnd(overlayWin);
  const hControls = getHwnd(controlsWin);
  if (!hOverlay && !hControls) return;
  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinFix {
  [StructLayout(LayoutKind.Sequential)] public struct MARGINS { public int l, r, t, b; }
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("dwmapi.dll")] public static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s);
  public static void Apply(long hwndVal, bool passThrough) {
    if (hwndVal <= 0) return;
    IntPtr h = new IntPtr(hwndVal);
    MARGINS m = new MARGINS { l = 0, r = 0, t = 0, b = 0 };
    DwmExtendFrameIntoClientArea(h, ref m);
    int ncrp = 1; DwmSetWindowAttribute(h, 2, ref ncrp, 4);
    int bd = 1; DwmSetWindowAttribute(h, 38, ref bd, 4);
    int ex = GetWindowLong(h, -20);
    ex |= 0x00080000;
    if (passThrough) ex |= 0x00000020; else ex &= ~0x00000020;
    SetWindowLong(h, -20, ex);
  }
}
"@
[WinFix]::Apply(${hOverlay}, $true)
[WinFix]::Apply(${hControls}, $false)
`;
  const enc = Buffer.from(ps, 'utf16le').toString('base64');
  execFile(POWERSHELL_EXE, ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { windowsHide: true }, () => {});
}

// ---------- Windows Yerel Medya Oturumu (SMTC) ----------
function startSmtcWatcher() {
  const parentPid = Math.trunc(process.pid);
  if (process.platform !== 'win32' || smtcProc || !Number.isSafeInteger(parentPid)) return;
  const ps = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$parentPid = ${parentPid}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  if (-not $t.Wait(1500)) { return $null }
  return $t.Result
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$sin = [Console]::OpenStandardInput()
$inBuf = New-Object byte[] 128
$readTask = $sin.ReadAsync($inBuf, 0, $inBuf.Length)
$tick = 0
while ($true) {
  if (($tick++ % 5) -eq 0) {
    if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { [Environment]::Exit(0) }
  }
  $s = $null
  try {
    $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1
    if (-not $s) {
      [Console]::Out.WriteLine('{"active":false}')
    } else {
      $info = $s.GetPlaybackInfo()
      $tl = $s.GetTimelineProperties()
      $mp = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      if (-not $mp -or -not $mp.Title) {
        [Console]::Out.WriteLine('{"active":false}')
      } else {
        $obj = @{
          active = $true
          playing = ($info.PlaybackStatus.ToString() -eq 'Playing')
          title = [string]$mp.Title
          artist = [string]$mp.Artist
          album = [string]$mp.AlbumTitle
          pos = [int][Math]::Max(0, $tl.Position.TotalMilliseconds)
          dur = [int][Math]::Max(0, $tl.EndTime.TotalMilliseconds)
          updatedAt = [long]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
        }
        [Console]::Out.WriteLine((ConvertTo-Json -Compress $obj))
      }
    }
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine('{"active":false}')
    [Console]::Out.Flush()
  }
  if ($readTask.Wait(900)) {
    $n = $readTask.Result
    if ($n -le 0) { [Environment]::Exit(0) }
    $raw = [System.Text.Encoding]::UTF8.GetString($inBuf, 0, $n)
    $readTask = $sin.ReadAsync($inBuf, 0, $inBuf.Length)
    try {
      if (-not $s) {
        $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1
      }
      if ($s) {
        foreach ($cmd in ($raw -split "\\r?\\n")) {
          $c = $cmd.Trim()
          if ($c -eq 'prev') { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
          elseif ($c -eq 'toggle') { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
          elseif ($c -eq 'next') { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
        }
        Start-Sleep -Milliseconds 120
      }
    } catch {}
  }
}
`;
  const enc = Buffer.from(ps, 'utf16le').toString('base64');
  smtcProc = spawn(POWERSHELL_EXE, ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buf = '';
  smtcProc.stdout.setEncoding('utf8');
  smtcProc.stdout.on('data', (chunk) => {
    buf += chunk;
    if (buf.length > 65536) buf = '';
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('{')) continue;
      try {
        smtcState = JSON.parse(line);
        handleLocalTick();
      } catch {}
    }
  });
  smtcProc.on('exit', () => { smtcProc = null; });
}

function stopSmtcWatcher() {
  if (smtcProc) {
    try { smtcProc.kill(); } catch {}
    smtcProc = null;
  }
}

function sendMediaCommand(action) {
  if (!ALLOWED_CONTROLS.has(action)) return;
  if (smtcProc && smtcProc.stdin && !smtcProc.stdin.destroyed) {
    try { smtcProc.stdin.write(action + '\n'); } catch {}
  }
}

ipcMain.on('control', (event, action) => {
  if (!controlsWin || controlsWin.isDestroyed() || event.sender !== controlsWin.webContents) return;
  if (typeof action !== 'string' || !ALLOWED_CONTROLS.has(action)) return;
  sendMediaCommand(action);
});

// ---------- Kapak & Sözler ----------
function parseLrc(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/);
    if (m) out.push({ t: (+m[1] * 60 + parseFloat(m[2])) * 1000, text: m[3].trim() });
  }
  return out;
}

async function getLyrics(key, title, artist, album, durationMs) {
  if (lyricsCache.key === key) return lyricsCache.lines;
  let lines = null;
  try {
    const primaryArtist = (artist || '').split(',')[0].trim();
    const p = new URLSearchParams({
      track_name: title,
      artist_name: primaryArtist,
      album_name: album || title,
      duration: Math.max(1, Math.round((durationMs || 180000) / 1000)),
    });
    let r = await fetchWithTimeout('https://lrclib.net/api/get?' + p, { headers: { 'User-Agent': 'Coolfy/1.0' } });
    let j = r.ok ? await r.json() : null;
    if (!j || !j.syncedLyrics) {
      const s = new URLSearchParams({ track_name: title, artist_name: primaryArtist });
      r = await fetchWithTimeout('https://lrclib.net/api/search?' + s, { headers: { 'User-Agent': 'Coolfy/1.0' } });
      const arr = r.ok ? await r.json() : [];
      j = Array.isArray(arr) ? (arr.find((x) => x.syncedLyrics) || null) : null;
    }
    if (j && j.syncedLyrics) lines = parseLrc(j.syncedLyrics);
  } catch {}
  lyricsCache = { key, lines };
  return lines;
}

async function getCover(key, title, artist) {
  if (coverCache.key === key) return coverCache.url;
  let url = '';
  const norm = (s) => (s || '').toLowerCase().trim();
  const primaryArtist = norm((artist || '').split(',')[0]);
  try {
    const term = encodeURIComponent(`${artist} ${title}`);
    const r = await fetchWithTimeout(`https://itunes.apple.com/search?entity=song&limit=5&term=${term}`);
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j.results) && j.results.length) {
        const match = j.results.find((x) => norm(x.artistName).includes(primaryArtist)) || j.results[0];
        url = (match.artworkUrl100 || '').replace('100x100bb', '600x600bb');
      }
    }
  } catch {}
  if (!url) {
    try {
      const q = encodeURIComponent(`${artist} ${title}`);
      const r = await fetchWithTimeout(`https://api.deezer.com/search?limit=3&q=${q}`);
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.data) && j.data.length) {
          const match = j.data.find((x) => x.artist && norm(x.artist.name).includes(primaryArtist)) || j.data[0];
          if (match && match.album) {
            url = match.album.cover_big || match.album.cover_medium || '';
          }
        }
      }
    } catch {}
  }
  coverCache = { key, url };
  return url;
}

function syncControlsVisibility(active) {
  if (!controlsWin || controlsWin.isDestroyed()) return;
  if (active && !userHidden) {
    if (!controlsWin.isVisible()) {
      controlsWin.showInactive();
      applyWin32Styles();
    }
  } else if (controlsWin.isVisible()) {
    controlsWin.hide();
  }
}

let updatingUi = false;
async function handleLocalTick() {
  if (updatingUi) return;
  updatingUi = true;
  try {
    if (smtcState && smtcState.active && smtcState.title) {
      const { title, artist, album, playing, pos, dur, updatedAt } = smtcState;
      const trackKey = `${title}|${artist}`;
      const now = Date.now();
      const elapsed = playing && updatedAt > 0 ? Math.max(0, Math.min(300000, now - updatedAt)) : 0;
      const currentPos = dur > 0 ? Math.min(dur, pos + elapsed) : pos + elapsed;

      const [cover, lyrics] = await Promise.all([
        getCover(trackKey, title, artist),
        getLyrics(trackKey, title, artist, album, dur),
      ]);

      syncControlsVisibility(true);
      sendState({
        idle: false,
        id: trackKey,
        name: title,
        artist,
        cover,
        progress: currentPos,
        duration: dur,
        playing,
        at: Date.now(),
        lyrics,
      });
      return;
    }

    syncControlsVisibility(false);
    sendState({ idle: true });
  } catch {} finally {
    updatingUi = false;
  }
}

// ---------- Windows ----------
function computeBounds() {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  const cx = x + Math.round(width / 2);
  const cy = y + Math.round(height / 2);
  const oh = 560;
  const cw = 200, ch = 58;
  return {
    overlay: { x: x + 1, y: cy - Math.round(oh / 2), width: width - 2, height: oh },
    controls: { x: cx - Math.round(cw / 2), y: cy + 262, width: cw, height: ch },
  };
}

function baseWindowOpts(rect) {
  return {
    ...rect,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    roundedCorners: false,
    hasShadow: false,
    thickFrame: false,
    skipTaskbar: true,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  };
}

function createWindows() {
  const b = computeBounds();

  overlayWin = new BrowserWindow(baseWindowOpts(b.overlay));
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlayWin.webContents.on('will-navigate', (e) => e.preventDefault());
  overlayWin.loadFile('index.html');

  controlsWin = new BrowserWindow(baseWindowOpts(b.controls));
  controlsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  controlsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  controlsWin.loadFile('controls.html');

  let loadedCount = 0;
  const onLoaded = () => {
    loadedCount++;
    if (loadedCount === 2) {
      startSmtcWatcher();
      handleLocalTick();
    }
  };

  overlayWin.once('ready-to-show', () => {
    if (!userHidden) overlayWin.showInactive();
    applyWin32Styles();
  });
  controlsWin.once('ready-to-show', () => {
    applyWin32Styles();
  });
  overlayWin.webContents.on('did-finish-load', onLoaded);
  controlsWin.webContents.on('did-finish-load', onLoaded);

  screen.on('display-metrics-changed', () => {
    const nb = computeBounds();
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setBounds(nb.overlay);
    if (controlsWin && !controlsWin.isDestroyed()) controlsWin.setBounds(nb.controls);
  });
}

// ---------- Auto-Update & Tray ----------
function notifyTray(title, content) {
  if (!tray) return;
  try { tray.displayBalloon({ title, content, iconType: 'info' }); } catch {}
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    updateState = 'checking';
    updateTrayMenu();
  });
  autoUpdater.on('update-available', (info) => {
    updateState = 'downloading';
    downloadPercent = 0;
    updateTrayMenu();
    if (manualUpdateRequested) {
      notifyTray('Coolfy', `Yeni sürüm (v${info.version}) indiriliyor...`);
    }
  });
  autoUpdater.on('download-progress', (p) => {
    downloadPercent = Math.round(p.percent || 0);
    updateTrayMenu();
  });
  autoUpdater.on('update-not-available', () => {
    updateState = 'idle';
    updateTrayMenu();
    if (manualUpdateRequested) {
      manualUpdateRequested = false;
      notifyTray('Coolfy', `Coolfy güncel (v${app.getVersion()}).`);
    }
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateState = 'ready';
    readyVersion = info.version || '';
    updateTrayMenu();
    if (manualUpdateRequested) {
      manualUpdateRequested = false;
      stopSmtcWatcher();
      autoUpdater.quitAndInstall(true, true);
    } else {
      notifyTray('Coolfy', `Yeni sürüm hazır (v${readyVersion}). Tepsi menüsünden kurabilirsin.`);
    }
  });
  autoUpdater.on('error', () => {
    updateState = 'idle';
    updateTrayMenu();
    if (manualUpdateRequested) {
      manualUpdateRequested = false;
      notifyTray('Coolfy', 'Güncelleme kontrolü başarısız oldu.');
    }
  });

  setTimeout(() => { autoUpdater.checkForUpdates().catch(() => {}); }, 15000);
}

function restartApp() {
  stopSmtcWatcher();
  app.relaunch();
  app.exit(0);
}

function updateTrayMenu() {
  if (!tray) return;
  let updateItem;
  if (!app.isPackaged) {
    updateItem = { label: 'Değişiklikleri uygula / Yeniden başlat', click: restartApp };
  } else if (updateState === 'ready') {
    updateItem = {
      label: `Güncellemeyi kur ve başlat (v${readyVersion})`,
      click: () => { stopSmtcWatcher(); autoUpdater.quitAndInstall(true, true); },
    };
  } else if (updateState === 'downloading') {
    updateItem = { label: `Güncelleme indiriliyor... (%${downloadPercent})`, enabled: false };
  } else if (updateState === 'checking') {
    updateItem = { label: 'Güncellemeler kontrol ediliyor...', enabled: false };
  } else {
    updateItem = {
      label: `Güncellemeleri kontrol et (v${app.getVersion()})`,
      click: () => {
        manualUpdateRequested = true;
        autoUpdater.checkForUpdates().catch(() => {
          manualUpdateRequested = false;
          updateState = 'idle';
          updateTrayMenu();
        });
      },
    };
  }

  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Pencereyi göster/gizle',
      click: () => {
        if (!overlayWin || overlayWin.isDestroyed()) return;
        userHidden = !userHidden;
        if (userHidden) {
          overlayWin.hide();
          if (controlsWin && !controlsWin.isDestroyed()) controlsWin.hide();
        } else {
          overlayWin.showInactive();
          if (smtcState && smtcState.active && controlsWin && !controlsWin.isDestroyed()) {
            controlsWin.showInactive();
          }
          applyWin32Styles();
        }
      },
    },
    {
      label: 'Windows ile başlat',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (i) => {
        app.setLoginItemSettings({ openAtLogin: i.checked });
        updateTrayMenu();
      },
    },
    { type: 'separator' },
    updateItem,
    ...(app.isPackaged ? [{ label: 'Yeniden başlat', click: restartApp }] : []),
    { type: 'separator' },
    { label: 'Çıkış', click: () => app.quit() },
  ]));
}

function createTray() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', iconFile)));
  tray.setToolTip('Coolfy');
  updateTrayMenu();
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
  cleanupLegacyTokens();
  createWindows();
  createTray();
  setupAutoUpdater();
  setInterval(handleLocalTick, 5000);
});
app.on('before-quit', stopSmtcWatcher);
app.on('window-all-closed', () => { stopSmtcWatcher(); app.quit(); });
