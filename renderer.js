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
  applyPanelTheme(cfg);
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
  const mode = cfg?.bgMode === 'image' && cfg?.customBgImage ? 'image' : 'slideshow';
  updateActiveThemeButtons(mode);

  if (mode === 'image') {
    stopSlideshow();
    slideB.classList.remove('active');
    slideA.style.background = '';
    slideA.style.backgroundImage = `url("${toFileUrl(cfg.customBgImage)}")`;
    slideA.classList.add('active');
    return;
  }

  startSlideshow();
}

const PANEL_PRESETS = {
  default: {
    bg: '#0f1117',
    surface: '#161b22',
    input: '#0d1117',
    border: '#21262d',
    cardBorder: '#30363d',
    hover: '#21262d',
    accent: '#388bfd',
    accentText: '#58a6ff'
  },
  navy: {
    bg: '#0b1426',
    surface: '#111e38',
    input: '#081020',
    border: '#1c2f54',
    cardBorder: '#284273',
    hover: '#1b2e52',
    accent: '#3b82f6',
    accentText: '#60a5fa'
  },
  crimson: {
    bg: '#1c0a10',
    surface: '#2b1019',
    input: '#14060b',
    border: '#471a29',
    cardBorder: '#632439',
    hover: '#3d1623',
    accent: '#ef4444',
    accentText: '#f87171'
  },
  emerald: {
    bg: '#071c16',
    surface: '#0d2b22',
    input: '#051410',
    border: '#154738',
    cardBorder: '#1f614d',
    hover: '#123d30',
    accent: '#10b981',
    accentText: '#34d399'
  },
  indigo: {
    bg: '#13112c',
    surface: '#1c1940',
    input: '#0d0c21',
    border: '#2d2863',
    cardBorder: '#3e3885',
    hover: '#272357',
    accent: '#8b5cf6',
    accentText: '#a78bfa'
  }
};

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function mixHex(hexA, hexB, weightB) {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const wA = 1 - weightB;
  return rgbToHex(r1 * wA + r2 * weightB, g1 * wA + g2 * weightB, b1 * wA + b2 * weightB);
}

function buildCustomPalette(hex) {
  const [r, g, b] = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b);
  const isLight = lum > 155;
  return {
    bg: hex,
    surface: isLight ? mixHex(hex, '#000000', 0.08) : mixHex(hex, '#ffffff', 0.06),
    input: isLight ? mixHex(hex, '#ffffff', 0.35) : mixHex(hex, '#000000', 0.25),
    border: isLight ? mixHex(hex, '#000000', 0.18) : mixHex(hex, '#ffffff', 0.12),
    cardBorder: isLight ? mixHex(hex, '#000000', 0.25) : mixHex(hex, '#ffffff', 0.18),
    hover: isLight ? mixHex(hex, '#000000', 0.14) : mixHex(hex, '#ffffff', 0.14),
    accent: isLight ? mixHex(hex, '#1d4ed8', 0.55) : mixHex(hex, '#ffffff', 0.45),
    accentText: isLight ? mixHex(hex, '#1e3a8a', 0.7) : mixHex(hex, '#ffffff', 0.65),
    textMain: isLight ? '#111827' : '#e6edf3',
    textMuted: isLight ? '#374151' : '#8b949e',
    textSubtle: isLight ? '#4b5563' : '#6e7681'
  };
}

function applyPanelPalette(palette) {
  const root = document.documentElement.style;
  root.setProperty('--panel-bg', palette.bg);
  root.setProperty('--panel-surface', palette.surface);
  root.setProperty('--panel-input', palette.input);
  root.setProperty('--panel-border', palette.border);
  root.setProperty('--panel-card-border', palette.cardBorder);
  root.setProperty('--panel-hover', palette.hover);
  root.setProperty('--panel-accent', palette.accent);
  root.setProperty('--panel-accent-text', palette.accentText);
  root.setProperty('--text-main', palette.textMain || '#e6edf3');
  root.setProperty('--text-muted', palette.textMuted || '#8b949e');
  root.setProperty('--text-subtle', palette.textSubtle || '#6e7681');
}

function updateActiveSwatches(presetKey) {
  document.querySelectorAll('.color-swatch[data-preset]').forEach((el) => {
    el.classList.toggle('active', el.dataset.preset === presetKey);
  });
}

function applyPanelTheme(cfg) {
  const presetKey = cfg?.panelPreset || 'default';
  if (presetKey === 'custom' && /^#[0-9a-f]{6}$/i.test(cfg?.panelColor || '')) {
    applyPanelPalette(buildCustomPalette(cfg.panelColor));
    bgColorPicker.value = cfg.panelColor;
    updateActiveSwatches('');
    return;
  }
  const palette = PANEL_PRESETS[presetKey] || PANEL_PRESETS.default;
  applyPanelPalette(palette);
  bgColorPicker.value = palette.bg;
  updateActiveSwatches(presetKey in PANEL_PRESETS ? presetKey : 'default');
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

document.querySelectorAll('.color-swatch[data-preset]').forEach((swatch) => {
  swatch.addEventListener('click', async () => {
    const preset = swatch.dataset.preset;
    await saveThemeConfig({ panelPreset: preset });
    applyPanelTheme({ panelPreset: preset });
  });
});

let colorSaveTimer = null;
bgColorPicker.addEventListener('input', (e) => {
  const color = e.target.value;
  applyPanelTheme({ panelPreset: 'custom', panelColor: color });
  clearTimeout(colorSaveTimer);
  colorSaveTimer = setTimeout(() => {
    saveThemeConfig({ panelPreset: 'custom', panelColor: color });
  }, 150);
});
