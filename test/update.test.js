'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const {
  compareVersions,
  normalizeManifest,
  resolveAsset,
  buildApplyScript,
  createUpdater
} = require('../src/main/update.js');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function hasTar() {
  const r = spawnSync('tar', ['--version'], { windowsHide: true });
  return r.status === 0;
}

function makePayloadZip(t, version) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tq-upd-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const payload = path.join(root, 'payload');
  fs.mkdirSync(path.join(payload, 'src', 'main'), { recursive: true });
  fs.mkdirSync(path.join(payload, 'src', 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(payload, 'package.json'), JSON.stringify({
    name: 'polaris',
    version,
    main: 'src/main/main.js'
  }));
  fs.writeFileSync(path.join(payload, 'src', 'main', 'main.js'), '// test main\n');
  fs.writeFileSync(path.join(payload, 'src', 'renderer', 'index.html'), '<!doctype html>\n');
  const zipPath = path.join(root, `polaris-${version}-app.zip`);
  const res = spawnSync('tar', ['-a', '-cf', zipPath, '-C', payload, 'package.json', 'src'], {
    windowsHide: true,
    encoding: 'utf8'
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const buf = fs.readFileSync(zipPath);
  const manifest = {
    version,
    notes: `测试更新 ${version}`,
    publishedAt: new Date().toISOString(),
    zip: path.basename(zipPath),
    sha256: sha256(buf),
    size: buf.length
  };
  const feedPath = path.join(root, 'manifest.json');
  fs.writeFileSync(feedPath, JSON.stringify(manifest));
  return { root, feedPath, manifest, zipPath };
}

test('compareVersions handles prefixes and numeric ordering', () => {
  assert.equal(compareVersions('0.2.0', '0.2.0'), 0);
  assert.equal(compareVersions('v0.2.1', '0.2.0'), 1);
  assert.equal(compareVersions('0.9.9', '0.10.0'), -1);
  assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
});

test('normalizeManifest validates fields and rejects unsafe zip names', () => {
  const ok = normalizeManifest({
    version: 'v1.2.3',
    zip: 'polaris-1.2.3-app.zip',
    sha256: 'a'.repeat(64),
    size: 123,
    notes: '更新说明'
  });
  assert.equal(ok.version, '1.2.3');
  assert.equal(ok.zip, 'polaris-1.2.3-app.zip');
  assert.equal(ok.size, 123);
  assert.equal(ok.notes, '更新说明');

  assert.throws(() => normalizeManifest(null), (err) => err.code === 'UPDATE_MANIFEST');
  assert.throws(() => normalizeManifest({ version: 'x', zip: 'a.zip', sha256: 'a'.repeat(64) }), (err) => err.code === 'UPDATE_MANIFEST');
  assert.throws(() => normalizeManifest({ version: '1.0.0', zip: '../a.zip', sha256: 'a'.repeat(64) }), (err) => err.code === 'UPDATE_MANIFEST');
  assert.throws(() => normalizeManifest({ version: '1.0.0', zip: 'a.zip', sha256: 'abc' }), (err) => err.code === 'UPDATE_MANIFEST');
  assert.throws(() => normalizeManifest({ version: '1.0.0', zip: 'a.zip', sha256: 'a'.repeat(64), size: -1 }), (err) => err.code === 'UPDATE_MANIFEST');
});

test('resolveAsset handles local and http feeds', () => {
  assert.equal(
    resolveAsset('C:\\app\\updates\\manifest.json', 'app.zip'),
    path.resolve('C:\\app\\updates', 'app.zip')
  );
  assert.equal(
    resolveAsset('https://example.com/updates/manifest.json', 'app.zip'),
    'https://example.com/updates/app.zip'
  );
});

test('buildApplyScript writes a safe robocopy helper', () => {
  const script = buildApplyScript({
    pid: 4321,
    stagedDir: "C:\\Users\\O'Brien\\AppData\\Roaming\\polaris\\updates\\staged-0.2.1",
    appDir: 'C:\\Users\\ZMY\\AppData\\Local\\Programs\\Polaris\\resources\\app',
    exePath: 'C:\\Users\\ZMY\\AppData\\Local\\Programs\\Polaris\\Polaris.exe',
    pendingFile: 'C:\\Users\\ZMY\\AppData\\Roaming\\polaris\\updates\\pending.json'
  });
  assert.match(script, /Get-Process -Id 4321/);
  assert.match(script, /robocopy \$source \$target \/MIR/);
  assert.match(script, /'C:\\Users\\O''Brien\\AppData\\Roaming/);
  assert.match(script, /Start-Process -FilePath \$exe/);
  assert.throws(() => buildApplyScript({ pid: 0 }), (err) => err.code === 'UPDATE_HELPER');
});

test('dev mode never claims update support', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tq-upd-dev-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const updater = createUpdater({
    currentVersion: '0.2.0',
    isPackaged: false,
    dataDir: path.join(root, 'data'),
    resourcesPath: path.join(root, 'resources'),
    exePath: path.join(root, 'fake.exe'),
    feedSpec: path.join(root, 'missing.json')
  });
  assert.equal(updater.snapshot().status, 'unsupported');
  const snap = await updater.check({ manual: true });
  assert.equal(snap.status, 'unsupported');
  await assert.rejects(() => updater.apply(), (err) => err.code === 'UPDATE_UNSUPPORTED');
});

test('check downloads, verifies, stages and resumePending restores ready', async (t) => {
  if (!hasTar()) { t.skip('tar is not available'); return; }
  const { root, feedPath, manifest } = makePayloadZip(t, '9.9.9');
  const dataDir = path.join(root, 'data');
  const resourcesPath = path.join(root, 'resources');
  const events = [];
  const updater = createUpdater({
    currentVersion: '1.0.0',
    isPackaged: true,
    dataDir,
    resourcesPath,
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: feedPath,
    broadcast: (snap) => events.push(snap)
  });

  const snap = await updater.check({ manual: true });
  assert.equal(snap.status, 'ready', snap.error || '');
  assert.equal(snap.latestVersion, '9.9.9');
  assert.equal(snap.notes, manifest.notes);
  assert.ok(fs.existsSync(path.join(dataDir, 'updates', manifest.zip)));
  assert.ok(fs.existsSync(path.join(dataDir, 'updates', 'pending.json')));
  assert.ok(fs.existsSync(path.join(dataDir, 'updates', 'staged-9.9.9', 'package.json')));
  assert.ok(events.some((s) => s.status === 'downloading'));
  assert.equal(events[events.length - 1].status, 'ready');

  const resumed = createUpdater({
    currentVersion: '1.0.0',
    isPackaged: true,
    dataDir,
    resourcesPath,
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: feedPath
  });
  assert.equal(resumed.resumePending(), true);
  assert.equal(resumed.snapshot().status, 'ready');
  assert.equal(resumed.snapshot().latestVersion, '9.9.9');

  const current = createUpdater({
    currentVersion: '9.9.9',
    isPackaged: true,
    dataDir,
    resourcesPath,
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: feedPath
  });
  assert.equal(current.resumePending(), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'pending.json')), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'staged-9.9.9')), false);
});

test('check reports up-to-date without staging', async (t) => {
  if (!hasTar()) { t.skip('tar is not available'); return; }
  const { root, feedPath } = makePayloadZip(t, '1.0.0');
  const dataDir = path.join(root, 'data');
  const updater = createUpdater({
    currentVersion: '1.0.0',
    isPackaged: true,
    dataDir,
    resourcesPath: path.join(root, 'resources'),
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: feedPath
  });
  const snap = await updater.check({ manual: true });
  assert.equal(snap.status, 'up-to-date');
  assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'pending.json')), false);
});

test('check rejects a tampered package sha256', async (t) => {
  if (!hasTar()) { t.skip('tar is not available'); return; }
  const { root, feedPath, manifest } = makePayloadZip(t, '9.9.9');
  const tampered = { ...manifest, sha256: '0'.repeat(64) };
  fs.writeFileSync(feedPath, JSON.stringify(tampered));
  const dataDir = path.join(root, 'data');
  const updater = createUpdater({
    currentVersion: '1.0.0',
    isPackaged: true,
    dataDir,
    resourcesPath: path.join(root, 'resources'),
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: feedPath
  });
  const snap = await updater.check({ manual: true });
  assert.equal(snap.status, 'error');
  assert.match(snap.error, /sha256/);
  assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'pending.json')), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'staged-9.9.9')), false);
});

test('check reports a missing feed without throwing', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tq-upd-missing-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const updater = createUpdater({
    currentVersion: '0.2.0',
    isPackaged: true,
    dataDir: path.join(root, 'data'),
    resourcesPath: path.join(root, 'resources'),
    exePath: path.join(root, 'Polaris.exe'),
    feedSpec: path.join(root, 'nope', 'manifest.json')
  });
  const snap = await updater.check({ manual: true });
  assert.equal(snap.status, 'error');
  assert.match(snap.error, /找不到更新清单/);
});
