const { app, BrowserWindow, Tray, Menu, screen, shell, ipcMain, nativeImage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REDIRECT_URI = 'http://127.0.0.1:8888/callback';
app.disableHardwareAcceleration(); // Windows'ta piksel bazlı şeffaf katman (ULW_ALPHA) için
if (!app.requestSingleInstanceLock()) app.quit();
const SCOPES = 'user-read-playback-state user-read-currently-playing user-modify-playback-state';
const tokenFile = () => path.join(app.getPath('userData'), 'tokens.json');

let win, tray, clickThrough = false, overQueue = false;
let tokens = null;
let lyricsCache = { key: null, lines: null };
let lastQueueFetch = 0, lastQueue = [], lastTrackId = null;

function clientId() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')).clientId.trim(); }
  catch { return ''; }
}

const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }

// ---------- Auth (PKCE) ----------
function loadTokens() {
  try { tokens = JSON.parse(fs.readFileSync(tokenFile(), 'utf8')); } catch { tokens = null; }
  if (tokens && !(tokens.scope || '').includes('user-modify-playback-state')) tokens = null;
}
function saveTokens(t) {
  tokens = { ...tokens, ...t, expires_at: Date.now() + (t.expires_in - 60) * 1000 };
  fs.writeFileSync(tokenFile(), JSON.stringify(tokens));
}

function login() {
  return new Promise((resolve, reject) => {
    const verifier = b64url(crypto.randomBytes(64));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const expectedState = b64url(crypto.randomBytes(16));
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1:8888');
      if (u.pathname !== '/callback') { res.end(); return; }
      const code = u.searchParams.get('code');
      const state = u.searchParams.get('state');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (!code || state !== expectedState) {
        res.end('<h2>Giriş doğrulanamadı.</h2>');
        server.close();
        return reject(new Error('Giriş iptal edildi veya doğrulanamadı'));
      }
      res.end('<h2>Coolfy bağlandı. Bu sekmeyi kapatabilirsin.</h2>');
      server.close();
      try {
        const r = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId(), grant_type: 'authorization_code', code,
            redirect_uri: REDIRECT_URI, code_verifier: verifier,
          }),
        });
        const j = await r.json();
        if (!j.access_token) throw new Error(JSON.stringify(j));
        saveTokens(j); resolve();
      } catch (e) { reject(e); }
    });
    server.on('error', reject);
    server.listen(8888, '127.0.0.1', () => {
      const url = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
        client_id: clientId(), response_type: 'code', redirect_uri: REDIRECT_URI,
        scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state: expectedState,
      });
      shell.openExternal(url);
    });
  });
}

async function refresh() {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId() }),
  });
  const j = await r.json();
  if (!j.access_token) { tokens = null; try { fs.unlinkSync(tokenFile()); } catch {} throw new Error('refresh failed'); }
  saveTokens({ refresh_token: tokens.refresh_token, ...j });
}

async function api(endpoint, method = 'GET') {
  if (Date.now() > tokens.expires_at) await refresh();
  const r = await fetch('https://api.spotify.com/v1' + endpoint, { method, headers: { Authorization: 'Bearer ' + tokens.access_token } });
  if (r.status === 204 || (method !== 'GET' && r.ok)) return null;
  if (r.status === 429) { await new Promise(s => setTimeout(s, (+r.headers.get('retry-after') || 5) * 1000)); return null; }
  if (!r.ok) throw new Error('API ' + r.status);
  return r.json();
}

// ---------- Lyrics (LRCLIB) ----------
function parseLrc(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/);
    if (m) out.push({ t: (+m[1] * 60 + parseFloat(m[2])) * 1000, text: m[3].trim() });
  }
  return out;
}

async function getLyrics(track) {
  const key = track.id;
  if (lyricsCache.key === key) return lyricsCache.lines;
  let lines = null;
  try {
    const p = new URLSearchParams({
      track_name: track.name, artist_name: track.artists[0].name,
      album_name: track.album.name, duration: Math.round(track.duration_ms / 1000),
    });
    let r = await fetch('https://lrclib.net/api/get?' + p, { headers: { 'User-Agent': 'Coolfy/1.0' } });
    let j = r.ok ? await r.json() : null;
    if (!j || !j.syncedLyrics) {
      const s = new URLSearchParams({ track_name: track.name, artist_name: track.artists[0].name });
      r = await fetch('https://lrclib.net/api/search?' + s, { headers: { 'User-Agent': 'Coolfy/1.0' } });
      const arr = r.ok ? await r.json() : [];
      j = arr.find(x => x.syncedLyrics) || null;
    }
    if (j && j.syncedLyrics) lines = parseLrc(j.syncedLyrics);
  } catch {}
  lyricsCache = { key, lines };
  return lines;
}

// ---------- Poll ----------
let loggingIn = false;
async function poll() {
  try {
    if (!clientId()) return send('status', 'config.json içine Spotify Client ID yazmalısın.');
    if (!tokens) {
      if (loggingIn) return;
      loggingIn = true;
      send('status', 'Spotify girişi için tarayıcı açılıyor...');
      try { await login(); } finally { loggingIn = false; }
    }
    const s = await api('/me/player?additional_types=track');
    if (!s || !s.item) return send('state', { idle: true });
    const t = s.item;
    if (t.id !== lastTrackId || Date.now() - lastQueueFetch > 15000) {
      try {
        const q = await api('/me/player/queue');
        lastQueue = (q && q.queue || []).slice(0, 5).map(x => ({
          name: x.name, artist: (x.artists || []).map(a => a.name).join(', '),
          img: x.album && x.album.images && (x.album.images[x.album.images.length - 1] || {}).url,
        }));
      } catch {}
      lastQueueFetch = Date.now();
    }
    lastTrackId = t.id;
    const lyrics = await getLyrics(t);
    send('state', {
      idle: false, id: t.id, name: t.name, artist: t.artists.map(a => a.name).join(', '),
      cover: t.album.images[0] && t.album.images[0].url,
      progress: s.progress_ms, duration: t.duration_ms, playing: s.is_playing,
      at: Date.now(), lyrics, queue: lastQueue,
    });
  } catch (e) {
    send('status', e.message === 'API 403'
      ? 'Spotify erişimi reddetti (403). Hesabın uygulamanın kullanıcı listesine eklenmemiş olabilir, uygulama sahibine e-postanı ilet.'
      : 'Hata: ' + e.message);
  }
}

// ---------- Window & Click-Through ----------
function syncMouseIgnore() {
  if (!win || win.isDestroyed()) return;
  const shouldIgnore = clickThrough && !overQueue;
  if (shouldIgnore) {
    win.setIgnoreMouseEvents(true, { forward: true });
  } else {
    win.setIgnoreMouseEvents(false);
    send('repaint');
    win.webContents.invalidate();
  }
}

function resetTransparencyAndSync() {
  if (!win || win.isDestroyed()) return;
  win.setIgnoreMouseEvents(true, { forward: true });
  setTimeout(() => {
    syncMouseIgnore();
    setTimeout(() => { send('repaint'); if (win && !win.isDestroyed()) win.webContents.invalidate(); }, 150);
  }, 60);
}

let skipping = false;
ipcMain.on('skip', async (_, rawN) => {
  const n = Number(rawN);
  if (skipping || !tokens || !Number.isInteger(n) || n < 1 || n > 10) return;
  skipping = true;
  try {
    for (let i = 0; i < n; i++) { await api('/me/player/next', 'POST'); await new Promise(s => setTimeout(s, 250)); }
  } catch (e) { send('status', 'Atlama hatası (Premium gerekebilir): ' + e.message); }
  skipping = false;
  lastQueueFetch = 0; poll();
});

ipcMain.on('hover', (_, rawOn) => {
  const on = Boolean(rawOn);
  if (overQueue === on) return;
  overQueue = on;
  if (clickThrough) syncMouseIgnore();
});

function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  win = new BrowserWindow({
    x, y, width, height: height - 1,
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
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile('index.html');
  win.once('ready-to-show', () => {
    win.showInactive();
    resetTransparencyAndSync();
  });
  win.webContents.on('did-finish-load', () => { poll(); });
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Pencereyi göster/gizle',
      click: () => {
        if (win.isVisible()) {
          win.hide();
        } else {
          win.showInactive();
          resetTransparencyAndSync();
        }
      },
    },
    {
      label: 'Tıklamaları arkaya geçir (kapak/sözler dahil)',
      type: 'checkbox',
      checked: clickThrough,
      click: (i) => {
        clickThrough = i.checked;
        overQueue = false;
        syncMouseIgnore();
        updateTrayMenu();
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
    {
      label: 'Spotify hesabından çık',
      click: () => { try { fs.unlinkSync(tokenFile()); } catch {} tokens = null; poll(); },
    },
    { type: 'separator' },
    { label: 'Çıkış', click: () => app.quit() },
  ]));
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 32, height: 32 }));
  tray.setToolTip('Coolfy');
  updateTrayMenu();
}

app.whenReady().then(() => {
  loadTokens();
  createWindow();
  createTray();
  setInterval(poll, 2500);
});
app.on('window-all-closed', () => app.quit());
