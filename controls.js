const $ = (id) => document.getElementById(id);

let isPlaying = false;

function renderPlayState(playing) {
  isPlaying = Boolean(playing);
  $('iconPause').classList.toggle('hidden', !isPlaying);
  $('iconPlay').classList.toggle('hidden', isPlaying);
  const label = isPlaying ? 'Duraklat' : 'Oynat';
  $('btnToggle').title = label;
  $('btnToggle').setAttribute('aria-label', label);
}

$('btnPrev').addEventListener('click', () => {
  window.coolfy.control('prev');
});

$('btnToggle').addEventListener('click', () => {
  renderPlayState(!isPlaying);
  window.coolfy.control('toggle');
});

$('btnNext').addEventListener('click', () => {
  window.coolfy.control('next');
});

window.coolfy.onState((st) => {
  const idle = Boolean(st.idle);
  $('controls').classList.toggle('hidden', idle);
  if (!idle) {
    renderPlayState(st.playing);
  }
});
