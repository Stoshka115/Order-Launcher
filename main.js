const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');
const { Client, Authenticator } = require('minecraft-launcher-core');
const AdmZip = require('adm-zip');

const DEFAULT_GDRIVE_FILE_ID = '13emIc6QbW-LDZwd7UfRrE8qErACfoJdG';
const DEFAULT_FORGE_VERSION = '1.20.1-47.4.28';
const MANIFEST_URL = 'https://raw.githubusercontent.com/Stoshka115/Order-Launcher/main/manifest.json';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/Stoshka115/Order-Launcher/releases/latest';
const LATEST_EXE_URL = 'https://github.com/Stoshka115/Order-Launcher/releases/latest/download/Order.Launcher.exe';
const CUSTOM_SKIN_LOADER_URL = 'https://cdn.modrinth.com/data/idMHQ4n2/versions/yyYvYfZI/CustomSkinLoader_Universal-15.1.jar';
const CUSTOM_SKIN_LOADER_JAR = 'CustomSkinLoader_Universal-15.1.jar';
const JAVA17_URL = 'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jre/hotspot/normal/eclipse';

const DEFAULT_GAME_DIR = path.join(app.getPath('appData'), '.order-launcher');
const CONFIG_PATH = path.join(app.getPath('userData'), 'launcher-config.json');

let mainWindow;
let splashWindow;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function loadConfig() {
  ensureDir(app.getPath('userData'));
  const defaults = {
    username: 'Player',
    ram: 4096,
    gameDir: DEFAULT_GAME_DIR,
    dirChosen: false,
    bgMode: 'slideshow',
    customBgImage: '',
    panelPreset: 'default',
    panelColor: '#0f1117'
  };
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      return { ...defaults, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) };
    } catch {
      return defaults;
    }
  }
  return defaults;
}

function saveConfig(config) {
  ensureDir(app.getPath('userData'));
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
}

function getRemoteContentLength(url) {
  try {
    const out = execFileSync('curl.exe', ['-sI', '-L', url], {
      encoding: 'utf-8',
      timeout: 15000,
      windowsHide: true
    });
    const matches = [...out.matchAll(/content-length:\s*(\d+)/gi)];
    if (matches.length > 0) {
      return parseInt(matches[matches.length - 1][1], 10);
    }
  } catch {
    // ignore
  }
  return 0;
}

function downloadWithCurl(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const total = getRemoteContentLength(url);
    const tmpDest = `${dest}.part`;
    if (fs.existsSync(tmpDest)) {
      try { fs.unlinkSync(tmpDest); } catch {}
    }

    const child = spawn('curl.exe', ['-L', '-f', '-s', '-S', '-o', tmpDest, url], {
      windowsHide: true
    });

    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    const timer = setInterval(() => {
      if (fs.existsSync(tmpDest)) {
        try {
          const downloaded = fs.statSync(tmpDest).size;
          const pct = total > 0 ? Math.min(99, Math.round((downloaded / total) * 100)) : null;
          onProgress?.(pct, downloaded, total);
        } catch {}
      }
    }, 300);

    child.on('close', (code) => {
      clearInterval(timer);
      if (code !== 0) {
        try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch {}
        return reject(new Error(`Ошибка скачивания (curl code ${code}): ${stderr.trim() || url}`));
      }
      try {
        if (fs.existsSync(dest)) fs.unlinkSync(dest);
        fs.renameSync(tmpDest, dest);
        onProgress?.(100, fs.statSync(dest).size, total);
        resolve(dest);
      } catch (err) {
        reject(err);
      }
    });

    child.on('error', (err) => {
      clearInterval(timer);
      reject(err);
    });
  });
}

function ensureServersDat(gameDir) {
  const src = path.join(__dirname, 'assets', 'servers.dat');
  const dest = path.join(gameDir, 'servers.dat');
  if (fs.existsSync(src) && !fs.existsSync(dest)) {
    ensureDir(gameDir);
    fs.writeFileSync(dest, fs.readFileSync(src));
  }
}

function ensureBundledMods(gameDir) {
  const bundledDir = path.join(__dirname, 'assets', 'mods');
  if (!fs.existsSync(bundledDir)) return;
  const modsDir = path.join(gameDir, 'mods');
  ensureDir(modsDir);

  for (const file of fs.readdirSync(bundledDir)) {
    if (!file.toLowerCase().endsWith('.jar')) continue;
    const src = path.join(bundledDir, file);
    const dest = path.join(modsDir, file);
    if (!fs.existsSync(dest)) {
      fs.writeFileSync(dest, fs.readFileSync(src));
    }
  }
}

async function ensureJava17(gameDir, sendStatus) {
  const javaDir = path.join(gameDir, 'runtime', 'java17');
  const localJavaExe = path.join(javaDir, 'bin', 'java.exe');

  if (fs.existsSync(localJavaExe)) {
    return localJavaExe;
  }

  // Проверяем, установлена ли уже Java 17 в системе
  try {
    const out = execFileSync('java', ['-version'], {
      windowsHide: true,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    if (out && out.includes('"17.')) {
      return 'java';
    }
  } catch {
    // В системе нет Java или она не в PATH
  }

  // Скачиваем портативную Java 17 (Eclipse Temurin JRE)
  ensureDir(javaDir);
  const zipPath = path.join(gameDir, 'runtime', 'java17.zip');
  sendStatus('Загрузка Java 17...', 0);

  await downloadWithCurl(JAVA17_URL, zipPath, (pct, downloaded, total) => {
    const mb = (downloaded / (1024 * 1024)).toFixed(1);
    const totalMb = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : '';
    if (pct !== null) {
      sendStatus(`Загрузка Java 17: ${pct}% (${mb}${totalMb})`, pct);
    } else {
      sendStatus(`Загрузка Java 17: ${mb} MB`, 50);
    }
  });

  sendStatus('Распаковка Java 17...', 95);
  const zip = new AdmZip(zipPath);
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const parts = entry.entryName.replace(/\\/g, '/').split('/');
    // Убираем корневую папку архива (например, jdk-17.0.21+9-jre/)
    if (parts.length > 1) parts.shift();
    const relPath = parts.join('/');
    if (!relPath) continue;

    const targetPath = path.join(javaDir, relPath);
    ensureDir(path.dirname(targetPath));
    fs.writeFileSync(targetPath, entry.getData());
  }

  try { fs.unlinkSync(zipPath); } catch {}
  sendStatus('Java 17 готова!', 100);
  return localJavaExe;
}

function fetchJsonAsync(url, timeoutSec = 8) {
  return new Promise((resolve) => {
    execFile(
      'curl.exe',
      ['-sL', '--max-time', String(timeoutSec), '-H', 'User-Agent: Order-Launcher', url],
      { encoding: 'utf-8', timeout: (timeoutSec + 2) * 1000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve(null);
        }
      }
    );
  });
}

function isNewerVersion(remoteVer, localVer) {
  const parse = (v) =>
    String(v || '')
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const r = parse(remoteVer);
  const l = parse(localVer);
  const len = Math.max(r.length, l.length, 3);
  for (let i = 0; i < len; i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

async function fetchRemoteManifest() {
  const fallback = {
    launcherVersion: app.getVersion(),
    launcherUrl: LATEST_EXE_URL,
    modpackVersion: '1.2',
    modpackDriveId: DEFAULT_GDRIVE_FILE_ID,
    forgeVersion: DEFAULT_FORGE_VERSION,
    extraMods: [],
    removeMods: []
  };
  const remote = await fetchJsonAsync(`${MANIFEST_URL}?t=${Date.now()}`, 6);
  if (!remote || typeof remote !== 'object') return fallback;
  return {
    launcherVersion: String(remote.launcherVersion || fallback.launcherVersion),
    launcherUrl: String(remote.launcherUrl || fallback.launcherUrl),
    modpackVersion: String(remote.modpackVersion || fallback.modpackVersion),
    modpackDriveId: String(remote.modpackDriveId || fallback.modpackDriveId),
    forgeVersion: String(remote.forgeVersion || fallback.forgeVersion),
    extraMods: Array.isArray(remote.extraMods) ? remote.extraMods : [],
    removeMods: Array.isArray(remote.removeMods) ? remote.removeMods : []
  };
}

async function checkForLauncherUpdate() {
  const currentVersion = app.getVersion();

  // 1. Основной, самый простой и быстрый способ: manifest.json в main-ветке (без лимитов GitHub API)
  const manifest = await fetchRemoteManifest();
  const manifestVerMatch = String(manifest.launcherVersion || '').match(/(\d+(?:\.\d+)+)/);
  if (manifestVerMatch && isNewerVersion(manifestVerMatch[1], currentVersion)) {
    mainWindow?.webContents.send('update-available', {
      version: manifestVerMatch[1],
      downloadUrl: manifest.launcherUrl || LATEST_EXE_URL,
      size: 0,
      pageUrl: 'https://github.com/Stoshka115/Order-Launcher/releases/latest',
      isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
    });
    return;
  }

  // 2. Запасной способ: проверяем последний релиз через GitHub API
  const release = await fetchJsonAsync(GITHUB_RELEASES_API, 8);
  if (!release || !release.tag_name || !Array.isArray(release.assets)) return;

  const match =
    String(release.tag_name).match(/(\d+(?:\.\d+)+)/) ||
    String(release.name || '').match(/(\d+(?:\.\d+)+)/);
  if (!match) return;
  const remoteVersion = match[1];

  if (!isNewerVersion(remoteVersion, currentVersion)) return;

  const exeAsset = release.assets.find((a) => String(a.name).toLowerCase().endsWith('.exe'));
  if (!exeAsset || !exeAsset.browser_download_url) return;

  mainWindow?.webContents.send('update-available', {
    version: remoteVersion,
    downloadUrl: exeAsset.browser_download_url,
    size: exeAsset.size || 0,
    pageUrl: release.html_url || 'https://github.com/Stoshka115/Order-Launcher/releases/latest',
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
  });
}

async function downloadModpack(gameDir, modpackDriveId, sendStatus) {
  const modsDir = path.join(gameDir, 'mods');
  const markerFile = path.join(gameDir, '.modpack-installed');

  const installedMarker = fs.existsSync(markerFile) ? fs.readFileSync(markerFile, 'utf-8').trim() : '';
  const isSameBaseArchive =
    installedMarker === modpackDriveId ||
    (modpackDriveId === DEFAULT_GDRIVE_FILE_ID && installedMarker === '1.1');

  if (isSameBaseArchive && fs.existsSync(modsDir) && fs.readdirSync(modsDir).length > 0) {
    sendStatus('Основная сборка модов уже установлена', 100);
    return;
  }

  // Если сменился архив сборки — очищаем mods, чтобы не было конфликтов
  if (fs.existsSync(modsDir)) {
    fs.rmSync(modsDir, { recursive: true, force: true });
  }
  ensureDir(modsDir);
  const zipPath = path.join(gameDir, 'modpack.zip');
  const gdriveUrl = `https://drive.usercontent.google.com/download?id=${modpackDriveId}&export=download&confirm=t`;

  sendStatus('Подключение к Google Drive...', 0);
  await downloadWithCurl(gdriveUrl, zipPath, (pct, downloaded, total) => {
    const mb = (downloaded / (1024 * 1024)).toFixed(1);
    const totalMb = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : '';
    if (pct !== null) {
      sendStatus(`Скачивание сборки: ${pct}% (${mb}${totalMb})`, pct);
    } else {
      sendStatus(`Скачивание сборки: ${mb} MB`, 50);
    }
  });

  sendStatus('Распаковка модов в папку mods...', 95);
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    let relPath = entry.entryName.replace(/\\/g, '/');
    if (relPath.toLowerCase().startsWith('mods/')) {
      relPath = relPath.slice(5);
    }
    if (!relPath) continue;

    const targetPath = path.join(modsDir, relPath);
    ensureDir(path.dirname(targetPath));
    fs.writeFileSync(targetPath, entry.getData());
  }

  try { fs.unlinkSync(zipPath); } catch {}
  fs.writeFileSync(markerFile, modpackDriveId, 'utf-8');
  sendStatus('Сборка модов готова!', 100);
}

async function syncExtraMods(gameDir, manifest, sendStatus) {
  const modsDir = path.join(gameDir, 'mods');
  ensureDir(modsDir);

  for (const modName of manifest.removeMods || []) {
    if (!modName) continue;
    const p = path.join(modsDir, path.basename(String(modName)));
    if (fs.existsSync(p)) {
      try { fs.unlinkSync(p); } catch {}
    }
  }

  for (const mod of manifest.extraMods || []) {
    if (!mod || !mod.url) continue;
    const fileName = path.basename(String(mod.fileName || mod.name || ''));
    if (!fileName) continue;
    const dest = path.join(modsDir, fileName);
    if (!fs.existsSync(dest)) {
      sendStatus(`Загрузка мода ${fileName}...`, 96);
      try {
        await downloadWithCurl(String(mod.url), dest);
      } catch {
        // Если недоступен по сети, ensureBundledMods подстрахует для встроенных модов
      }
    }
  }
}

async function setupElyBySkins(gameDir, sendStatus) {
  const modsDir = path.join(gameDir, 'mods');
  ensureDir(modsDir);

  const hasCsl = fs.readdirSync(modsDir).some((f) => f.toLowerCase().includes('customskinloader'));
  if (!hasCsl) {
    sendStatus('Установка поддержки скинов Ely.by...', 96);
    const cslPath = path.join(modsDir, CUSTOM_SKIN_LOADER_JAR);
    await downloadWithCurl(CUSTOM_SKIN_LOADER_URL, cslPath);
  }

  // Настраиваем CustomSkinLoader для приоритетной загрузки скинов с Ely.by по нику
  const cslConfigDir = path.join(gameDir, 'CustomSkinLoader');
  ensureDir(cslConfigDir);
  const cslConfigPath = path.join(cslConfigDir, 'CustomSkinLoader.json');
  if (!fs.existsSync(cslConfigPath)) {
    const cslConfig = {
      enable: true,
      enableDynamicSkull: true,
      enableTransparentSkin: true,
      forceLoadAllTextures: false,
      enableCape: true,
      threadPoolSize: 4,
      enableLogStdOut: false,
      cacheExpiry: 30,
      forceUpdateSkull: false,
      loadlist: [
        {
          name: 'ElyBy',
          type: 'ElyByAPI'
        },
        {
          name: 'Mojang',
          type: 'MojangAPI'
        },
        {
          name: 'LittleSkin',
          type: 'CustomSkinAPI',
          root: 'https://littleskin.cn/csl/'
        },
        {
          name: 'MinecraftCapes',
          type: 'MinecraftCapes'
        }
      ]
    };
    fs.writeFileSync(cslConfigPath, JSON.stringify(cslConfig, null, 2), 'utf-8');
  }
}

function createWindow() {
  app.setAppUserModelId('com.orderlauncher.app');
  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  splashWindow = new BrowserWindow({
    width: 440,
    height: 270,
    frame: false,
    resizable: false,
    center: true,
    alwaysOnTop: true,
    backgroundColor: '#0f1117',
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  splashWindow.loadFile('splash.html');

  mainWindow = new BrowserWindow({
    width: 1330,
    height: 865,
    minWidth: 1100,
    minHeight: 720,
    resizable: true,
    frame: false,
    show: false,
    transparent: false,
    backgroundColor: '#0f1117',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window-maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window-maximized', false));

  const startedAt = Date.now();
  mainWindow.once('ready-to-show', () => {
    const elapsed = Date.now() - startedAt;
    const minSplashMs = 1800;
    const delay = Math.max(0, minSplashMs - elapsed);
    setTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
        splashWindow = null;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        setTimeout(() => checkForLauncherUpdate(), 2000);
      }
    }, delay);
  });
}

app.whenReady().then(() => {
  const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (portableExe && fs.existsSync(`${portableExe}.update`)) {
    try { fs.unlinkSync(`${portableExe}.update`); } catch {}
  }

  const cfg = loadConfig();
  if (cfg.dirChosen && cfg.gameDir) {
    ensureServersDat(cfg.gameDir);
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('install-launcher-update', async (_, { downloadUrl, size, pageUrl }) => {
  const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!portableExe) {
    if (pageUrl) shell.openExternal(pageUrl);
    return { ok: true, openedBrowser: true };
  }

  const updatePath = `${portableExe}.update`;
  try {
    mainWindow?.webContents.send('launch-status', { text: 'Скачивание обновления лаунчера...', progress: 0 });
    await downloadWithCurl(downloadUrl, updatePath, (pct, downloaded, total) => {
      const mb = (downloaded / (1024 * 1024)).toFixed(1);
      const totalMb = (total || size) > 0 ? ` / ${(((total || size)) / (1024 * 1024)).toFixed(1)} MB` : '';
      mainWindow?.webContents.send('launch-status', {
        text: pct !== null ? `Обновление лаунчера: ${pct}% (${mb}${totalMb})` : `Обновление лаунчера: ${mb} MB`,
        progress: pct !== null ? pct : 50
      });
    });

    const expectedSize = size || getRemoteContentLength(downloadUrl);
    const statSize = fs.statSync(updatePath).size;
    if (statSize < 10 * 1024 * 1024 || (expectedSize > 0 && statSize !== expectedSize)) {
      try { fs.unlinkSync(updatePath); } catch {}
      throw new Error('Файл обновления скачался не полностью');
    }

    mainWindow?.webContents.send('launch-status', { text: 'Перезапуск лаунчера...', progress: 100 });

    const psPath = path.join(os.tmpdir(), 'ol-self-update.ps1');
    const logPath = path.join(os.tmpdir(), 'ol-self-update.log');
    const esc = (s) => s.replace(/'/g, "''");
    const psScript = [
      `$pidToWait = ${process.pid}`,
      `$src = '${esc(updatePath)}'`,
      `$dst = '${esc(portableExe)}'`,
      `$log = '${esc(logPath)}'`,
      `try { Wait-Process -Id $pidToWait -Timeout 15 -ErrorAction SilentlyContinue } catch {}`,
      `Start-Sleep -Milliseconds 800`,
      `$moved = $false`,
      `for ($i = 0; $i -lt 60; $i++) {`,
      `  try {`,
      `    if (Test-Path -LiteralPath $src) {`,
      `      Move-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop`,
      `      $moved = $true`,
      `      break`,
      `    }`,
      `  } catch {`,
      `    if ($i -eq 59) { $_ | Out-File -FilePath $log -Encoding UTF8 }`,
      `  }`,
      `  Start-Sleep -Milliseconds 500`,
      `}`,
      `if ($moved -and (Test-Path -LiteralPath $dst)) {`,
      `  Start-Process -FilePath $dst`,
      `}`,
      `Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue`
    ].join('\r\n');
    // UTF-8 BOM обязателен для PowerShell 5.1 при кириллице в путях
    fs.writeFileSync(psPath, `\uFEFF${psScript}`, 'utf-8');

    // Запускаем updater через Win32_Process.Create, чтобы полностью разорвать Job Object от NSIS portable stub
    const launcherCmd = `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${psPath}"`;
    const spawnDetachedPs = [
      `$s = ([wmiclass]"Win32_ProcessStartup").CreateInstance()`,
      `$s.ShowWindow = 0`,
      `([wmiclass]"Win32_Process").Create('${esc(launcherCmd)}', $null, $s) | Out-Null`
    ].join('; ');

    try {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', spawnDetachedPs],
        { windowsHide: true, timeout: 8000 }
      );
    } catch {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psPath],
        { detached: true, windowsHide: true, stdio: 'ignore' }
      );
      child.unref();
    }

    setTimeout(() => app.exit(0), 150);
    return { ok: true };
  } catch (err) {
    mainWindow?.webContents.send('launch-status', { text: `Ошибка обновления: ${err.message}`, progress: 0 });
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('get-config', () => loadConfig());
ipcMain.handle('save-config', (_, config) => {
  saveConfig(config);
  return true;
});

ipcMain.handle('select-directory', async (_, defaultPath) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите папку для установки Order Launcher',
    defaultPath: defaultPath || DEFAULT_GAME_DIR,
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('select-bg-image', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите картинку или GIF для заднего фона',
    properties: ['openFile'],
    filters: [
      { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }
    ]
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.on('open-external', (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle('open-game-folder', (_, dir) => {
  const target = dir || DEFAULT_GAME_DIR;
  ensureDir(target);
  shell.openPath(target);
  return true;
});

ipcMain.handle('get-bg-images', () => {
  const imagesDir = path.join(__dirname, 'assets', 'images');
  if (!fs.existsSync(imagesDir)) return [];
  const exts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
  return fs
    .readdirSync(imagesDir)
    .filter((file) => exts.has(path.extname(file).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((file) => `assets/images/${file}`);
});

ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});
ipcMain.on('window-close', () => mainWindow?.close());

ipcMain.handle('launch-game', async (_, { username, ram, gameDir }) => {
  let targetDir = gameDir || DEFAULT_GAME_DIR;
  const cfg = loadConfig();

  // Если директория ещё не выбиралась пользователем, запрашиваем её перед загрузкой
  if (!cfg.dirChosen) {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите папку для установки игры и модов',
      defaultPath: targetDir,
      buttonLabel: 'Выбрать папку',
      properties: ['openDirectory', 'createDirectory']
    });
    if (picked.canceled || !picked.filePaths.length) {
      return { ok: false, error: 'Выбор папки отменён' };
    }
    targetDir = picked.filePaths[0];
    mainWindow?.webContents.send('dir-updated', targetDir);
  }

  const logFile = path.join(targetDir, 'launcher.log');
  const writeLog = (msg) => {
    try {
      ensureDir(targetDir);
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
    } catch {}
  };

  let lastLoggedText = '';
  const sendStatus = (text, progress = null) => {
    if (text !== lastLoggedText) {
      lastLoggedText = text;
      writeLog(text);
    }
    mainWindow?.webContents.send('launch-status', { text, progress });
  };

  try {
    ensureDir(targetDir);
    ensureServersDat(targetDir);
    saveConfig({ username, ram, gameDir: targetDir, dirChosen: true });

    // 0. Проверяем манифест обновлений модов на GitHub
    sendStatus('Проверка списка модов...', 2);
    const manifest = await fetchRemoteManifest();
    const forgeVersion = manifest.forgeVersion;
    const forgeUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeVersion}/forge-${forgeVersion}-installer.jar`;

    // 1. Скачиваем основную сборку модов (перекачивается только если сменился modpackDriveId)
    await downloadModpack(targetDir, manifest.modpackDriveId, sendStatus);

    // 1.5 Копируем встроенные моды (SimpleLogin + доп. моды) и синхронизируем extraMods/removeMods из manifest.json
    ensureBundledMods(targetDir);
    await syncExtraMods(targetDir, manifest, sendStatus);

    // 2. Устанавливаем поддержку скинов Ely.by (CustomSkinLoader без регистрации)
    await setupElyBySkins(targetDir, sendStatus);

    // 3. Скачиваем Forge 1.20.1 installer
    const forgeInstallerPath = path.join(targetDir, `forge-${forgeVersion}-installer.jar`);
    if (!fs.existsSync(forgeInstallerPath)) {
      sendStatus(`Загрузка Forge ${forgeVersion}...`, 10);
      await downloadWithCurl(forgeUrl, forgeInstallerPath, (pct) => {
        if (pct !== null) sendStatus(`Загрузка Forge ${forgeVersion}: ${pct}%`, pct);
      });
    }

    // Сбрасываем кэш Forge в MCLC, если там осталась старая версия
    const forgeCacheDir = path.join(targetDir, 'forge', '1.20.1');
    const forgeCacheJson = path.join(forgeCacheDir, 'version.json');
    if (fs.existsSync(forgeCacheJson)) {
      try {
        const cached = fs.readFileSync(forgeCacheJson, 'utf-8');
        const expectedForgeNum = forgeVersion.split('-')[1];
        if (!cached.includes(expectedForgeNum)) {
          sendStatus(`Обновление кэша Forge до ${expectedForgeNum}...`, 25);
          fs.rmSync(forgeCacheDir, { recursive: true, force: true });
        }
      } catch {}
    }

    // 4. Проверяем / скачиваем Java 17
    const javaPath = await ensureJava17(targetDir, sendStatus);

    // 5. Запускаем Minecraft 1.20.1 Forge
    sendStatus('Подготовка и запуск Minecraft 1.20.1...', 30);
    const launcher = new Client();

    launcher.on('debug', (e) => writeLog(`[MCLC Debug] ${e}`));
    launcher.on('data', (e) => writeLog(`[MC] ${e}`));
    launcher.on('progress', (e) => {
      if (e.total > 0) {
        const pct = Math.round((e.task / e.total) * 100);
        sendStatus(`Загрузка игры (${e.type}): ${pct}%`, pct);
      }
    });

    const opts = {
      authorization: Authenticator.getAuth(username || 'Player'),
      root: targetDir,
      javaPath,
      version: {
        number: '1.20.1',
        type: 'release'
      },
      forge: forgeInstallerPath,
      memory: {
        max: `${ram}M`,
        min: '1024M'
      },
      overrides: {
        detached: false
      }
    };

    const proc = await launcher.launch(opts);
    if (!proc) {
      throw new Error('Не удалось запустить процесс Minecraft. Проверьте Java 17 и launcher.log.');
    }

    proc.on('close', (code) => {
      writeLog(`[MC Exit] code=${code}`);
      if (code !== 0 && code !== null) {
        mainWindow?.webContents.send('launch-status', {
          text: `Minecraft закрылся с ошибкой (код ${code}). См. launcher.log`,
          progress: 0
        });
      }
    });

    sendStatus('Minecraft запущен! Можно сворачивать лаунчер.', 100);
    return { ok: true };
  } catch (err) {
    writeLog(`ERROR: ${err.stack || err.message}`);
    sendStatus(`Ошибка: ${err.message}`, 0);
    return { ok: false, error: err.message };
  }
});
