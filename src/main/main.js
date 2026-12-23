'use strict';

const {
  app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, safeStorage
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const content = require('../shared/content.js');
const { QuestStore, questError } = require('./store.js');
const { createAI, MAX_TRIAL_ANSWERS } = require('./ai.js');
const { createUpdater } = require('./update.js');

const ROOT = path.resolve(__dirname, '..', '..');
const ICON_ICO = path.join(ROOT, 'assets', 'icon.ico');
const TRAY_ICO = path.join(ROOT, 'assets', 'tray.ico');
const INDEX_HTML = path.join(ROOT, 'src', 'renderer', 'index.html');

let mainWindow = null;
let tray = null;
let store = null;
let ai = null;
let updater = null;
let isQuitting = false;
let trialBusy = false;
let tickTimer = null;

if (process.platform === 'win32') {
  app.setAppUserModelId('com.zmy.polaris');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(start);
}

function migrateLegacyState(dataDir) {
  const target = path.join(dataDir, 'state.json');
  if (fs.existsSync(target)) return;
  const legacy = path.join(app.getPath('appData'), 'thesis-quest', 'state.json');
  try {
    if (!fs.existsSync(legacy)) return;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.copyFileSync(legacy, target);
  } catch (_) {
    // 旧版数据迁移失败不影响启动
  }
}

function start() {
  const dataDir = process.env.TQ_DATA_DIR || path.join(app.getPath('appData'), 'polaris');
  if (!process.env.TQ_DATA_DIR) migrateLegacyState(dataDir);
  store = new QuestStore({ dataDir, content });
  store.save();
  const mode = process.env.TQ_LLM === 'mock' ? 'mock' : 'real';
  ai = createAI({
    getConfig: () => ({
      apiKey: getApiKey(),
      baseUrl: store.state.settings.baseUrl,
      model: store.state.settings.model
    }),
    mode
  });
  updater = createUpdater({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    exePath: process.execPath,
    dataDir,
    feedSpec: process.env.TQ_UPDATE_FEED || '',
    broadcast: (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update:status', snapshot);
      }
    },
    quit: () => {
      isQuitting = true;
      app.exit(0);
    },
    log: (message) => console.log(message)
  });
  registerIpc();
  createWindow();
  createTray();
  updater.startAutoCheck();
  tickTimer = setInterval(runTick, 15000);
  app.on('before-quit', () => {
    isQuitting = true;
    if (tickTimer) clearInterval(tickTimer);
    if (updater) updater.stopAutoCheck();
  });
  app.on('window-all-closed', () => { /* keep running in the tray */ });
  app.on('activate', () => showWindow());
}

let registryKeyCache = null;

// 打包后的 app 从快捷方式启动时，进程环境可能早于用户级环境变量的修改；
// 因此进程环境里找不到 Key 时，回退读一次 HKCU\Environment 里的 DEEPSEEK_API_KEY。
function userRegistryKey() {
  if (process.platform !== 'win32') return '';
  if (registryKeyCache !== null) return registryKeyCache;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', 'DEEPSEEK_API_KEY'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true
    });
    const match = out.match(/DEEPSEEK_API_KEY\s+REG_(?:EXPAND_)?SZ\s+(.+)/);
    registryKeyCache = match ? match[1].trim() : '';
  } catch (_) {
    registryKeyCache = '';
  }
  return registryKeyCache;
}

function envKey() {
  return String(
    process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || userRegistryKey() || ''
  ).trim();
}

function decryptSavedKey() {
  const enc = store && store.state.settings.apiKeyEnc;
  if (!enc || typeof enc !== 'string' || !enc.startsWith('enc:')) return '';
  try {
    return safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64'));
  } catch (_) {
    return '';
  }
}

function getApiKey() {
  return envKey() || decryptSavedKey();
}

function aiStatus() {
  const env = envKey();
  const saved = decryptSavedKey();
  const source = env ? 'env' : saved ? 'saved' : 'none';
  return {
    hasKey: source !== 'none',
    source,
    mock: ai && ai.mode === 'mock',
    model: store.state.settings.model,
    baseUrl: store.state.settings.baseUrl
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1060,
    minHeight: 700,
    show: false,
    title: '北辰',
    backgroundColor: '#0a1022',
    icon: ICON_ICO,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  Menu.setApplicationMenu(null);
  mainWindow.loadFile(INDEX_HTML);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    setTimeout(runTick, 1200);
    if (process.argv.includes('--dev')) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function sendNavigate(payload) {
  if (!mainWindow) return;
  const send = () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('navigate', payload);
  };
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', send);
  else send();
}

function createTray() {
  try {
    tray = new Tray(TRAY_ICO);
    tray.setToolTip('北辰 · 把任务一件件走完');
    tray.on('click', () => showWindow());
    tray.on('double-click', () => showWindow());
    buildTrayMenu();
  } catch (err) {
    console.warn('[tray] 托盘创建失败：', err.message);
  }
}

function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开北辰', click: () => showWindow() },
    { type: 'separator' },
    {
      label: '检查更新',
      click: () => {
        showWindow();
        sendNavigate({ view: 'settings' });
        if (updater) updater.check({ manual: true });
      }
    },
    { type: 'separator' },
    {
      label: '退出北辰',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]));
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state:push', {
      state: store.getPublicState(),
      ai: aiStatus()
    });
  }
  buildTrayMenu();
}

function runDueChecks() {
  const result = store.checkDue();
  if (result.changed) broadcastState();
  return result;
}

function runTick() {
  try {
    runDueChecks();
  } catch (err) {
    console.error('[tick]', err.message);
  }
}

function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return await fn(...args);
      } catch (err) {
        if (!err || !err.code) console.error(`[ipc:${channel}]`, err);
        return {
          ok: false,
          error: {
            code: (err && err.code) || 'ERROR',
            message: (err && err.message) || '操作没有成功，请再试一次。'
          }
        };
      }
    });
  };

  handle('app:bootstrap', async () => ({
    ok: true,
    state: store.getPublicState(),
    ai: aiStatus(),
    appInfo: {
      version: app.getVersion(),
      dataDir: store.dataDir,
      stateFile: store.stateFile,
      notificationSupported: Notification.isSupported(),
      platform: process.platform,
      mock: ai.mode === 'mock'
    },
    update: updater ? updater.snapshot() : null
  }));

  handle('update:state', async () => ({
    ok: true,
    update: updater ? updater.snapshot() : null
  }));

  handle('update:check', async () => ({
    ok: true,
    update: await updater.check({ manual: true })
  }));

  handle('update:apply', async () => updater.apply());

  handle('settings:set', async (patch) => {
    const p = patch && typeof patch === 'object' ? patch : {};
    const s = store.state.settings;
    if (Object.prototype.hasOwnProperty.call(p, 'model')) {
      const model = String(p.model || '').trim();
      if (!model) throw questError('BAD_SETTING', '模型名不能为空。');
      if (model.length > 80) throw questError('BAD_SETTING', '模型名太长了。');
      s.model = model;
    }
    if (Object.prototype.hasOwnProperty.call(p, 'baseUrl')) {
      const url = String(p.baseUrl || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s]+$/i.test(url)) throw questError('BAD_SETTING', 'Base URL 需要是 http(s) 开头的地址。');
      s.baseUrl = url;
    }
    store.save();
    runDueChecks();
    broadcastState();
    return { ok: true };
  });

  handle('settings:api-key', async (payload) => {
    const key = String((payload && payload.apiKey) || '').trim();
    if (key.length < 8) throw questError('BAD_KEY', '这看起来不像一个完整的 API Key，至少 8 个字符。');
    if (/\s/.test(key)) throw questError('BAD_KEY', 'API Key 里不能有空格或换行。');
    if (!safeStorage.isEncryptionAvailable()) {
      throw questError('NO_SAFE_STORAGE', '系统安全存储当前不可用。请改用环境变量 DEEPSEEK_API_KEY。');
    }
    const enc = safeStorage.encryptString(key).toString('base64');
    store.state.settings.apiKeyEnc = `enc:${enc}`;
    store.save();
    broadcastState();
    return { ok: true };
  });

  handle('settings:api-key-clear', async () => {
    store.state.settings.apiKeyEnc = null;
    store.save();
    broadcastState();
    return { ok: true };
  });

  handle('unit:verify', async (payload) => {
    const p = payload || {};
    const stageId = String(p.stageId || '');
    const unitId = String(p.unitId || '');
    const answer = String(p.answer || '').trim();
    const stage = store.stageDef(stageId);
    if (!stage) throw questError('NO_STAGE', '找不到这个阶段。');
    const unit = stage.units.find((u) => u.id === unitId);
    if (!unit) throw questError('NO_UNIT', '找不到这个任务。');
    if (!unit.check) throw questError('NO_CHECK', '这个任务没有小验证，直接标记完成就好。');
    if (answer.length < 4) throw questError('BAD_ANSWER', '先写一句自己的理解，再提交验证。');
    if (answer.length > 2000) throw questError('BAD_ANSWER', '回答太长了，控制在 2000 字以内。');
    if (ai.mode !== 'mock' && !getApiKey()) {
      throw questError('NO_API_KEY', '还没配置模型 API Key。打开「设置」填一个，或设置环境变量 DEEPSEEK_API_KEY。');
    }
    const grade = await ai.checkUnit({ stage, unit, answer });
    if (!grade.passed) return { ok: true, passed: false, grade };
    const result = store.markUnit(stageId, unitId, true, {
      passed: true,
      answer,
      score: grade.score,
      feedback: grade.feedback,
      hit: grade.hit,
      missed: grade.missed
    });
    broadcastState();
    return { ok: true, passed: true, grade, unlocked: result.unlocked };
  });

  handle('unit:undo', async (payload) => {
    const p = payload || {};
    const result = store.markUnit(String(p.stageId || ''), String(p.unitId || ''), false);
    broadcastState();
    return { ok: true, unlocked: result.unlocked };
  });

  handle('challenge:start', async (payload) => {
    const p = payload || {};
    const started = store.startChallenge(String(p.stageId || ''), p.threshold);
    broadcastState();
    return { ok: true, record: { id: started.record.id } };
  });

  handle('trial:start', async (payload) => {
    const stageId = String((payload && payload.stageId) || '');
    store.startTrial(stageId);
    broadcastState();
    return { ok: true };
  });

  handle('trial:cancel', async (payload) => {
    if (trialBusy) throw questError('BUSY', '考官还在看上一段回答，稍等一下。');
    const stageId = String((payload && payload.stageId) || '');
    store.cancelTrial(stageId);
    broadcastState();
    return { ok: true };
  });

  handle('trial:reply', async (payload) => {
    if (trialBusy) throw questError('BUSY', '考官还在看上一段回答，稍等一下。');
    const stageId = String((payload && payload.stageId) || '');
    const text = (payload && payload.text) || '';
    store.appendTrialUser(stageId, text);
    broadcastState();
    trialBusy = true;
    try {
      const stage = store.stageDef(stageId);
      const session = store.trialSession(stageId);
      const forced = session.userAnswers >= MAX_TRIAL_ANSWERS;
      const result = await ai.examinerReply({ stage, session, forceVerdict: forced });
      if (result.action === 'verdict') {
        const attempt = store.finalizeTrial(stageId, result);
        runDueChecks();
        broadcastState();
        return { ok: true, type: 'verdict', verdict: attempt };
      }
      store.appendTrialAssistant(stageId, result.message, result.round);
      broadcastState();
      return { ok: true, type: 'ask', round: result.round };
    } catch (err) {
      try { store.popTrialUser(stageId); } catch (_) { /* ignore */ }
      broadcastState();
      throw err;
    } finally {
      trialBusy = false;
    }
  });

  handle('challenge:hint', async (payload) => {
    const p = payload || {};
    store.revealHint(String(p.recordId || ''), p.index);
    broadcastState();
    return { ok: true };
  });

  handle('challenge:submit', async (payload) => {
    const p = payload || {};
    const recordId = String(p.recordId || '');
    const rec = store.challengeRecord(recordId);
    if (ai.mode !== 'mock' && !getApiKey()) {
      throw questError('NO_API_KEY', '还没配置模型 API Key。打开「设置」填一个，或设置环境变量 DEEPSEEK_API_KEY。');
    }
    const started = store.startGrading(recordId, p.answer || '');
    if (started.expired) {
      broadcastState();
      return { ok: true, expired: true };
    }
    broadcastState();
    try {
      const def = store.challengeDef(rec.challengeId);
      const grade = await ai.gradeAnswer({ challenge: def, answer: started.record.answer });
      const finished = store.finalizeChallenge(recordId, grade);
      broadcastState();
      return { ok: true, expired: false, result: finished.result, stars: finished.stars };
    } catch (err) {
      store.revertGrading(recordId);
      broadcastState();
      throw err;
    }
  });

  handle('challenge:tick', async () => {
    runDueChecks();
    broadcastState();
    return { ok: true };
  });

  handle('app:open-data', async () => {
    const err = await shell.openPath(store.dataDir);
    if (err) throw questError('OPEN_FAILED', `打不开数据目录：${err}`);
    return { ok: true };
  });

  handle('app:open-external', async (url) => {
    const raw = String(url || '');
    if (!/^https?:\/\//i.test(raw)) throw questError('BAD_URL', '只能打开 http(s) 链接。');
    await shell.openExternal(raw);
    return { ok: true };
  });

  handle('app:quit', async () => {
    isQuitting = true;
    setImmediate(() => app.quit());
    return { ok: true };
  });
}
