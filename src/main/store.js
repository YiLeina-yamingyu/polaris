'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DAY_MS = 24 * 60 * 60 * 1000;

function questError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function dateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const DEFAULT_SETTINGS = {
  model: 'deepseek-chat',
  baseUrl: 'https://api.deepseek.com',
  apiKeyEnc: null
};

function freshState(content, now) {
  const stages = {};
  for (const stage of content.stages) {
    const units = {};
    for (const unit of stage.units) units[unit.id] = { doneAt: null, evidence: null };
    stages[stage.id] = {
      units,
      trial: {
        status: null,
        session: null,
        attempts: [],
        lastVerdict: null,
        passedAt: null
      }
    };
  }
  return {
    version: 2,
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SETTINGS },
    stages,
    thresholdFired: {},
    challenges: [],
    ledger: []
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function publicState(state) {
  const out = clone(state);
  if (out.settings) delete out.settings.apiKeyEnc;
  return out;
}

class QuestStore {
  constructor(options) {
    this.content = options.content;
    this.dataDir = options.dataDir;
    this.stateFile = path.join(this.dataDir, 'state.json');
    this.now = options.now || (() => Date.now());
    this.random = options.random || Math.random;
    this.state = this.load();
    const migrated = this.ensureShape();
    this.recoverOnLoad();
    if (migrated) this.save();
  }

  fresh() {
    return freshState(this.content, this.now());
  }

  load() {
    try {
      const raw = fs.readFileSync(this.stateFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') throw new Error('bad state');
      return parsed;
    } catch (err) {
      if (err && err.code === 'ENOENT') return this.fresh();
      // corrupt state: keep a copy, never silently destroy it
      try {
        const bad = `${this.stateFile}.corrupt-${Date.now()}`;
        fs.copyFileSync(this.stateFile, bad);
      } catch (_) { /* ignore */ }
      console.warn('[store] 状态文件损坏，已备份并重新开始：', err.message);
      return this.fresh();
    }
  }

  ensureShape() {
    const base = this.fresh();
    const s = this.state;
    let changed = false;
    const oldSettings = s.settings || {};
    const settings = { ...base.settings, ...oldSettings };
    delete settings.notificationsEnabled;
    delete settings.muteDate;
    delete settings.challengeDelayMaxHours;
    delete settings.challengeMinGapHours;
    if (JSON.stringify(settings) !== JSON.stringify(oldSettings)) {
      s.settings = settings;
      changed = true;
    }
    s.stages = s.stages || {};
    for (const stage of this.content.stages) {
      if (!s.stages[stage.id]) {
        s.stages[stage.id] = base.stages[stage.id];
        changed = true;
      }
      const st = s.stages[stage.id];
      st.units = st.units || {};
      for (const unit of stage.units) {
        if (!st.units[unit.id]) {
          st.units[unit.id] = { doneAt: null, evidence: null };
          changed = true;
        }
        if (!Object.prototype.hasOwnProperty.call(st.units[unit.id], 'evidence')) {
          st.units[unit.id].evidence = null;
          changed = true;
        }
      }
      st.trial = st.trial || {};
      st.trial.status = st.trial.status || null;
      st.trial.session = st.trial.session || null;
      st.trial.attempts = Array.isArray(st.trial.attempts) ? st.trial.attempts : [];
      st.trial.lastVerdict = st.trial.lastVerdict || null;
      st.trial.passedAt = st.trial.passedAt || null;
    }
    s.thresholdFired = s.thresholdFired || {};
    s.challenges = Array.isArray(s.challenges) ? s.challenges : [];
    s.ledger = Array.isArray(s.ledger) ? s.ledger : [];
    // v1 scheduled challenges automatically; v2 unlocks challenges and lets the user start them.
    // Drop old pending records but keep their threshold as unlocked.
    const kept = [];
    for (const rec of s.challenges) {
      if (!rec || !rec.id) { changed = true; continue; }
      if (rec.status === 'scheduled' || rec.status === 'notified') {
        const sid = String(rec.stageId);
        if (rec.threshold != null) {
          const fired = s.thresholdFired[sid] || (s.thresholdFired[sid] = []);
          if (!fired.includes(rec.threshold)) fired.push(rec.threshold);
        }
        changed = true;
        continue;
      }
      kept.push(rec);
    }
    if (kept.length !== s.challenges.length) s.challenges = kept;
    if (s.version !== 2) {
      s.version = 2;
      changed = true;
    }
    return changed;
  }

  /**
   * Recover from a process that was closed mid-flight:
   * - a 'grading' challenge goes back to 'accepted' (or 'expired')
   * - an unfinished trial reply (last message from user) is rolled back
   * - accepted challenges past their deadline are expired
   */
  recoverOnLoad() {
    let changed = false;
    const now = this.now();
    for (const stage of this.content.stages) {
      const st = this.state.stages[stage.id];
      const trial = st && st.trial;
      if (!trial || !trial.session) {
        if (trial && trial.status === 'in_progress' && !trial.session) {
          trial.status = null;
          changed = true;
        }
        continue;
      }
      let guard = 0;
      while (trial.session.messages.length > 1 && trial.session.messages[trial.session.messages.length - 1].role === 'user' && guard++ < 10) {
        trial.session.messages.pop();
        trial.session.userAnswers = Math.max(0, (trial.session.userAnswers || 0) - 1);
        changed = true;
      }
      if (trial.session.messages.length <= 1 && (!trial.session.messages[0] || trial.session.messages[0].role !== 'assistant')) {
        trial.session = null;
        trial.status = null;
        changed = true;
      }
    }
    for (const rec of this.state.challenges) {
      if (rec.status === 'grading') {
        rec.status = 'accepted';
        rec.submittedAt = null;
        changed = true;
      }
      if (rec.status === 'accepted' && rec.expiresAt && now >= rec.expiresAt) {
        rec.status = 'expired';
        rec.finishedAt = rec.expiresAt;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      this.state.updatedAt = this.now();
      const tmp = `${this.stateFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.stateFile);
    } catch (err) {
      // fall back to a direct write if rename is blocked (e.g. antivirus)
      try {
        fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2), 'utf8');
      } catch (err2) {
        console.error('[store] 保存状态失败：', err2.message);
        throw questError('SAVE_FAILED', '本地数据保存失败，请检查磁盘空间或权限。');
      }
    }
  }

  getPublicState() {
    return publicState(this.state);
  }

  stageDef(stageId) {
    return this.content.stages.find((s) => s.id === String(stageId)) || null;
  }

  stageIndex(stageId) {
    return this.content.stages.findIndex((s) => s.id === String(stageId));
  }

  stageState(stageId) {
    const st = this.state.stages[String(stageId)];
    if (!st) throw questError('NO_STAGE', '找不到这个阶段。');
    return st;
  }

  isUnlocked(stageId) {
    const idx = this.stageIndex(stageId);
    if (idx < 0) return false;
    if (idx === 0) return true;
    const prev = this.content.stages[idx - 1];
    const prevState = this.state.stages[prev.id];
    return !!(prevState && prevState.trial && prevState.trial.status === 'passed');
  }

  doneUnitCount(stageId) {
    const st = this.stageState(stageId);
    const def = this.stageDef(stageId);
    return def.units.filter((u) => st.units[u.id] && st.units[u.id].doneAt).length;
  }

  allUnitsDone(stageId) {
    const def = this.stageDef(stageId);
    return def.units.length > 0 && this.doneUnitCount(stageId) === def.units.length;
  }

  challengeDef(challengeId) {
    return this.content.challenges.find((c) => c.id === challengeId) || null;
  }

  challengeRecord(recordId) {
    const rec = this.state.challenges.find((c) => c.id === recordId);
    if (!rec) throw questError('NO_CHALLENGE', '找不到这场挑战。');
    return rec;
  }

  markUnit(stageId, unitId, done, evidence = null) {
    const def = this.stageDef(stageId);
    if (!def) throw questError('NO_STAGE', '找不到这个阶段。');
    if (!this.isUnlocked(stageId)) throw questError('LOCKED', '先通过上一阶段的试炼，这个阶段才会解锁。');
    const st = this.stageState(stageId);
    const unitDef = def.units.find((u) => u.id === unitId);
    if (!st.units[unitId] || !unitDef) throw questError('NO_UNIT', '找不到这个任务。');
    if (st.trial.status === 'passed') throw questError('ALREADY_PASSED', '这个阶段已经通过试炼，任务状态不用再改了。');
    const now = this.now();
    const wasDone = !!st.units[unitId].doneAt;
    const willDone = !!done;
    const unlocked = [];
    if (willDone && unitDef.check && (!evidence || evidence.passed !== true)) {
      throw questError('VERIFY_REQUIRED', '先通过小验证，这个任务才会算完成。');
    }
    if (wasDone !== willDone) {
      st.units[unitId].doneAt = willDone ? now : null;
    }
    if (willDone) {
      if (!wasDone && evidence) {
        st.units[unitId].evidence = {
          at: now,
          answer: String(evidence.answer || '').trim().slice(0, 2000),
          score: Number.isFinite(Number(evidence.score)) ? Math.max(0, Math.min(100, Math.round(Number(evidence.score)))) : null,
          feedback: String(evidence.feedback || '').trim().slice(0, 800),
          hit: Array.isArray(evidence.hit) ? evidence.hit.map(String).slice(0, 8) : [],
          missed: Array.isArray(evidence.missed) ? evidence.missed.map(String).slice(0, 8) : []
        };
      }
      const fired = this.state.thresholdFired[stageId] || (this.state.thresholdFired[stageId] = []);
      const doneCount = this.doneUnitCount(stageId);
      const thresholds = [...(def.challengeThresholds || [])].sort((a, b) => a - b);
      for (const threshold of thresholds) {
        if (doneCount < threshold || fired.includes(threshold)) continue;
        fired.push(threshold);
        unlocked.push(threshold);
      }
    } else {
      st.units[unitId].evidence = null;
      // Undo rolls back thresholds that haven't been turned into an actual challenge yet.
      // A threshold with an existing challenge record stays unlocked so history is never rewritten.
      const fired = this.state.thresholdFired[stageId];
      if (Array.isArray(fired)) {
        const thresholds = [...(def.challengeThresholds || [])].map(Number);
        const doneCount = this.doneUnitCount(stageId);
        this.state.thresholdFired[stageId] = fired.filter((threshold) => {
          const t = Number(threshold);
          if (!thresholds.includes(t) || doneCount >= t) return true;
          return this.state.challenges.some((c) => String(c.stageId) === String(stageId) && Number(c.threshold) === t);
        });
      }
    }
    this.save();
    return { unlocked };
  }

  /**
   * Start an unlocked challenge manually. The timer starts immediately; there is no
   * pre-start / announced state anymore.
   */
  startChallenge(stageId, threshold) {
    const def = this.stageDef(stageId);
    if (!def) throw questError('NO_STAGE', '找不到这个阶段。');
    if (!this.isUnlocked(stageId)) throw questError('LOCKED', '先通过上一阶段的试炼，这个阶段才会解锁。');
    const t = Number(threshold);
    const thresholds = (def.challengeThresholds || []).map(Number);
    if (!Number.isFinite(t) || !thresholds.includes(t)) throw questError('BAD_THRESHOLD', '这个挑战门槛不存在。');
    const fired = (this.state.thresholdFired[String(stageId)] || []).map(Number);
    if (!fired.includes(t)) throw questError('NOT_UNLOCKED', '先完成足够多的任务，这场挑战才会解锁。');
    if (this.state.challenges.some((c) => String(c.stageId) === String(stageId) && Number(c.threshold) === t)) {
      throw questError('ALREADY_STARTED', '这个门槛的挑战已经开过了。');
    }
    if (this.state.challenges.some((c) => ['accepted', 'grading'].includes(c.status))) {
      throw questError('ACTIVE_CHALLENGE', '先把手头这场限时挑战做完，再开新的。');
    }
    const pool = (def.challengePool || []).filter((id) => this.challengeDef(id));
    const used = new Set(this.state.challenges.map((c) => c.challengeId));
    const unused = pool.filter((id) => !used.has(id));
    if (!unused.length) throw questError('NO_CHALLENGE', '这个阶段的挑战题已经全部开过了。');
    // 每个门槛对应题库里同序号的那道题（预览卡片与实际开始的题目一致）；
    // 如果那道题已经用过，就退回到第一道还没用过的题。
    const preferred = pool[thresholds.indexOf(t)];
    const picked = preferred && !used.has(preferred) ? preferred : unused[0];
    const cdef = this.challengeDef(picked);
    const now = this.now();
    const rec = {
      id: `rec_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      challengeId: picked,
      stageId: String(stageId),
      threshold: t,
      status: 'accepted',
      scheduledAt: now,
      dueAt: null,
      notifiedAt: null,
      acceptedAt: now,
      expiresAt: now + cdef.minutes * 60 * 1000,
      submittedAt: null,
      finishedAt: null,
      answer: null,
      hintsUsed: [],
      result: null,
      stars: 0
    };
    this.state.challenges.push(rec);
    this.save();
    return { record: rec, challenge: cdef };
  }

  startTrial(stageId) {
    const def = this.stageDef(stageId);
    if (!def || !def.trial) throw questError('NO_TRIAL', '这个阶段的试炼还在编写中。');
    if (!this.isUnlocked(stageId)) throw questError('LOCKED', '先通过上一阶段的试炼，这个阶段才会解锁。');
    const st = this.stageState(stageId);
    if (st.trial.status === 'passed') throw questError('ALREADY_PASSED', '这个阶段已经通过试炼了。');
    if (st.trial.status === 'in_progress' && st.trial.session) return st.trial.session;
    if (!this.allUnitsDone(stageId)) throw questError('UNITS_PENDING', '完成全部任务后，才能解锁试炼。');
    const now = this.now();
    st.trial.session = {
      stageId: String(stageId),
      startedAt: now,
      updatedAt: now,
      round: 1,
      userAnswers: 0,
      messages: [{ role: 'assistant', content: def.trial.opening }]
    };
    st.trial.status = 'in_progress';
    this.save();
    return st.trial.session;
  }

  cancelTrial(stageId) {
    const st = this.stageState(stageId);
    if (st.trial.status !== 'in_progress' || !st.trial.session) {
      throw questError('NO_TRIAL_SESSION', '现在没有进行中的试炼。');
    }
    st.trial.status = null;
    st.trial.session = null;
    this.save();
    return true;
  }

  trialSession(stageId) {
    const st = this.stageState(stageId);
    if (!st.trial.session || st.trial.status !== 'in_progress') throw questError('NO_TRIAL_SESSION', '现在没有进行中的试炼。');
    return st.trial.session;
  }

  appendTrialUser(stageId, text) {
    const st = this.stageState(stageId);
    const session = this.trialSession(stageId);
    const clean = String(text == null ? '' : text).trim();
    if (!clean) throw questError('EMPTY_ANSWER', '先写点什么再发给考官。');
    if (clean.length > 4000) throw questError('TOO_LONG', '回答太长了，压缩到 4000 字以内再发。');
    if (session.userAnswers >= 6) throw questError('TRIAL_LIMIT', '这场试炼的回答次数已经用完。');
    session.messages.push({ role: 'user', content: clean });
    session.userAnswers += 1;
    session.updatedAt = this.now();
    this.save();
    return session;
  }

  popTrialUser(stageId) {
    const st = this.state.stages[String(stageId)];
    const session = st && st.trial && st.trial.session;
    if (!session) return null;
    const last = session.messages[session.messages.length - 1];
    if (last && last.role === 'user') {
      session.messages.pop();
      session.userAnswers = Math.max(0, session.userAnswers - 1);
      session.updatedAt = this.now();
      this.save();
    }
    return session;
  }

  appendTrialAssistant(stageId, message, round) {
    const st = this.stageState(stageId);
    const session = this.trialSession(stageId);
    session.messages.push({ role: 'assistant', content: String(message || '').trim() || '……' });
    const r = Number(round);
    if (Number.isInteger(r) && r >= 1 && r <= 3) session.round = r;
    session.updatedAt = this.now();
    this.save();
    return session;
  }

  finalizeTrial(stageId, verdict) {
    const def = this.stageDef(stageId);
    const st = this.stageState(stageId);
    if (!this.allUnitsDone(stageId)) {
      throw questError('UNITS_PENDING', '这一阶段还有任务没完成，先把任务补完再继续试炼。');
    }
    const session = this.trialSession(stageId);
    const passed = !!verdict.passed;
    const attempt = {
      passed,
      message: String(verdict.message || '').trim(),
      strengths: Array.isArray(verdict.strengths) ? verdict.strengths.map(String).slice(0, 8) : [],
      gaps: Array.isArray(verdict.gaps) ? verdict.gaps.map(String).slice(0, 8) : [],
      at: this.now(),
      answers: session.userAnswers
    };
    st.trial.attempts.push(attempt);
    st.trial.lastVerdict = attempt;
    st.trial.session = null;
    if (passed) {
      st.trial.status = 'passed';
      st.trial.passedAt = attempt.at;
      if (!this.state.ledger.some((e) => e.stageId === String(stageId))) {
        this.state.ledger.push({
          id: `ledger_${stageId}`,
          stageId: String(stageId),
          title: (def.trial && def.trial.ledgerTitle) || def.title,
          text: (def.trial && def.trial.ledger) || '',
          earnedAt: attempt.at
        });
      }
    } else {
      st.trial.status = null;
    }
    this.save();
    return attempt;
  }

  acceptChallenge(recordId) {
    const rec = this.challengeRecord(recordId);
    const def = this.challengeDef(rec.challengeId);
    if (!def) throw questError('NO_CHALLENGE', '这场挑战的题目丢了。');
    if (rec.status === 'accepted' || rec.status === 'grading' || rec.status === 'submitted' || rec.status === 'expired') {
      return { record: rec, already: true };
    }
    if (rec.status !== 'notified') throw questError('INVALID_STATE', '这场挑战现在还不能接受。');
    const now = this.now();
    rec.status = 'accepted';
    rec.acceptedAt = now;
    rec.expiresAt = now + def.minutes * 60 * 1000;
    rec.hintsUsed = [];
    this.save();
    return { record: rec, already: false };
  }

  revealHint(recordId, index) {
    const rec = this.challengeRecord(recordId);
    const def = this.challengeDef(rec.challengeId);
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i > 2) throw questError('BAD_HINT', '提示序号不对。');
    if (rec.status !== 'accepted') throw questError('INVALID_STATE', '只有在答题时才能看提示。');
    if (!rec.hintsUsed.includes(i)) {
      rec.hintsUsed.push(i);
      rec.hintsUsed.sort();
      this.save();
    }
    return { record: rec, hint: def.hints[i] };
  }

  /** Move an accepted challenge into grading. Returns { expired: true } if its time ran out. */
  startGrading(recordId, answer) {
    const rec = this.challengeRecord(recordId);
    const now = this.now();
    if (rec.status === 'accepted' && rec.expiresAt && now >= rec.expiresAt) {
      rec.status = 'expired';
      rec.finishedAt = rec.expiresAt;
      this.save();
      return { expired: true, record: rec };
    }
    if (rec.status !== 'accepted') throw questError('INVALID_STATE', '这场挑战现在不能交卷。');
    const clean = String(answer == null ? '' : answer).trim();
    if (!clean) throw questError('EMPTY_ANSWER', '先写点答案再交卷。');
    if (clean.length > 6000) throw questError('TOO_LONG', '答案太长了，压缩到 6000 字以内再交卷。');
    rec.status = 'grading';
    rec.answer = clean;
    rec.submittedAt = now;
    this.save();
    return { expired: false, record: rec };
  }

  revertGrading(recordId) {
    const rec = this.state.challenges.find((c) => c.id === recordId);
    if (!rec || rec.status !== 'grading') return;
    const now = this.now();
    if (rec.expiresAt && now >= rec.expiresAt) {
      rec.status = 'expired';
      rec.finishedAt = rec.expiresAt;
    } else {
      rec.status = 'accepted';
      rec.submittedAt = null;
    }
    this.save();
  }

  finalizeChallenge(recordId, grade) {
    const rec = this.challengeRecord(recordId);
    if (rec.status !== 'grading') throw questError('INVALID_STATE', '这场挑战不在评分中。');
    const verdict = ['pass', 'partial', 'fail'].includes(grade.verdict) ? grade.verdict : 'fail';
    rec.status = 'submitted';
    rec.finishedAt = this.now();
    rec.result = {
      verdict,
      score: Number.isFinite(Number(grade.score)) ? Math.max(0, Math.min(100, Math.round(Number(grade.score)))) : null,
      feedback: String(grade.feedback || '').trim(),
      hit: Array.isArray(grade.hit) ? grade.hit.map(String).slice(0, 10) : [],
      missed: Array.isArray(grade.missed) ? grade.missed.map(String).slice(0, 10) : []
    };
    rec.stars = verdict === 'pass' ? Math.max(1, 3 - rec.hintsUsed.length) : 0;
    this.save();
    return rec;
  }

  expireAccepted(now) {
    let changed = false;
    for (const rec of this.state.challenges) {
      if (rec.status === 'accepted' && rec.expiresAt && now >= rec.expiresAt) {
        rec.status = 'expired';
        rec.finishedAt = rec.expiresAt;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Housekeeping only: accepted challenges past their deadline are expired.
   * Challenges never arrive on their own; the user starts them manually.
   */
  checkDue(options = {}) {
    const now = this.now();
    const changed = this.expireAccepted(now);
    if (changed) this.save();
    return { changed, toNotify: [] };
  }
}

module.exports = {
  QuestStore,
  DEFAULT_SETTINGS,
  freshState,
  publicState,
  dateKey,
  questError,
  DAY_MS
};
