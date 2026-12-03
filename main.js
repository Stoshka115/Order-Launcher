const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const { Client, Authenticator } = require('minecraft-launcher-core');
const AdmZip = require('adm-zip');

const GDRIVE_FILE_ID = '13emIc6QbW-LDZwd7UfRrE8qErACfoJdG';
const FORGE_VERSION = '1.20.1-47.4.28';
const FORGE_URL = `https://maven.minecraftforge.net/net/minecraftforge/forge/${FORGE_VERSION}/forge-${FORGE_VERSION}-installer.jar`;
const CUSTOM_SKIN_LOADER_URL = 'https://cdn.modrinth.com/data/idMHQ4n2/versions/yyYvYfZI/CustomSkinLoader_Universal-15.1.jar';
const CUSTOM_SKIN_LOADER_JAR = 'CustomSkinLoader_Universal-15.1.jar';
const JAVA17_URL = 'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jre/hotspot/normal/eclipse';

const DEFAULT_GAME_DIR = path.join(app.getPath('appData'), '.order-launcher');
const CONFIG_PATH = path.join(app.getPath('userData'), 'launcher-config.json');

let mainWindow;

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
    dirChosen: false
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
  const src = path.join(__dirname, 'assets', 'mods', 'SimpleLogin-1.20.1-1.0.2-all.jar');
  const modsDir = path.join(gameDir, 'mods');
  const dest = path.join(modsDir, 'SimpleLogin-1.20.1-1.0.2-all.jar');
  if (fs.existsSync(src) && !fs.existsSync(dest)) {
    ensureDir(modsDir);
    fs.writeFileSync(dest, fs.readFileSync(src));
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

async function downloadModpack(gameDir, sendStatus) {
  const modsDir = path.join(gameDir, 'mods');
  const markerFile = path.join(gameDir, '.modpack-installed');

  const installedId = fs.existsSync(markerFile) ? fs.readFileSync(markerFile, 'utf-8').trim() : '';
  if (installedId === GDRIVE_FILE_ID && fs.existsSync(modsDir) && fs.readdirSync(modsDir).length > 0) {
    sendStatus('Сборка модов уже установлена', 100);
    return;
  }

  // Если установлена предыдущая версия сборки — очищаем mods, чтобы не было конфликтов
  if (fs.existsSync(modsDir)) {
    fs.rmSync(modsDir, { recursive: true, force: true });
  }
  ensureDir(modsDir);
  const zipPath = path.join(gameDir, 'modpack.zip');
  const gdriveUrl = `https://drive.usercontent.google.com/download?id=${GDRIVE_FILE_ID}&export=download&confirm=t`;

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
  fs.writeFileSync(markerFile, GDRIVE_FILE_ID, 'utf-8');
  sendStatus('Сборка модов готова!', 100);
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
  mainWindow = new BrowserWindow({
    width: 460,
    height: 580,
    resizable: false,
    frame: false,
    transparent: false,
    backgroundColor: '#0f1117',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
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

ipcMain.on('window-minimize', () => mainWindow?.minimize());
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

    // 1. Скачиваем сборку модов
    await downloadModpack(targetDir, sendStatus);

    // 1.5 Добавляем обязательный мод SimpleLogin отдельно в mods
    ensureBundledMods(targetDir);

    // 2. Устанавливаем поддержку скинов Ely.by (CustomSkinLoader без регистрации)
    await setupElyBySkins(targetDir, sendStatus);

    // 3. Скачиваем Forge 1.20.1 installer
    const forgeInstallerPath = path.join(targetDir, `forge-${FORGE_VERSION}-installer.jar`);
    if (!fs.existsSync(forgeInstallerPath)) {
      sendStatus('Загрузка Forge 1.20.1...', 10);
      await downloadWithCurl(FORGE_URL, forgeInstallerPath, (pct) => {
        if (pct !== null) sendStatus(`Загрузка Forge 1.20.1: ${pct}%`, pct);
      });
    }

    // Сбрасываем кэш Forge в MCLC, если там осталась старая версия (например 47.3.0)
    const forgeCacheDir = path.join(targetDir, 'forge', '1.20.1');
    const forgeCacheJson = path.join(forgeCacheDir, 'version.json');
    if (fs.existsSync(forgeCacheJson)) {
      try {
        const cached = fs.readFileSync(forgeCacheJson, 'utf-8');
        const expectedForgeNum = FORGE_VERSION.split('-')[1];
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
