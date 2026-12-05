const $ = (id) => document.getElementById(id);
const ALLOWED_IMG_HOSTS = ['.mzstatic.com', '.dzcdn.net'];

function safeImgUrl(u) {
  if (typeof u !== 'string') return '';
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_IMG_HOSTS.some((suffix) => host.endsWith(suffix))) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

let S = null, renderedId = null, activeIdx = -1;

window.coolfy.onState((st) => {
  S = st;
  S.lyricsArr = st.lyrics && st.lyrics.length ? st.lyrics : null;
  const idle = Boolean(st.idle);
  ['cover', 'title', 'lyrics'].forEach((i) => $(i).classList.toggle('hidden', idle));
  if (idle) {
    $('lines').textContent = '';
    $('coverImg').removeAttribute('src');
    renderedId = null;
    return;
  }

  $('cover').classList.toggle('paused', !st.playing);
  const coverUrl = safeImgUrl(st.cover);
  if ($('coverImg').getAttribute('src') !== coverUrl) {
    if (coverUrl) $('coverImg').src = coverUrl;
    else $('coverImg').removeAttribute('src');
  }

  if (renderedId !== st.id) {
    renderedId = st.id;
    activeIdx = -1;
    $('title').querySelector('.n').textContent = st.name || '';
    $('title').querySelector('.a').textContent = st.artist || '';
    const lines = $('lines');
    lines.textContent = '';
    const arr = st.lyrics && st.lyrics.length ? st.lyrics : [{ t: 0, text: '♪ Senkronize söz bulunamadı' }];
    arr.forEach((l) => {
      const d = document.createElement('div');
      d.className = 'line';
      d.textContent = l.text || '♪';
      lines.appendChild(d);
    });
    lines.style.transform = `translateY(${$('lyrics').clientHeight / 2}px)`;
  }
});

function tick() {
  if (S && !S.idle && S.lyricsArr) {
    const pos = S.progress + (S.playing ? Date.now() - S.at : 0) + 300;
    let idx = -1;
    for (let i = 0; i < S.lyricsArr.length; i++) {
      if (S.lyricsArr[i].t <= pos) idx = i;
      else break;
    }
    if (idx !== activeIdx) {
      activeIdx = idx;
      const els = $('lines').children;
      [...els].forEach((e, i) => {
        e.classList.toggle('active', i === idx);
        e.classList.toggle('near', Math.abs(i - idx) === 1);
      });
      if (idx >= 0 && els[idx]) {
        const el = els[idx];
        const center = el.offsetTop + el.offsetHeight / 2;
        $('lines').style.transform = `translateY(${$('lyrics').clientHeight / 2 - center}px)`;
      }
    }
  }
  requestAnimationFrame(tick);
}
tick();
