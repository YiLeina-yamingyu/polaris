'use strict';

/*
 * Launcher for 北辰 (Polaris).
 *
 * Why this exists instead of just `electron .`:
 *  1. Some launchers (including the DeepSeek Harness desktop shell) set
 *     ELECTRON_RUN_AS_NODE=1, which makes Electron run as plain Node and the
 *     app never opens a window.
 *  2. On this machine, running electron.exe from a directory whose path
 *     contains non-ASCII characters (日常生活) makes Chromium crash on startup.
 *     We therefore prefer an ASCII Path Electron binary (the one DSH ships)
 *     and fall back to copying the local runtime to an ASCII cache directory.
 */

const { spawn } = require('node:child_process');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..');
const ELECTRON_VERSION = require(path.join(APP_DIR, 'node_modules', 'electron', 'package.json')).version;

function isAscii(value) {
  return /^[\x20-\x7e]+$/.test(String(value || ''));
}

function executableName() {
  if (process.platform === 'win32') return 'electron.exe';
  if (process.platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  return 'electron';
}

function localDist() {
  try {
    return path.join(path.dirname(require.resolve('electron/package.json', { paths: [APP_DIR] })), 'dist');
  } catch (_) {
    return path.join(APP_DIR, 'node_modules', 'electron', 'dist');
  }
}

function ensureAsciiRuntime(sourceDir) {
  const cacheRoot = process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  const targetDir = path.join(cacheRoot, 'polaris', 'electron-' + ELECTRON_VERSION);
  const targetExe = path.join(targetDir, executableName());
  if (fs.existsSync(targetExe)) return targetExe;

  console.log('[北辰] Electron 当前在含中文的目录里，复制运行时到：' + targetDir);
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  const staging = targetDir + '.tmp-' + process.pid;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.cpSync(sourceDir, staging, { recursive: true });
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.renameSync(staging, targetDir);
  return targetExe;
}

function resolveElectron() {
  const envExe = String(process.env.TQ_ELECTRON || '').trim();
  if (envExe && fs.existsSync(envExe)) return envExe;

  const dist = localDist();
  const localExe = path.join(dist, executableName());
  if (fs.existsSync(localExe) && isAscii(localExe)) return localExe;

  // DSH ships the same Electron 43 runtime in an ASCII directory on this machine.
  const dshExe = path.join(os.homedir(), '.dsh', 'electron', executableName());
  if (fs.existsSync(dshExe) && isAscii(dshExe)) return dshExe;

  if (fs.existsSync(localExe)) return ensureAsciiRuntime(dist);
  throw new Error('找不到 Electron 运行时。先在 polaris 项目目录执行：pnpm install');
}

let electronExe;
try {
  electronExe = resolveElectron();
} catch (err) {
  console.error('[北辰] ' + err.message);
  process.exit(1);
}

// The app can be launched from a plain terminal/shortcut where the user-level
// DEEPSEEK_API_KEY is not yet in this process environment. On Windows, pull it
// from the current user's registry environment (never log or print it).
function loadUserEnvKey(name) {
  if (process.env[name] || process.platform !== 'win32') return;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const match = out.match(new RegExp(name + '\\s+REG_(?:EXPAND_)?SZ\\s+(.+)'));
    const value = match && match[1].trim();
    if (value) process.env[name] = value;
  } catch (_) {
    // No user-level key: the app still works with mock mode or a key saved in Settings.
  }
}
loadUserEnvKey('DEEPSEEK_API_KEY');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (process.env.TQ_NO_SANDBOX === '1') env.ELECTRON_DISABLE_SANDBOX = '1';

const extra = process.argv.slice(2);
const switches = extra.filter((arg) => arg.startsWith('--'));
const rest = extra.filter((arg) => !arg.startsWith('--'));
const args = [...switches, APP_DIR, ...rest];

const child = spawn(electronExe, args, {
  cwd: APP_DIR,
  env,
  stdio: 'inherit',
  windowsHide: false
});

child.on('error', (err) => {
  console.error('[北辰] 启动 Electron 失败：' + err.message);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code == null ? 0 : code);
});
