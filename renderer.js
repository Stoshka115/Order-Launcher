const usernameInput = document.getElementById('username');
const gameDirInput = document.getElementById('game-dir');
const browseBtn = document.getElementById('browse-btn');
const ramSlider = document.getElementById('ram-slider');
const ramValue = document.getElementById('ram-value');
const playBtn = document.getElementById('play-btn');
const statusText = document.getElementById('status-text');
const progressFill = document.getElementById('progress-fill');

document.getElementById('min-btn').addEventListener('click', () => window.launcherAPI.minimize());
document.getElementById('close-btn').addEventListener('click', () => window.launcherAPI.close());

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

  const res = await window.launcherAPI.launchGame({ username, ram, gameDir });

  playBtn.disabled = false;

  if (!res.ok) {
    statusText.textContent = `Ошибка: ${res.error}`;
  }
});
