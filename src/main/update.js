'use strict';

/**
 * 北辰 · 自动更新
 *
 * 流程：读更新清单 → 比较版本 → 下载 zip → 校验 sha256 → 解压到暂存目录 →
 * 用户点「更新并重启」→ PowerShell 助手等主进程退出 → robocopy /MIR 替换
 * resources/app → 删掉 pending 标记 → 重新启动 Polaris.exe。
 *
 * 更新包内容固定为：package.json、src/、assets/（与 resources/app 同构）。
 * 这个模块不依赖 electron，方便单元测试。
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const DEFAULT_FEED = path.join(os.homedir(), '.polaris', 'feed', 'manifest.json');
const UPDATE_CHECK_INTERVAL_MS = 60 * 1000;

function updateError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function isHttp(value) {
  return /^https?:\/\//i.test(String(value || ''));
}

function versionParts(version) {
  const match = String(version == null ? '' : version).trim().replace(/^v/i, '')
    .match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** 返回 1 表示 a 更新，-1 表示 b 更新，0 表示相同。 */
function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa || !pb) {
    const sa = String(a || '');
    const sb = String(b || '');
    return sa === sb ? 0 : (sa > sb ? 1 : -1);
  }
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function normalizeManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw updateError('UPDATE_MANIFEST', '更新清单不是有效对象。');
  }
  const version = String(raw.version || '').trim().replace(/^v/i, '');
  if (!versionParts(version)) {
    throw updateError('UPDATE_MANIFEST', '更新清单里的 version 格式不对。');
  }
  const zip = String(raw.zip || '').trim();
  if (!zip || /[\\/]/.test(zip) || zip.includes('..')) {
    throw updateError('UPDATE_MANIFEST', '更新清单里的 zip 文件名不合法。');
  }
  const sha256 = String(raw.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    throw updateError('UPDATE_MANIFEST', '更新清单缺少有效的 sha256。');
  }
  let size = 0;
  if (raw.size !== undefined && raw.size !== null) {
    size = Number(raw.size);
    if (!Number.isSafeInteger(size) || size < 0) {
      throw updateError('UPDATE_MANIFEST', '更新清单里的 size 不合法。');
    }
  }
  const notes = String(raw.notes == null ? '' : raw.notes).slice(0, 1200);
  return {
    version,
    zip,
    sha256,
    size,
    notes,
    publishedAt: raw.publishedAt ? String(raw.publishedAt) : null
  };
}

/** 更新包地址：http(s) 源按 URL 相对路径解析；本地源按清单所在目录解析。 */
function resolveAsset(feedSpec, zipName) {
  if (isHttp(feedSpec)) return new URL(zipName, feedSpec).toString();
  return path.resolve(path.dirname(feedSpec), zipName);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function fetchBuffer(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'follow' });
  } catch (err) {
    throw updateError('UPDATE_FETCH', `连不上更新源：${(err && err.message) || '网络错误'}`);
  }
  if (!res.ok) throw updateError('UPDATE_FETCH', `更新源返回 HTTP ${res.status}。`);
  return Buffer.from(await res.arrayBuffer());
}

async function readManifest(feedSpec) {
  if (isHttp(feedSpec)) {
    const buf = await fetchBuffer(feedSpec);
    try {
      return JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
    } catch (_) {
      throw updateError('UPDATE_MANIFEST', '更新清单不是合法的 JSON。');
    }
  }
  let text;
  try {
    text = await fsp.readFile(feedSpec, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') throw updateError('UPDATE_FEED', '找不到更新清单。');
    throw err;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (_) {
    throw updateError('UPDATE_MANIFEST', '更新清单不是合法的 JSON。');
  }
}

function validateStagedApp(dir, expectedVersion) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch (_) {
    throw updateError('UPDATE_STAGE', '更新包缺少合法的 package.json。');
  }
  if (String(pkg.version || '') !== String(expectedVersion || '')) {
    throw updateError('UPDATE_STAGE', `更新包版本不一致：${pkg.version || '?'} ≠ ${expectedVersion || '?'}`);
  }
  if (typeof pkg.main !== 'string' || !pkg.main.trim()) {
    throw updateError('UPDATE_STAGE', '更新包的 package.json 缺少 main。');
  }
  if (!fs.existsSync(path.join(dir, pkg.main))) {
    throw updateError('UPDATE_STAGE', '更新包缺少主程序文件。');
  }
  if (!fs.existsSync(path.join(dir, 'src', 'renderer', 'index.html'))) {
    throw updateError('UPDATE_STAGE', '更新包缺少界面文件。');
  }
  return pkg;
}

function extractZip(zipPath, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  const result = spawnSync('tar', ['-xf', zipPath, '-C', destDir], {
    windowsHide: true,
    encoding: 'utf8'
  });
  if (result.error) {
    throw updateError('UPDATE_EXTRACT', `解压更新包失败：${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim().split(/\r?\n/).pop();
    throw updateError('UPDATE_EXTRACT', `解压更新包失败：${detail || `tar 退出码 ${result.status}`}`);
  }
}

function psSingle(value) {
  return `'${String(value == null ? '' : value).replace(/'/g, "''")}'`;
}

function buildApplyScript(paths) {
  const pid = Number(paths.pid);
  if (!Number.isInteger(pid) || pid <= 0) throw updateError('UPDATE_HELPER', '无效的进程号。');
  const lines = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$source = ${psSingle(paths.stagedDir)}`,
    `$target = ${psSingle(paths.appDir)}`,
    `$exe = ${psSingle(paths.exePath)}`,
    `$pending = ${psSingle(paths.pendingFile)}`,
    '$waited = 0',
    'while ($waited -lt 120) {',
    `  $proc = Get-Process -Id ${pid} -ErrorAction SilentlyContinue`,
    '  if (-not $proc) { break }',
    '  Start-Sleep -Milliseconds 250',
    '  $waited++',
    '}',
    'Start-Sleep -Milliseconds 400',
    '$rc = 1',
    '& robocopy $source $target /MIR /NJH /NJS /NP /R:5 /W:1 | Out-Null',
    '$rc = $LASTEXITCODE',
    'if ($rc -lt 8) {',
    '  if (Test-Path -LiteralPath $pending) { Remove-Item -LiteralPath $pending -Force -ErrorAction SilentlyContinue }',
    '  Remove-Item -LiteralPath $source -Recurse -Force -ErrorAction SilentlyContinue',
    '}',
    'Start-Process -FilePath $exe'
  ];
  return lines.join('\r\n') + '\r\n';
}

function createUpdater(options) {
  const opts = options || {};
  const currentVersion = String(opts.currentVersion || '0.0.0');
  const isPackaged = !!opts.isPackaged;
  const dataDir = String(opts.dataDir || '');
  const resourcesPath = String(opts.resourcesPath || '');
  const exePath = String(opts.exePath || '');
  const defaultFeed = dataDir ? path.join(dataDir, 'feed', 'manifest.json') : DEFAULT_FEED;
  const feedSpec = String(opts.feedSpec || process.env.TQ_UPDATE_FEED || defaultFeed);
  const broadcast = typeof opts.broadcast === 'function' ? opts.broadcast : () => {};
  const quit = typeof opts.quit === 'function' ? opts.quit : () => {};
  const log = typeof opts.log === 'function' ? opts.log : () => {};

  const updatesDir = path.join(dataDir || path.dirname(feedSpec), 'updates');
  const pendingFile = path.join(updatesDir, 'pending.json');
  const appDir = resourcesPath ? path.join(resourcesPath, 'app') : '';

  let stage = null;
  let running = false;
  let autoTimer = null;
  let autoKick = null;

  const state = {
    status: isPackaged ? 'idle' : 'unsupported',
    currentVersion,
    latestVersion: null,
    notes: '',
    publishedAt: null,
    error: '',
    lastCheckedAt: null,
    packaged: isPackaged,
    feedKind: isHttp(feedSpec) ? 'http' : 'local',
    feed: feedSpec
  };

  function snapshot() {
    return {
      status: state.status,
      currentVersion: state.currentVersion,
      latestVersion: state.latestVersion,
      notes: state.notes,
      publishedAt: state.publishedAt,
      error: state.error,
      lastCheckedAt: state.lastCheckedAt,
      packaged: state.packaged,
      feedKind: state.feedKind,
      feed: state.feed
    };
  }

  function setState(patch) {
    Object.assign(state, patch);
    try {
      broadcast(snapshot());
    } catch (err) {
      log(`[update] broadcast: ${err.message}`);
    }
  }

  function safeRm(target) {
    if (!target) return;
    try { fs.rmSync(target, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }

  function readPending() {
    try {
      const raw = JSON.parse(fs.readFileSync(pendingFile, 'utf8').replace(/^\uFEFF/, ''));
      if (!raw || typeof raw !== 'object') return null;
      const version = String(raw.version || '');
      const dir = String(raw.stagedDir || '');
      if (!versionParts(version) || !dir) return null;
      const resolved = path.resolve(dir);
      if (!resolved.startsWith(path.resolve(updatesDir) + path.sep)) return null;
      return {
        version,
        notes: String(raw.notes || ''),
        publishedAt: raw.publishedAt ? String(raw.publishedAt) : null,
        stagedDir: resolved,
        createdAt: Number(raw.createdAt) || 0
      };
    } catch (_) {
      return null;
    }
  }

  function clearPending() {
    safeRm(pendingFile);
    stage = null;
  }

  function resumePending() {
    if (!isPackaged) return false;
    const pending = readPending();
    if (!pending) return false;
    if (compareVersions(pending.version, currentVersion) <= 0) {
      clearPending();
      safeRm(pending.stagedDir);
      return false;
    }
    try {
      validateStagedApp(pending.stagedDir, pending.version);
    } catch (err) {
      log(`[update] pending invalid: ${err.message}`);
      clearPending();
      safeRm(pending.stagedDir);
      return false;
    }
    stage = pending;
    setState({
      status: 'ready',
      latestVersion: pending.version,
      notes: pending.notes,
      publishedAt: pending.publishedAt,
      error: ''
    });
    return true;
  }

  async function check(options) {
    const manual = !!(options && options.manual);
    if (!isPackaged) {
      if (manual) setState({ status: 'unsupported', error: '' });
      return snapshot();
    }
    if (running) return snapshot();
    if (state.status === 'ready' || state.status === 'applying') return snapshot();
    running = true;
    try {
      setState({ status: 'checking', error: '' });
      const manifest = normalizeManifest(await readManifest(feedSpec));
      const checkedAt = Date.now();
      if (compareVersions(manifest.version, currentVersion) <= 0) {
        if (stage) {
          safeRm(stage.stagedDir);
          clearPending();
        }
        setState({
          status: 'up-to-date',
          latestVersion: manifest.version,
          notes: manifest.notes,
          publishedAt: manifest.publishedAt,
          lastCheckedAt: checkedAt
        });
        return snapshot();
      }

      const pending = readPending();
      if (pending && pending.version === manifest.version) {
        try {
          validateStagedApp(pending.stagedDir, pending.version);
          stage = { ...pending, notes: manifest.notes || pending.notes, publishedAt: manifest.publishedAt };
          setState({
            status: 'ready',
            latestVersion: manifest.version,
            notes: manifest.notes || pending.notes,
            publishedAt: manifest.publishedAt,
            lastCheckedAt: checkedAt,
            error: ''
          });
          return snapshot();
        } catch (_) {
          clearPending();
          safeRm(pending.stagedDir);
        }
      }

      setState({
        status: 'downloading',
        latestVersion: manifest.version,
        notes: manifest.notes,
        publishedAt: manifest.publishedAt,
        lastCheckedAt: checkedAt
      });
      fs.mkdirSync(updatesDir, { recursive: true });
      const asset = resolveAsset(feedSpec, manifest.zip);
      const zipPath = path.join(updatesDir, manifest.zip);
      if (isHttp(asset)) {
        await fsp.writeFile(zipPath, await fetchBuffer(asset));
      } else {
        try {
          await fsp.copyFile(asset, zipPath);
        } catch (err) {
          if (err && err.code === 'ENOENT') throw updateError('UPDATE_ASSET', '找不到更新包文件。');
          throw err;
        }
      }
      try {
        const stat = fs.statSync(zipPath);
        if (manifest.size && stat.size !== manifest.size) {
          throw updateError('UPDATE_SIZE', '更新包大小与清单不一致。');
        }
        const hash = await sha256File(zipPath);
        if (hash !== manifest.sha256) {
          throw updateError('UPDATE_HASH', '更新包校验失败（sha256 不匹配）。');
        }
        const stagedDir = path.join(updatesDir, `staged-${manifest.version}`);
        extractZip(zipPath, stagedDir);
        validateStagedApp(stagedDir, manifest.version);
        const pendingData = {
          version: manifest.version,
          notes: manifest.notes,
          publishedAt: manifest.publishedAt,
          stagedDir,
          createdAt: Date.now()
        };
        await fsp.writeFile(pendingFile, JSON.stringify(pendingData, null, 2), 'utf8');
        stage = pendingData;
        try {
          for (const name of fs.readdirSync(updatesDir)) {
            if (name.startsWith('staged-') && name !== path.basename(stagedDir)) {
              safeRm(path.join(updatesDir, name));
            }
          }
        } catch (_) { /* ignore cleanup failures */ }
        setState({
          status: 'ready',
          latestVersion: manifest.version,
          notes: manifest.notes,
          publishedAt: manifest.publishedAt,
          error: ''
        });
        return snapshot();
      } catch (err) {
        safeRm(zipPath);
        throw err;
      }
    } catch (err) {
      const message = (err && err.message) || '检查更新失败。';
      log(`[update] check failed: ${message}`);
      setState({ status: 'error', error: message });
      return snapshot();
    } finally {
      running = false;
    }
  }

  async function apply() {
    if (!isPackaged) throw updateError('UPDATE_UNSUPPORTED', '开发模式（源码运行）不能应用更新。');
    const pending = readPending();
    if (!pending) throw updateError('UPDATE_NOT_READY', '没有准备好的更新，先检查更新。');
    if (compareVersions(pending.version, currentVersion) <= 0) {
      throw updateError('UPDATE_NOT_READY', '准备好的更新版本不比当前版本新。');
    }
    validateStagedApp(pending.stagedDir, pending.version);
    if (!appDir || !exePath) throw updateError('UPDATE_UNSUPPORTED', '当前环境不支持自动更新。');
    fs.mkdirSync(updatesDir, { recursive: true });
    const scriptPath = path.join(updatesDir, 'apply-update.ps1');
    const script = buildApplyScript({
      pid: process.pid,
      stagedDir: pending.stagedDir,
      appDir,
      exePath,
      pendingFile
    });
    await fsp.writeFile(scriptPath, '\uFEFF' + script, 'utf8');
    // 关键：Electron 退出时会把同一 Job 里的子进程一起带走，直接 spawn powershell 的更新
    // 助手会在应用退出瞬间被杀掉。交给已经在运行的 Explorer 去启动 cmd → powershell，
    // 这样助手进程属于 Explorer，不随应用退出而终止。
    const cmdPath = path.join(updatesDir, 'apply-update.cmd');
    const cmdText = `@echo off\r\npowershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${scriptPath}"\r\n`;
    await fsp.writeFile(cmdPath, cmdText, 'ascii');
    setState({ status: 'applying', error: '' });
    const child = spawn('explorer.exe', [cmdPath], { detached: true, stdio: 'ignore', windowsHide: true });
    let quitting = false;
    const quitSoon = () => {
      if (quitting) return;
      quitting = true;
      setTimeout(() => {
        try { quit(); } catch (err) { log(`[update] quit: ${err.message}`); }
      }, 900);
    };
    child.once('spawn', quitSoon);
    child.once('error', (err) => {
      log(`[update] helper error: ${err.message}`);
      setState({ status: 'error', error: '无法启动更新助手，请确认 PowerShell 可用。' });
    });
    child.unref();
    return { ok: true };
  }

  function startAutoCheck() {
    if (!isPackaged) return;
    resumePending();
    const run = () => {
      if (!['idle', 'up-to-date', 'error', 'unsupported'].includes(state.status)) return;
      check().catch((err) => log(`[update] auto: ${(err && err.message) || err}`));
    };
    autoKick = setTimeout(run, 2500);
    autoTimer = setInterval(run, UPDATE_CHECK_INTERVAL_MS);
    if (autoKick.unref) autoKick.unref();
    if (autoTimer.unref) autoTimer.unref();
  }

  function stopAutoCheck() {
    if (autoKick) clearTimeout(autoKick);
    if (autoTimer) clearInterval(autoTimer);
    autoKick = null;
    autoTimer = null;
  }

  return { snapshot, check, apply, resumePending, startAutoCheck, stopAutoCheck };
}

module.exports = {
  DEFAULT_FEED,
  UPDATE_CHECK_INTERVAL_MS,
  compareVersions,
  normalizeManifest,
  resolveAsset,
  validateStagedApp,
  buildApplyScript,
  createUpdater
};
