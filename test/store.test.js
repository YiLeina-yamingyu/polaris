'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const content = require('../src/shared/content.js');
const { QuestStore } = require('../src/main/store.js');

const GOOD_EVIDENCE = {
  passed: true,
  answer: '用自己的话讲清楚关键点',
  score: 88,
  feedback: '关键点都答到了。',
  hit: ['关键点'],
  missed: []
};

function makeStore(t, options = {}) {
  const dataDir = options.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-test-'));
  if (!options.dataDir) t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  let now = options.start ?? 1_700_000_000_000;
  const store = new QuestStore({
    dataDir,
    content,
    now: () => now,
    random: options.random || (() => 0)
  });
  return {
    store,
    dataDir,
    now: () => now,
    advance: (ms) => { now += ms; }
  };
}

function complete(store, stageId, unitId, evidence = {}) {
  return store.markUnit(stageId, unitId, true, { ...GOOD_EVIDENCE, ...evidence });
}

test('fresh state: tasks, evidence slot, only stage 0 unlocked, no key or old settings exposed', (t) => {
  const { store } = makeStore(t);
  const pub = store.getPublicState();

  assert.equal(pub.version, 2);
  assert.deepEqual(Object.keys(pub.stages['0'].units).sort(), ['0.1', '0.2', '0.3']);
  assert.deepEqual(pub.stages['0'].units['0.1'], { doneAt: null, evidence: null });
  assert.equal(pub.stages['0'].trial.status, null);
  assert.equal(store.isUnlocked('0'), true);
  assert.equal(store.isUnlocked('1'), false);
  assert.equal('apiKeyEnc' in pub.settings, false);
  assert.equal('notificationsEnabled' in store.state.settings, false);
  assert.equal('muteDate' in store.state.settings, false);
  assert.throws(() => store.markUnit('1', '1.1', true, GOOD_EVIDENCE), (err) => err.code === 'LOCKED');
});

test('task completion needs verification evidence, and thresholds unlock instead of auto-scheduling', (t) => {
  const { store } = makeStore(t);

  assert.throws(() => store.markUnit('0', '0.1', true), (err) => err.code === 'VERIFY_REQUIRED');
  assert.throws(() => store.markUnit('0', '0.1', true, { passed: false, score: 40 }), (err) => err.code === 'VERIFY_REQUIRED');
  assert.equal(store.state.stages['0'].units['0.1'].doneAt, null);

  const first = complete(store, '0', '0.1');
  assert.deepEqual(first.unlocked, [1]);
  assert.equal(store.state.challenges.length, 0);
  assert.deepEqual(store.state.thresholdFired['0'], [1]);

  // Re-marking the same unit must not fire anything else.
  assert.deepEqual(complete(store, '0', '0.1').unlocked, []);
  assert.deepEqual(store.state.thresholdFired['0'], [1]);

  const second = complete(store, '0', '0.2');
  assert.deepEqual(second.unlocked, [2]);
  assert.deepEqual(complete(store, '0', '0.3').unlocked, []);
  assert.equal(store.state.challenges.length, 0);
  assert.deepEqual(store.state.thresholdFired['0'], [1, 2]);

  const pub = store.getPublicState();
  assert.equal(pub.stages['0'].units['0.1'].evidence.score, 88);
  assert.equal(pub.stages['0'].units['0.1'].evidence.passed, undefined);
  assert.equal(pub.stages['0'].units['0.1'].evidence.answer, GOOD_EVIDENCE.answer);

  assert.throws(() => store.markUnit('0', 'nope', true, GOOD_EVIDENCE), (err) => err.code === 'NO_UNIT');
});

test('undo rolls back a threshold that has not become a challenge, clears evidence, and can be re-earned', (t) => {
  const { store } = makeStore(t);
  complete(store, '0', '0.1');
  complete(store, '0', '0.2');
  assert.deepEqual(store.state.thresholdFired['0'], [1, 2]);

  const undone = store.markUnit('0', '0.2', false);
  assert.deepEqual(undone.unlocked, []);
  assert.equal(store.state.stages['0'].units['0.2'].doneAt, null);
  assert.equal(store.state.stages['0'].units['0.2'].evidence, null);
  assert.deepEqual(store.state.thresholdFired['0'], [1]);
  assert.equal(store.doneUnitCount('0'), 1);

  const again = complete(store, '0', '0.2');
  assert.deepEqual(again.unlocked, [2]);
  assert.deepEqual(store.state.thresholdFired['0'], [1, 2]);

  // A threshold with an existing challenge record stays unlocked after undo.
  const { record } = store.startChallenge('0', 1);
  assert.equal(record.status, 'accepted');
  store.markUnit('0', '0.1', false);
  assert.equal(store.doneUnitCount('0'), 1);
  assert.deepEqual(store.state.thresholdFired['0'], [1]);
});

test('trial flow: all tasks gate, answers, pass verdict, ledger and stage 1 unlock', (t) => {
  const { store } = makeStore(t);
  for (const unit of ['0.1', '0.2', '0.3']) complete(store, '0', unit);

  assert.throws(() => store.startTrial('1'), (err) => err.code === 'LOCKED');

  const session = store.startTrial('0');
  assert.equal(session.round, 1);
  assert.equal(session.messages.length, 1);
  assert.equal(session.messages[0].role, 'assistant');

  for (let i = 0; i < 5; i += 1) {
    store.appendTrialUser('0', '我的回答：先把环境、请求和返回字段的关系讲清楚。');
    store.appendTrialAssistant('0', '追问一个为什么。', Math.min(3, i + 1));
  }
  assert.equal(store.state.stages['0'].trial.session.userAnswers, 5);
  assert.throws(() => store.appendTrialUser('0', '   '), (err) => err.code === 'EMPTY_ANSWER');

  const attempt = store.finalizeTrial('0', {
    passed: true,
    message: '过了',
    strengths: ['能说清链路'],
    gaps: []
  });
  assert.equal(attempt.passed, true);
  assert.equal(store.state.stages['0'].trial.status, 'passed');
  assert.equal(store.state.stages['0'].trial.session, null);
  assert.equal(store.isUnlocked('1'), true);
  assert.equal(store.state.ledger.length, 1);
  assert.match(store.state.ledger[0].title, /API/);
  assert.throws(() => store.markUnit('0', '0.1', false), (err) => err.code === 'ALREADY_PASSED');
  assert.throws(() => store.startTrial('1'), (err) => err.code === 'UNITS_PENDING');
});

test('tasks can be undone during a trial, and a trial can be dropped and restarted', (t) => {
  const { store } = makeStore(t);
  for (const unit of ['0.1', '0.2', '0.3']) complete(store, '0', unit);
  store.startTrial('0');
  store.appendTrialUser('0', '先答一句');
  assert.equal(store.state.stages['0'].trial.session.userAnswers, 1);

  // Undo stays available while a trial is in progress and does not touch the trial itself.
  const undone = store.markUnit('0', '0.3', false);
  assert.equal(store.state.stages['0'].units['0.3'].doneAt, null);
  assert.deepEqual(undone.unlocked, []);
  assert.equal(store.state.stages['0'].trial.status, 'in_progress');
  assert.throws(
    () => store.finalizeTrial('0', { passed: true, message: '过了' }),
    (err) => err.code === 'UNITS_PENDING'
  );
  assert.equal(store.state.stages['0'].trial.status, 'in_progress');

  assert.equal(store.cancelTrial('0'), true);
  assert.equal(store.state.stages['0'].trial.status, null);
  assert.equal(store.state.stages['0'].trial.session, null);
  assert.throws(() => store.cancelTrial('0'), (err) => err.code === 'NO_TRIAL_SESSION');
  assert.throws(() => store.appendTrialUser('0', 'x'), (err) => err.code === 'NO_TRIAL_SESSION');

  complete(store, '0', '0.3');
  const session = store.startTrial('0');
  assert.equal(session.round, 1);
  assert.equal(session.userAnswers, 0);
});

test('manual challenge: unlock, start with timer, hint, grade, persistence, next challenge', (t) => {
  const { store, dataDir } = makeStore(t);

  assert.throws(() => store.startChallenge('0', 1), (err) => err.code === 'NOT_UNLOCKED');
  assert.throws(() => store.startChallenge('0', 3), (err) => err.code === 'BAD_THRESHOLD');

  complete(store, '0', '0.1');
  assert.throws(() => store.startChallenge('0', 3), (err) => err.code === 'BAD_THRESHOLD');
  assert.throws(() => store.startChallenge('0', 2), (err) => err.code === 'NOT_UNLOCKED');

  const { record, challenge } = store.startChallenge('0', 1);
  assert.equal(challenge.id, 'C0-1');
  assert.equal(record.status, 'accepted');
  assert.equal(record.expiresAt - record.acceptedAt, 8 * 60 * 1000);
  assert.throws(() => store.startChallenge('0', 1), (err) => err.code === 'ALREADY_STARTED');

  complete(store, '0', '0.2');
  assert.throws(() => store.startChallenge('0', 2), (err) => err.code === 'ACTIVE_CHALLENGE');

  assert.throws(() => store.revealHint(record.id, 3), (err) => err.code === 'BAD_HINT');
  const hint = store.revealHint(record.id, 0);
  assert.ok(hint.hint.length > 5);
  assert.deepEqual(record.hintsUsed, [0]);

  assert.throws(() => store.startGrading(record.id, '   '), (err) => err.code === 'EMPTY_ANSWER');
  const started = store.startGrading(record.id, '第一，先看环境变量……第二，再看状态码……第三，最后打印响应体。');
  assert.equal(started.expired, false);
  assert.equal(record.status, 'grading');

  const finished = store.finalizeChallenge(record.id, {
    verdict: 'pass',
    score: 88.4,
    feedback: '答得不错',
    hit: ['环境变量'],
    missed: []
  });
  assert.equal(finished.status, 'submitted');
  assert.equal(finished.result.score, 88);
  assert.equal(finished.result.verdict, 'pass');
  assert.equal(finished.stars, 2); // one hint used = one star lost
  assert.throws(() => store.finalizeChallenge(record.id, { verdict: 'pass' }), (err) => err.code === 'INVALID_STATE');

  const next = store.startChallenge('0', 2);
  assert.equal(next.challenge.id, 'C0-2');

  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
  assert.equal(onDisk.challenges.length, 2);
  assert.equal(onDisk.challenges[0].status, 'submitted');
  assert.equal(onDisk.challenges[0].result.verdict, 'pass');
  assert.equal(onDisk.challenges[1].status, 'accepted');
  assert.equal(store.getPublicState().settings.apiKeyEnc, undefined);
});

test('challenge timing: manual start expires by deadline; nothing is delivered automatically', (t) => {
  const { store, advance } = makeStore(t);
  complete(store, '0', '0.1');
  complete(store, '0', '0.2');

  const { record } = store.startChallenge('0', 1);
  assert.deepEqual(store.checkDue(), { changed: false, toNotify: [] });

  advance(9 * 60 * 1000);
  const after = store.checkDue();
  assert.equal(after.changed, true);
  assert.equal(after.toNotify.length, 0);
  assert.equal(record.status, 'expired');
  assert.equal(store.state.challenges.length, 1);

  // A threshold is still used up once a challenge was started for it.
  assert.throws(() => store.startChallenge('0', 1), (err) => err.code === 'ALREADY_STARTED');
  const second = store.startChallenge('0', 2);
  assert.equal(second.challenge.id, 'C0-2');
});

test('v1 state is migrated: old settings removed, evidence slots added, pending records dropped but threshold kept', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-migrate-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const old = {
    version: 1,
    createdAt: 1,
    updatedAt: 2,
    settings: {
      model: 'deepseek-chat',
      baseUrl: 'https://api.deepseek.com',
      apiKeyEnc: null,
      notificationsEnabled: true,
      muteDate: '2026-01-01',
      challengeDelayMaxHours: 48,
      challengeMinGapHours: 48
    },
    stages: {
      '0': {
        units: { '0.1': { doneAt: 123 } },
        trial: { status: null, session: null, attempts: [], lastVerdict: null, passedAt: null }
      }
    },
    thresholdFired: {},
    challenges: [
      {
        id: 'rec_old', challengeId: 'C0-1', stageId: '0', threshold: 1, status: 'scheduled',
        scheduledAt: 1, dueAt: 2, notifiedAt: null, acceptedAt: null, expiresAt: null,
        submittedAt: null, finishedAt: null, answer: null, hintsUsed: [], result: null, stars: 0
      },
      {
        id: 'rec_done', challengeId: 'C0-1', stageId: '0', threshold: 1, status: 'submitted',
        acceptedAt: 1, expiresAt: 2, submittedAt: 3, finishedAt: 4, answer: 'a', hintsUsed: [],
        result: { verdict: 'pass', score: 90, feedback: 'ok', hit: [], missed: [] }, stars: 3
      }
    ],
    ledger: []
  };
  fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify(old), 'utf8');

  const store = new QuestStore({ dataDir, content });
  assert.equal(store.state.version, 2);
  assert.equal('notificationsEnabled' in store.state.settings, false);
  assert.equal('muteDate' in store.state.settings, false);
  assert.equal(store.state.stages['0'].units['0.1'].doneAt, 123);
  assert.equal(store.state.stages['0'].units['0.1'].evidence, null);
  assert.equal(store.state.stages['0'].units['0.2'].evidence, null);
  assert.deepEqual(store.state.challenges.map((c) => c.id), ['rec_done']);
  assert.deepEqual(store.state.thresholdFired['0'], [1]);

  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
  assert.equal(onDisk.version, 2);
  assert.equal(onDisk.challenges.length, 1);
});

test('full journey content: 7 stages, 40 verified tasks, trials and 16 challenges are complete', () => {
  assert.equal(content.stages.length, 7);
  assert.deepEqual(content.stages.map((s) => s.id), ['0', '1', '2', '3', '4', '5', '6']);

  const challengeIds = new Set(content.challenges.map((c) => c.id));
  assert.equal(challengeIds.size, content.challenges.length, 'challenge ids must be unique');
  assert.equal(content.challenges.length, 16);

  let taskCount = 0;
  const unitIds = new Set();
  for (const stage of content.stages) {
    const units = stage.units || [];
    assert.ok(units.length >= 3, `stage ${stage.id} should have tasks`);
    assert.ok(stage.trial, `stage ${stage.id} should have a trial`);
    assert.ok(stage.trial.keyPoints.length >= 4, `stage ${stage.id} trial needs key points`);
    assert.ok(stage.trial.opening && stage.trial.opening.length > 10);
    assert.ok(stage.trial.rounds && stage.trial.rounds.length >= 2);
    assert.deepEqual(stage.challengeThresholds.length, 2, `stage ${stage.id} needs two thresholds`);
    for (const t of stage.challengeThresholds) assert.ok(t >= 1 && t < units.length, `threshold ${t} should leave tasks for later`);
    assert.equal(stage.challengePool.length, stage.id === '1' ? 4 : 2, `stage ${stage.id} challenge pool size`);

    for (const unit of units) {
      taskCount += 1;
      assert.ok(!unitIds.has(unit.id), `duplicate unit id ${unit.id}`);
      unitIds.add(unit.id);
      assert.ok(unit.title && unit.can && unit.learn, `unit ${unit.id} is missing copy`);
      assert.ok(unit.check, `unit ${unit.id} needs a verification check`);
      assert.ok(unit.check.question && unit.check.rubric, `unit ${unit.id} check needs question + rubric`);
      assert.ok(Array.isArray(unit.check.keywords) && unit.check.keywords.length >= 3, `unit ${unit.id} check needs keywords`);
      assert.ok(unit.check.minHits >= 1 && unit.check.minHits <= unit.check.keywords.length);
    }
    for (const cid of stage.challengePool) {
      const challenge = content.challenges.find((c) => c.id === cid);
      assert.ok(challenge, `challenge ${cid} referenced by stage ${stage.id} is missing`);
      assert.equal(challenge.stageId, stage.id);
      assert.ok(challenge.questions.length >= 2 && challenge.hints.length >= 2 && challenge.keyPoints.length >= 3, `${cid} shape is incomplete`);
    }
  }
  assert.equal(taskCount, 40);
});
