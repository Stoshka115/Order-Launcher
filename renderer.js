const usernameInput = document.getElementById('username');
const gameDirInput = document.getElementById('game-dir');
const browseBtn = document.getElementById('browse-btn');
const ramSlider = document.getElementById('ram-slider');
const ramValue = document.getElementById('ram-value');
const playBtn = document.getElementById('play-btn');
const statusText = document.getElementById('status-text');
const progressFill = document.getElementById('progress-fill');
const elyBtn = document.getElementById('ely-btn');
const openFolderBtn = document.getElementById('open-folder-btn');
const slideA = document.getElementById('bg-slide-a');
const slideB = document.getElementById('bg-slide-b');
const sidebarVideo = document.getElementById('sidebar-video');
const muteBtn = document.getElementById('mute-btn');
const videoBadge = document.getElementById('video-badge');
const videoLabel = document.getElementById('video-label');
const appVersionEl = document.getElementById('app-version');
const updateBanner = document.getElementById('update-banner');
const updateText = document.getElementById('update-text');
const updateBtn = document.getElementById('update-btn');

let pendingUpdateInfo = null;

window.launcherAPI.getAppVersion().then((ver) => {
  if (ver) appVersionEl.textContent = `v${ver}`;
});

window.launcherAPI.onUpdateAvailable((info) => {
  pendingUpdateInfo = info;
  updateText.textContent = `Доступна версия v${info.version}`;
  updateBanner.classList.remove('hidden');
});

updateBtn.addEventListener('click', async () => {
  if (!pendingUpdateInfo) return;
  updateBtn.disabled = true;
  updateBtn.textContent = 'Обновление...';
  playBtn.disabled = true;
  const res = await window.launcherAPI.installUpdate(pendingUpdateInfo);
  if (!res?.ok) {
    updateBtn.disabled = false;
    updateBtn.textContent = 'Обновить';
    playBtn.disabled = false;
  } else if (res.openedBrowser) {
    updateBtn.disabled = false;
    updateBtn.textContent = 'Обновить';
    playBtn.disabled = false;
  }
});

// Видео всегда без звука; кнопка включает/выключает отдельный музыкальный трек
sidebarVideo.muted = true;
const bgMusic = new Audio('assets/music.mp3');
bgMusic.loop = true;
bgMusic.volume = 0.55;
let isMusicPlaying = false;

muteBtn.addEventListener('click', async () => {
  isMusicPlaying = !isMusicPlaying;
  muteBtn.textContent = isMusicPlaying ? '🔊' : '🔇';
  if (isMusicPlaying) {
    try {
      await bgMusic.play();
    } catch {}
  } else {
    bgMusic.pause();
  }
});

const maxBtn = document.getElementById('max-btn');
document.getElementById('min-btn').addEventListener('click', () => window.launcherAPI.minimize());
maxBtn.addEventListener('click', () => window.launcherAPI.toggleMaximize());
window.launcherAPI.onMaximizedChange((isMax) => {
  maxBtn.textContent = isMax ? '❐' : '□';
});
document.getElementById('close-btn').addEventListener('click', () => window.launcherAPI.close());

elyBtn.addEventListener('click', () => {
  window.launcherAPI.openExternal('https://ely.by/');
});

document.querySelectorAll('.social-btn[data-url]').forEach((btn) => {
  btn.addEventListener('click', () => {
    window.launcherAPI.openExternal(btn.dataset.url);
  });
});

openFolderBtn.addEventListener('click', () => {
  window.launcherAPI.openGameFolder(gameDirInput.value.trim());
});

browseBtn.addEventListener('click', async () => {
  const dir = await window.launcherAPI.selectDirectory(gameDirInput.value.trim());
  if (dir) {
    gameDirInput.value = dir;
    const cfg = await window.launcherAPI.getConfig();
    await window.launcherAPI.saveConfig({ ...cfg, gameDir: dir, dirChosen: true });
  }
});

function updateRamLabel(val) {
  const gb = (val / 1024).toFixed(1);
  ramValue.textContent = `${val} МБ (${gb} ГБ)`;
}

ramSlider.addEventListener('input', (e) => {
  updateRamLabel(e.target.value);
});

window.launcherAPI.getConfig().then((cfg) => {
  if (cfg.username) usernameInput.value = cfg.username;
  if (cfg.gameDir) gameDirInput.value = cfg.gameDir;
  if (cfg.ram) {
    ramSlider.value = cfg.ram;
    updateRamLabel(cfg.ram);
  }
  applyBackgroundTheme(cfg);
});

window.launcherAPI.onDirUpdated((dir) => {
  gameDirInput.value = dir;
});

window.launcherAPI.onStatus(({ text, progress }) => {
  statusText.textContent = text;
  if (progress !== null && progress !== undefined) {
    progressFill.style.width = `${progress}%`;
  }
});

playBtn.addEventListener('click', async () => {
  const username = usernameInput.value.trim() || 'Player';
  const gameDir = gameDirInput.value.trim();
  const ram = parseInt(ramSlider.value, 10);

  playBtn.disabled = true;
  progressFill.style.width = '0%';
  statusText.textContent = 'Запуск...';
  videoBadge.classList.add('busy');
  videoLabel.textContent = 'Запуск игры, подождите...';

  const res = await window.launcherAPI.launchGame({ username, ram, gameDir });

  playBtn.disabled = false;
  videoBadge.classList.remove('busy');
  videoLabel.textContent = res.ok ? 'Minecraft запущен' : 'Готов к запуску';

  if (!res.ok) {
    statusText.textContent = `Ошибка: ${res.error}`;
  }
});

// Плавное слайдшоу фоновых скриншотов и настройка темы заднего фона
const themeBtn = document.getElementById('theme-btn');
const themePopover = document.getElementById('theme-popover');
const themeSlideshowBtn = document.getElementById('theme-slideshow-btn');
const themeImageBtn = document.getElementById('theme-image-btn');
const bgColorPicker = document.getElementById('bg-color-picker');

let slideshowTimer = null;

function stopSlideshow() {
  if (slideshowTimer) {
    clearInterval(slideshowTimer);
    slideshowTimer = null;
  }
}

function toFileUrl(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  return encodeURI(`file:///${normalized}`).replace(/#/g, '%23');
}

async function saveThemeConfig(patch) {
  const cfg = await window.launcherAPI.getConfig();
  await window.launcherAPI.saveConfig({ ...cfg, ...patch });
}

function updateActiveThemeButtons(mode) {
  themeSlideshowBtn.classList.toggle('active', mode === 'slideshow');
  themeImageBtn.classList.toggle('active', mode === 'image');
}

async function startSlideshow() {
  stopSlideshow();
  const images = await window.launcherAPI.getBgImages();
  if (!images || images.length === 0) return;

  let currentIdx = 0;
  let showingA = true;

  slideA.style.background = '';
  slideB.style.background = '';
  slideA.style.backgroundImage = `url("${images[0]}")`;
  slideA.classList.add('active');
  slideB.classList.remove('active');

  if (images.length === 1) return;

  const preload = (src) =>
    new Promise((resolve) => {
      const img = new Image();
      img.onload = resolve;
      img.onerror = resolve;
      img.src = src;
    });

  slideshowTimer = setInterval(async () => {
    currentIdx = (currentIdx + 1) % images.length;
    const nextSrc = images[currentIdx];
    await preload(nextSrc);

    if (showingA) {
      slideB.style.backgroundImage = `url("${nextSrc}")`;
      slideB.classList.add('active');
      slideA.classList.remove('active');
    } else {
      slideA.style.backgroundImage = `url("${nextSrc}")`;
      slideA.classList.add('active');
      slideB.classList.remove('active');
    }
    showingA = !showingA;
  }, 7000);
}

function applyBackgroundTheme(cfg) {
  const mode = cfg?.bgMode || 'slideshow';
  updateActiveThemeButtons(mode);

  if (mode === 'image' && cfg.customBgImage) {
    stopSlideshow();
    slideB.classList.remove('active');
    slideA.style.background = '';
    slideA.style.backgroundImage = `url("${toFileUrl(cfg.customBgImage)}")`;
    slideA.classList.add('active');
    return;
  }

  if (mode === 'color' && cfg.customBgColor) {
    stopSlideshow();
    slideB.classList.remove('active');
    slideA.style.backgroundImage = '';
    slideA.style.background = cfg.customBgColor;
    slideA.classList.add('active');
    return;
  }

  startSlideshow();
}

themeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  themePopover.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!themePopover.contains(e.target) && e.target !== themeBtn && !themeBtn.contains(e.target)) {
    themePopover.classList.add('hidden');
  }
});

themeSlideshowBtn.addEventListener('click', async () => {
  await saveThemeConfig({ bgMode: 'slideshow' });
  applyBackgroundTheme({ bgMode: 'slideshow' });
  themePopover.classList.add('hidden');
});

themeImageBtn.addEventListener('click', async () => {
  const filePath = await window.launcherAPI.selectBgImage();
  if (!filePath) return;
  await saveThemeConfig({ bgMode: 'image', customBgImage: filePath });
  applyBackgroundTheme({ bgMode: 'image', customBgImage: filePath });
  themePopover.classList.add('hidden');
});

document.querySelectorAll('.color-swatch[data-color]').forEach((swatch) => {
  swatch.addEventListener('click', async () => {
    const color = swatch.dataset.color;
    await saveThemeConfig({ bgMode: 'color', customBgColor: color });
    applyBackgroundTheme({ bgMode: 'color', customBgColor: color });
    themePopover.classList.add('hidden');
  });
});

bgColorPicker.addEventListener('input', async (e) => {
  const color = e.target.value;
  await saveThemeConfig({ bgMode: 'color', customBgColor: color });
  applyBackgroundTheme({ bgMode: 'color', customBgColor: color });
});
