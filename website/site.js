async function suggestedPlatform() {
  const info = navigator.userAgentData;
  if (!info?.getHighEntropyValues || info.mobile) return;
  if (info.platform === 'macOS') {
    const { architecture } = await info.getHighEntropyValues(['architecture']);
    if (architecture === 'arm') return 'darwin-arm64';
    if (architecture === 'x86') return 'darwin-amd64';
  }
  if (info.platform === 'Windows') {
    const { architecture, bitness, wow64 } = await info.getHighEntropyValues([
      'architecture',
      'bitness',
      'wow64',
    ]);
    if (architecture === 'x86' && (bitness === '64' || wow64)) return 'windows-amd64';
  }
}

async function chooseDownload() {
  const primary = document.querySelector('.primary');
  const chooser = document.querySelector('#choose');
  const platform = await suggestedPlatform().catch(() => undefined);
  if (platform) {
    const link = document.querySelector(`[data-platform="${platform}"]`);
    primary.href = link.href;
    primary.download = link.download;
    primary.querySelector('span').textContent = 'Download for ' + link.dataset.os;
    primary.querySelector('small').textContent = link.dataset.cpu;
    link.hidden = true;
  } else if (chooser.showModal) {
    const requirements = chooser.querySelector('a');
    requirements.before(document.querySelector('#installers .platforms').cloneNode(true));
    requirements.addEventListener('click', () => chooser.close());
    primary.setAttribute('aria-haspopup', 'dialog');
    primary.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      chooser.showModal();
    });
  }
}

function backgroundFlight() {
  if (
    !window.IntersectionObserver ||
    !window.matchMedia ||
    navigator.userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  )
    return;

  const video = document.querySelector('video');
  const control = document.querySelector('#motion');
  const desktop = matchMedia(
    '(min-width: 961px) and (min-aspect-ratio: 6/5) and (prefers-reduced-motion: no-preference)',
  );
  const reducedData = matchMedia('(prefers-reduced-data: reduce)');
  const connection = navigator.connection;
  let visible = false;
  let paused = false;
  let failed = false;

  function fallbackToStill() {
    failed = true;
    sync();
  }

  function sync() {
    const allow = !failed && desktop.matches && !reducedData.matches && !connection?.saveData;
    if (!allow) {
      control.hidden = true;
      video.classList.remove('ready');
      if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
      return;
    }
    if (!visible || document.hidden || paused) {
      if (paused) control.hidden = false;
      video.pause();
      return;
    }
    if (!video.hasAttribute('src')) video.src = video.dataset.src;
    video.play().catch((error) => {
      if (error.name !== 'AbortError') fallbackToStill();
    });
  }

  video.addEventListener('error', fallbackToStill);
  video.addEventListener('playing', () => {
    if (!video.hasAttribute('src')) return;
    video.classList.add('ready');
    control.hidden = false;
  });
  control.addEventListener('click', () => {
    paused = !paused;
    control.classList.toggle('paused', paused);
    control.setAttribute('aria-label', paused ? 'Play background video' : 'Pause background video');
    sync();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(video);
  document.addEventListener('visibilitychange', sync);
  desktop.addEventListener('change', sync);
  reducedData.addEventListener('change', sync);
  connection?.addEventListener?.('change', sync);
}

chooseDownload();
backgroundFlight();
document.querySelector('a[href="#security"]').addEventListener('click', () => {
  document.querySelector('#security').open = true;
});

const dialog = document.querySelector('#photograph');
const photos = [...document.querySelectorAll('.photos a')];
const still = document.querySelector('#still');
const fallback = dialog.querySelector('input');
const feedback = document.querySelector('#feedback');
let current;

function show(index) {
  current = (index + photos.length) % photos.length;
  const photo = photos[current];
  still.alt = photo.querySelector('img').alt;
  still.src = photo.href;
  document.querySelector('#place').textContent = photo.dataset.place;
  document.querySelector('#aircraft').textContent = photo.dataset.caption;
  document.querySelector('#position').textContent = current + 1 + ' / ' + photos.length;
  feedback.textContent = 'Paste into Flyby → Import to fly nearby.';
  fallback.hidden = true;
  fallback.value = photo.dataset.flight;
}

function openPhotograph(event, index) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !dialog.showModal) return;
  event.preventDefault();
  show(index);
  dialog.showModal();
}

photos.forEach((photo, index) =>
  photo.addEventListener('click', (event) => openPhotograph(event, index)),
);
document.querySelector('#previous').addEventListener('click', () => show(current - 1));
document.querySelector('#next').addEventListener('click', () => show(current + 1));
dialog.addEventListener('keydown', (event) => {
  if (event.target === fallback) return;
  if (event.key === 'ArrowLeft') show(current - 1);
  if (event.key === 'ArrowRight') show(current + 1);
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
document.querySelector('#copy').addEventListener('click', async () => {
  const code = fallback.value;
  try {
    await navigator.clipboard.writeText(code);
    if (fallback.value === code) feedback.textContent = 'Copied. Paste into Flyby → Import.';
  } catch {
    if (fallback.value !== code || !dialog.open) return;
    feedback.textContent = 'Copy this code into Flyby → Import.';
    fallback.hidden = false;
    fallback.select();
  }
});
