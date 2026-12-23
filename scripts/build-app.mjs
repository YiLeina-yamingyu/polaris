#!/usr/bin/env node
/**
 * 北辰 · 打包 / 发布 / 安装脚本
 *
 * 用法：
 *   node scripts/build-app.mjs                         完整打包 Electron 独立版 + 生成更新包与更新源
 *   node scripts/build-app.mjs --install               完整打包并安装到 %LOCALAPPDATA%\Programs\Polaris + 快捷方式
 *   node scripts/build-app.mjs --update-only --version 0.2.1 --notes "修复了…"
 *                                                      只生成新版本的更新包并刷新 updates/manifest.json
 * 可选：
 *   --version <x.y.z>    本次构建的版本（默认取 package.json 的 version）
 *   --notes <文字>       更新说明（写进 manifest.json）
 *   --feed-dir <目录>    更新源目录（默认 <项目>/updates）
 *   --electron-dir <目录> 指定 Electron 运行时目录（默认 DSH 自带或 node_modules）
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { validateStagedApp } = require('../src/main/update.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_DIR = path.join(ROOT, 'release');
const PRODUCT = '北辰';
const APP_ID = 'com.zmy.polaris';
const EXE_NAME = 'Polaris.exe';
const DSH_ELECTRON = path.join(os.homedir(), '.dsh', 'electron');
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING_APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const INSTALL_DIR = path.join(LOCAL_APP_DATA, 'Programs', 'Polaris');
const PUBLISH_FEED_DIR = path.join(ROAMING_APP_DATA, 'polaris', 'feed');
const ZIP_ENTRIES = ['package.json', 'src', 'assets'];

function parseArgs(argv) {
  const opts = { feedDir: null, version: null, notes: null, electronDir: null, install: false, updateOnly: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--install') opts.install = true;
    else if (a === '--update-only') opts.updateOnly = true;
    else if (a === '--version') opts.version = argv[++i];
    else if (a === '--notes') opts.notes = argv[++i];
    else if (a === '--feed-dir') opts.feedDir = argv[++i];
    else if (a === '--electron-dir') opts.electronDir = argv[++i];
    else throw new Error(`未知参数：${a}（用 --help 查看用法）`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].split('/**')[1].replace(/^\s*\* ?/gm, ''));
  process.exit(0);
}

function log(message) {
  console.log(`[build] ${message}`);
}
function fail(message) {
  console.error(`[build] 失败：${message}`);
  process.exit(1);
}
function readPkg() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
}
function resolveElectronDir() {
  const candidates = [
    opts.electronDir,
    process.env.TQ_ELECTRON_DIR,
    DSH_ELECTRON,
    path.join(ROOT, 'node_modules', 'electron', 'dist')
  ].filter(Boolean);
  for (const dir of candidates) {
    const resolved = path.resolve(ROOT, dir);
    if (fs.existsSync(path.join(resolved, 'electron.exe'))) return resolved;
  }
  throw new Error('找不到 Electron 运行时（需要包含 electron.exe）。可用 --electron-dir 指定，或设置 TQ_ELECTRON_DIR。');
}
function isAscii(text) {
  return /^[\x00-\x7f]*$/.test(text);
}
async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}
function runCapture(command, args) {
  const res = spawnSync(command, args, { encoding: 'utf8', windowsHide: true });
  if (res.error) throw res.error;
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 把 src/ + assets/ + 运行时 package.json 写进一个应用目录。 */
async function writeRuntimeApp(destDir, version) {
  const pkg = readPkg();
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  await fsp.cp(path.join(ROOT, 'src'), path.join(destDir, 'src'), { recursive: true });
  await fsp.cp(path.join(ROOT, 'assets'), path.join(destDir, 'assets'), { recursive: true });
  await fsp.rm(path.join(destDir, 'assets', 'icon-master.png'), { force: true });
  await fsp.rm(path.join(destDir, 'assets', 'icon-source.svg'), { force: true });
  const runtimePkg = {
    name: pkg.name || 'polaris',
    productName: pkg.productName || PRODUCT,
    version,
    private: true,
    description: pkg.description || '',
    author: pkg.author || 'YiLeina-yamingyu',
    main: pkg.main || 'src/main/main.js'
  };
  await fsp.writeFile(path.join(destDir, 'package.json'), JSON.stringify(runtimePkg, null, 2) + '\n', 'utf8');
  const check = validateStagedApp(destDir, version);
  if (check && check.ok === false) throw new Error(`运行时应用校验失败：${check.reason}`);
  log(`运行时应用已写入：${destDir}`);
}

/** 生成独立版目录：Electron 运行时 + resources/app。 */
async function buildRuntime(version) {
  const electronDir = resolveElectronDir();
  const appOut = path.join(RELEASE_DIR, 'Polaris');
  log(`复制 Electron 运行时：${electronDir}`);
  await fsp.rm(RELEASE_DIR, { recursive: true, force: true });
  await fsp.mkdir(RELEASE_DIR, { recursive: true });
  await fsp.cp(electronDir, appOut, { recursive: true });
  const oldExe = path.join(appOut, 'electron.exe');
  const newExe = path.join(appOut, EXE_NAME);
  if (!fs.existsSync(oldExe)) throw new Error(`Electron 目录缺少 electron.exe：${electronDir}`);
  await fsp.rename(oldExe, newExe);
  await fsp.rm(path.join(appOut, 'resources', 'default_app.asar'), { force: true });
  const runtimeAppDir = path.join(appOut, 'resources', 'app');
  await writeRuntimeApp(runtimeAppDir, version);
  // 不要改写 exe 的图标/版本资源：Windows Smart App Control 会拦截哈希变化后的未签名
  // Electron。保持原版 exe，快捷方式、窗口、托盘图标由 assets/icon.ico 提供。
  log(`独立版已生成：${appOut}`);
  return { appOut, runtimeAppDir };
}

/** 在 ASCII 临时目录里打 zip（bsdtar 处理不了中文路径），校验后复制到更新源目录。 */
async function zipPayload(payloadDir, zipPath) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'polaris-zip-'));
  try {
    const stagedPayload = path.join(tmp, 'payload');
    await fsp.cp(payloadDir, stagedPayload, { recursive: true });
    // 只保留更新包需要的文件
    for (const name of await fsp.readdir(stagedPayload)) {
      if (!ZIP_ENTRIES.includes(name)) await fsp.rm(path.join(stagedPayload, name), { recursive: true, force: true });
    }
    const zipTmp = path.join(tmp, 'payload.zip');
    const res = runCapture('tar', ['-a', '-cf', zipTmp, '-C', stagedPayload, ...ZIP_ENTRIES]);
    if (res.status !== 0) throw new Error(`tar 生成 zip 失败（${res.status}）：${res.stderr || res.stdout}`);
    const stat = await fsp.stat(zipTmp);
    const sha256 = await sha256File(zipTmp);
    await fsp.mkdir(path.dirname(zipPath), { recursive: true });
    await fsp.copyFile(zipTmp, zipPath);
    log(`更新包：${zipPath}（${(stat.size / 1024).toFixed(1)} KB）`);
    return { name: path.basename(zipPath), size: stat.size, sha256 };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
}

async function writeManifest(feedDir, version, zipInfo, notes) {
  const manifest = {
    version,
    zip: zipInfo.name,
    sha256: zipInfo.sha256,
    size: zipInfo.size,
    notes: notes || '改进与修复。',
    publishedAt: new Date().toISOString()
  };
  await fsp.mkdir(feedDir, { recursive: true });
  const file = path.join(feedDir, 'manifest.json');
  await fsp.writeFile(file, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  log(`更新源：${file}（版本 ${version}，sha256 ${zipInfo.sha256.slice(0, 16)}…）`);
  return manifest;
}

async function publishFeed(feedDir) {
  const manifestFile = path.join(feedDir, 'manifest.json');
  const manifest = JSON.parse(await fsp.readFile(manifestFile, 'utf8'));
  await fsp.mkdir(PUBLISH_FEED_DIR, { recursive: true });
  await fsp.copyFile(manifestFile, path.join(PUBLISH_FEED_DIR, 'manifest.json'));
  await fsp.copyFile(path.join(feedDir, manifest.zip), path.join(PUBLISH_FEED_DIR, manifest.zip));
  log(`已同步更新源：${path.join(PUBLISH_FEED_DIR, 'manifest.json')}（版本 ${manifest.version}）`);
}

// ---------------------------------------------------------------------------
// 安装到 %LOCALAPPDATA%\Programs\Polaris、创建快捷方式、写卸载入口
// ---------------------------------------------------------------------------

function fallbackUninstallScript(installDir) {
  const escaped = installDir.replace(/'/g, "''");
  return `# 北辰 · 卸载脚本（由安装器生成）
$ErrorActionPreference = 'SilentlyContinue'
Get-Process -Name 'Polaris' | Stop-Process -Force
Start-Sleep -Milliseconds 900
$desktop = [Environment]::GetFolderPath('Desktop')
Remove-Item -LiteralPath (Join-Path $desktop '北辰.lnk') -Force
$programs = [Environment]::GetFolderPath('Programs')
Remove-Item -LiteralPath (Join-Path $programs '北辰.lnk') -Force
Remove-Item -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Polaris' -Recurse -Force
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','ping -n 2 127.0.0.1 >nul & rmdir /s /q "${escaped}"' -WindowStyle Hidden
`;
}

async function installApp(version) {
  const src = path.join(RELEASE_DIR, 'Polaris');
  if (!fs.existsSync(path.join(src, EXE_NAME))) throw new Error('release/Polaris 还没构建好，无法安装。');
  if (!isAscii(INSTALL_DIR)) {
    log(`警告：安装路径含非 ASCII 字符，Chromium 可能无法启动：${INSTALL_DIR}`);
  }
  log(`安装目标：${INSTALL_DIR}`);
  log('停止已运行的北辰进程...');
  runCapture('taskkill', ['/F', '/IM', EXE_NAME, '/T']);
  const killDev = "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'electron.exe' -and $_.CommandLine -like '*polaris*') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*polaris*scripts/launch.js*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  runCapture('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', killDev]);
  await sleep(1500);

  const parent = path.dirname(INSTALL_DIR);
  await fsp.mkdir(parent, { recursive: true });
  const staging = `${INSTALL_DIR}.new`;
  const old = `${INSTALL_DIR}.old`;
  await fsp.rm(staging, { recursive: true, force: true });
  await fsp.rm(old, { recursive: true, force: true });
  log('复制应用文件...');
  await fsp.cp(src, staging, { recursive: true });
  if (fs.existsSync(INSTALL_DIR)) {
    try {
      await fsp.rename(INSTALL_DIR, old);
    } catch {
      await fsp.rm(INSTALL_DIR, { recursive: true, force: true });
    }
  }
  await fsp.rename(staging, INSTALL_DIR);
  await fsp.rm(old, { recursive: true, force: true });
  await fsp.writeFile(path.join(INSTALL_DIR, 'install-info.json'), JSON.stringify({ version, installedAt: new Date().toISOString(), feed: path.join(PUBLISH_FEED_DIR, 'manifest.json') }, null, 2) + '\n', 'utf8');
  await fsp.writeFile(path.join(INSTALL_DIR, 'uninstall.ps1'), '\ufeff' + fallbackUninstallScript(INSTALL_DIR), 'utf8');

  const exe = path.join(INSTALL_DIR, EXE_NAME);
  const uninstallPs1 = path.join(INSTALL_DIR, 'uninstall.ps1');
  const ps = `$ErrorActionPreference = 'Stop'
$exe = '${exe.replace(/'/g, "''")}'
$work = '${INSTALL_DIR.replace(/'/g, "''")}'
$programs = [Environment]::GetFolderPath('Programs')
$desktop = [Environment]::GetFolderPath('Desktop')
$WshShell = New-Object -ComObject WScript.Shell
$icon = '${path.join(INSTALL_DIR, 'resources', 'app', 'assets', 'icon.ico').replace(/'/g, "''")}'

function New-PolarisShortcut([string]$lnk) {
  $shortcut = $WshShell.CreateShortcut($lnk)
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $work
  $shortcut.IconLocation = "$icon,0"
  $shortcut.Description = '北辰 · 把想做的事，拆成一条走得完的线'
  $shortcut.WindowStyle = 1
  $shortcut.Save()
}
New-PolarisShortcut (Join-Path $desktop '北辰.lnk')
New-PolarisShortcut (Join-Path $programs '北辰.lnk')

$uninstallKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Polaris'
New-Item -Path $uninstallKey -Force | Out-Null
Set-ItemProperty -Path $uninstallKey -Name 'DisplayName' -Value '北辰'
Set-ItemProperty -Path $uninstallKey -Name 'DisplayVersion' -Value '${version}'
Set-ItemProperty -Path $uninstallKey -Name 'Publisher' -Value 'YiLeina-yamingyu'
Set-ItemProperty -Path $uninstallKey -Name 'InstallLocation' -Value $work
Set-ItemProperty -Path $uninstallKey -Name 'DisplayIcon' -Value "$icon,0"
Set-ItemProperty -Path $uninstallKey -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty -Path $uninstallKey -Name 'NoRepair' -Value 1 -Type DWord
Set-ItemProperty -Path $uninstallKey -Name 'UninstallString' -Value ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + '${uninstallPs1.replace(/'/g, "''")}' + '"')
`;
  const psFile = path.join(os.tmpdir(), `polaris-install-${process.pid}.ps1`);
  await fsp.writeFile(psFile, '\ufeff' + ps, 'utf8');
  try {
    const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], { stdio: 'inherit' });
    if (res.status !== 0) throw new Error(`创建快捷方式/卸载入口失败（退出码 ${res.status}）`);
  } finally {
    await fsp.rm(psFile, { force: true });
  }
  log(`安装完成：${exe}`);
  log(`桌面与开始菜单快捷方式已创建：北辰.lnk`);
}

async function main() {
  const pkg = readPkg();
  const version = String(opts.version || pkg.version || '').trim();
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) fail(`版本号不合法：${version}`);
  if (opts.version && opts.version !== pkg.version) {
    log(`注意：本次构建使用 --version ${version}，package.json 的版本是 ${pkg.version}`);
  }
  const feedDir = opts.feedDir ? path.resolve(ROOT, opts.feedDir) : path.join(ROOT, 'updates');
  const notes = opts.notes || '';

  let payloadDir;
  let cleanupPayload = null;
  if (opts.updateOnly) {
    // 只做更新包：不会动 release/Polaris，也不会覆盖 Electron 运行时
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'polaris-payload-'));
    payloadDir = path.join(tmpRoot, 'app');
    cleanupPayload = tmpRoot;
    await writeRuntimeApp(payloadDir, version);
  } else {
    const built = await buildRuntime(version);
    payloadDir = built.runtimeAppDir;
  }

  try {
    const zipInfo = await zipPayload(payloadDir, path.join(feedDir, `polaris-${version}-app.zip`));
    await writeManifest(feedDir, version, zipInfo, notes);
    if (!opts.feedDir && !opts.updateOnly) await publishFeed(feedDir);
  } finally {
    if (cleanupPayload) await fsp.rm(cleanupPayload, { recursive: true, force: true });
  }

  if (opts.install) await installApp(version);
  if (opts.updateOnly) {
    log('仅更新模式完成：已刷新 updates/ 下的 zip 与 manifest.json；已安装的旧版本会在下次自动检查或点「检查更新」时升级。');
  } else {
    log('完成：release/Polaris 为独立版；updates/manifest.json 与 %APPDATA%\\polaris\\feed\\manifest.json 供已安装版本自动更新。');
  }
}

main().catch((error) => {
  fail(error && error.message ? error.message : String(error));
});
