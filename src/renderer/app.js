/* 北辰 · renderer */
(function () {
  'use strict';

  const TQ = window.TQ_CONTENT;
  const api = window.tq;
  const mainEl = document.getElementById('main');
  const nextCardEl = document.getElementById('next-card');
  const toastRoot = document.getElementById('toast-root');
  const modalRoot = document.getElementById('modal-root');

  if (!TQ || !api) {
    mainEl.innerHTML = '<div class="loading"><div class="loading-fish">!</div><p>页面加载失败：找不到应用接口。</p></div>';
    return;
  }

  const MAX_TRIAL_ANSWERS = 6;
  const ROUND_NAMES = ['复述', '追问', '迁移'];

  const app = {
    data: null,
    ai: null,
    appInfo: null,
    update: null,
    updateDismissedVersion: null,
    booted: false,
    view: 'learn',
    stageId: null,
    trialDrafts: {},
    challengeDrafts: {},
    settingsDraft: { model: null, baseUrl: null, key: '' },
    busy: {},
    trialPending: false,
    gradePending: false,
    lastResultId: null,
    expiring: {},
    focusComposer: false,
    focusVerify: false,
    verify: null,
    onboardingStep: null,
    onboardingDir: 'next'
  };

  const ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>'
  };

  /* ---------------- helpers ---------------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function fmtFullDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function fmtRemaining(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  }

  function starText(n) {
    const count = Math.max(0, Math.min(3, Number(n) || 0));
    return '★'.repeat(count) + '☆'.repeat(3 - count);
  }

  function stageDef(id) {
    return TQ.stages.find((s) => s.id === String(id)) || null;
  }

  function challengeDef(id) {
    return TQ.challenges.find((c) => c.id === String(id)) || null;
  }

  function isUnlocked(stageId) {
    const idx = TQ.stages.findIndex((s) => s.id === String(stageId));
    if (idx <= 0) return true;
    const prev = TQ.stages[idx - 1];
    const prevState = app.data && app.data.stages[prev.id];
    return !!(prevState && prevState.trial && prevState.trial.status === 'passed');
  }

  function resolveStageId() {
    if (app.stageId && TQ.stages.some((s) => s.id === app.stageId)) return app.stageId;
    const next = TQ.stages.find((s) => (s.units || []).length > 0
      && isUnlocked(s.id)
      && app.data.stages[s.id].trial.status !== 'passed');
    app.stageId = next ? next.id : TQ.stages[0].id;
    return app.stageId;
  }

  function activeChallenge() {
    if (!app.data) return null;
    return app.data.challenges.find((c) => ['accepted', 'grading'].includes(c.status)) || null;
  }

  // Thresholds that are unlocked but whose challenge has not been started yet.
  // These are offered on the challenge page; starting one always takes a click.
  function unlockedChallenges() {
    if (!app.data) return [];
    const out = [];
    for (const def of TQ.stages) {
      if (!isUnlocked(def.id)) continue;
      const thresholds = (def.challengeThresholds || []).slice().sort((a, b) => a - b);
      if (!thresholds.length) continue;
      const fired = ((app.data.thresholdFired && app.data.thresholdFired[def.id]) || []).map(Number);
      for (const threshold of thresholds) {
        if (!fired.includes(Number(threshold))) continue;
        const started = app.data.challenges.some((c) => String(c.stageId) === String(def.id) && Number(c.threshold) === Number(threshold));
        if (!started) out.push({ stageId: def.id, threshold: Number(threshold), stage: def });
      }
    }
    return out;
  }

  function statusMeta(rec) {
    if (rec.status === 'submitted') {
      const v = (rec.result && rec.result.verdict) || 'fail';
      if (v === 'pass') return { cls: 'pass', label: '通过' };
      if (v === 'partial') return { cls: 'partial', label: '部分通过' };
      return { cls: 'fail', label: '未通过' };
    }
    if (rec.status === 'scheduled') return { cls: 'scheduled', label: '已排期' };
    if (rec.status === 'notified') return { cls: 'notified', label: '等待接受' };
    if (rec.status === 'accepted') return { cls: 'accepted', label: '答题中' };
    if (rec.status === 'grading') return { cls: 'grading', label: '评分中' };
    if (rec.status === 'expired') return { cls: 'expired', label: '超时' };
    return { cls: '', label: rec.status };
  }

  function verdictMeta(v) {
    if (v === 'pass') return { cls: 'pass', icon: '✓', label: '通过' };
    if (v === 'partial') return { cls: 'partial', icon: '◐', label: '部分通过' };
    return { cls: 'fail', icon: '×', label: '未通过' };
  }

  function errorMessage(res, fallback) {
    return (res && res.error && res.error.message) || fallback || '操作没有成功，请再试一次。';
  }

  const ONBOARDING_KEY = 'polaris.onboarding.v1';
  const ONBOARDING_STEPS = [
    {
      tag: '01 / 04 · 路线',
      title: '把想做的事，拆成一条走得完的线',
      text: '北辰把目标拆成阶段 → 任务 → 试炼。你不需要靠一口气的冲劲，只要知道「下一步是哪一件」。'
    },
    {
      tag: '02 / 04 · 验证',
      title: '做完一个任务，先过一个小验证',
      text: '点任务左边的方框，用一两句话回答问题。答到点子上，任务才算完成——不是点一下就算数，也不是自己骗自己。'
    },
    {
      tag: '03 / 04 · 看得见',
      title: '每一步都算数，也能撤回重来',
      text: '完成任务，进度条就往前走一格，挑战门槛跟着点亮。点错了也没关系，随时点「撤回」就能退回，再重新验证。'
    },
    {
      tag: '04 / 04 · 自己开始',
      title: '挑战会解锁，但什么时候开始你说了算',
      text: '完成任务到达门槛后，限时挑战只会在挑战页等你。不会突然弹出来，也不自动开始计时。准备好了，自己点「开始挑战」。'
    }
  ];

  // 能力边界星图：每完成一个任务点亮一颗星。
  // 坐标基于 viewBox 1000 × 600；每个阶段是一簇星群，name 是星名，成就名用任务标题。
  const STAGE_STARS = {
    '0': ['启航', '基石', '初电'],
    '1': ['见骨', '回环', '执手', '回声', '成形', '长河', '北辰'],
    '2': ['中枢', '明镜', '利器', '关隘', '图卷', '层峦'],
    '3': ['疆域', '壁垒', '锚点', '凝练', '藏经', '清辉'],
    '4': ['罗盘', '分身', '契约', '匠作', '并流', '回旋'],
    '5': ['回响', '不二', '备舟', '隐盾', '问津', '淬火'],
    '6': ['规尺', '门庭', '观象', '三阶', '度量', '实证']
  };
  const STAR_CENTERS = {
    '0': { x: 118, y: 196, w: 94 },
    '1': { x: 370, y: 200, w: 152 },
    '2': { x: 625, y: 194, w: 132 },
    '3': { x: 882, y: 200, w: 132 },
    '4': { x: 176, y: 492, w: 132 },
    '5': { x: 500, y: 496, w: 132 },
    '6': { x: 824, y: 492, w: 132 }
  };
  const STAR_MAP = {};
  const STAR_EDGES = [];
  const STAR_LABELS = [];
  (function buildStarMap() {
    TQ.stages.forEach((def, si) => {
      const units = def.units || [];
      const c = STAR_CENTERS[def.id];
      if (!units.length || !c) return;
      const names = STAGE_STARS[def.id] || [];
      const rows = [[], []];
      units.forEach((u, i) => rows[i % 2].push({ id: u.id, i }));
      rows.forEach((row, r) => {
        const n = row.length;
        row.forEach((entry, k) => {
          const t = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
          const jx = (((entry.i * 7 + si * 3) % 5) - 2) * 1.4;
          const jy = (((entry.i * 5 + si * 2) % 5) - 2) * 1.2;
          STAR_MAP[entry.id] = {
            x: Math.round(c.x + t * (c.w / 2) + jx),
            y: Math.round(c.y + (r === 0 ? -44 : 44) + jy),
            name: names[entry.i] || '星'
          };
        });
      });
      for (let i = 0; i < units.length - 1; i++) STAR_EDGES.push([units[i].id, units[i + 1].id]);
      if (units.length >= 3) STAR_EDGES.push([units[0].id, units[2].id]);
      if (units.length >= 5) STAR_EDGES.push([units[1].id, units[4].id]);
      STAR_LABELS.push({ code: def.code, title: def.title, x: c.x, y: c.y - 86 });
    });
  })();

  /* ---------------- toast ---------------- */

  function toast(message, kind, options) {
    const opts = options || {};
    const el = document.createElement('div');
    el.className = `toast ${kind || 'info'}`;
    const text = document.createElement('span');
    text.textContent = message;
    el.appendChild(text);
    let removed = false;
    let timer = null;
    const remove = () => {
      if (removed) return;
      removed = true;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 230);
    };
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = opts.actionLabel;
      btn.addEventListener('click', () => { clearTimeout(timer); remove(); opts.onAction(); });
      el.appendChild(btn);
    }
    toastRoot.appendChild(el);
    timer = setTimeout(remove, opts.duration || (kind === 'error' ? 5600 : 3800));
    while (toastRoot.children.length > 4) toastRoot.firstElementChild.remove();
  }

  function showError(res, fallback) {
    toast(errorMessage(res, fallback), 'error');
  }

  /* ---------------- modal: verify + onboarding ---------------- */

  function unitDefFor(stageId, unitId) {
    const def = stageDef(stageId);
    return def ? (def.units || []).find((u) => u.id === unitId) || null : null;
  }

  function renderVerifyModal() {
    const v = app.verify;
    if (!v) return '';
    const def = stageDef(v.stageId);
    const unit = unitDefFor(v.stageId, v.unitId);
    if (!unit || !unit.check) return '';
    const check = unit.check;
    const res = v.result;
    const answer = String(v.answer || '');
    let resultHtml = '';
    if (res) {
      const missed = (res.missed || []).filter(Boolean);
      const hit = (res.hit || []).filter(Boolean);
      resultHtml = `
        <div class="verify-result ${res.passed ? 'is-pass' : 'is-fail'}" role="status">
          <div class="verify-result-head">
            <span>${res.passed ? '✓ 验证通过' : '× 还差一点'}</span>
            ${res.score != null ? `<span class="verify-score">${esc(res.score)} 分</span>` : ''}
          </div>
          <p>${esc(res.feedback || (res.passed ? '用自己的话讲清楚了。' : '再补充一下，让回答更准确。'))}</p>
          ${missed.length ? `<p class="verify-missed">可以再提到：${esc(missed.join('、'))}</p>` : ''}
          ${hit.length ? `<p class="verify-hit">你讲到了：${esc(hit.join('、'))}</p>` : ''}
          ${!res.passed && check.rubric ? `<p class="verify-missed">思路提示：${esc(check.rubric)}</p>` : ''}
        </div>`;
    }
    return `
      <div class="modal-backdrop verify-backdrop">
        <div class="modal verify-modal" role="dialog" aria-modal="true" aria-labelledby="verify-title">
          <div class="verify-head">
            <div>
              <div class="modal-kicker">QUICK CHECK · 做完前先证一下</div>
              <h2 class="modal-title" id="verify-title">${esc(unit.id)} ${esc(unit.title)}</h2>
              <p class="verify-stage">阶段 ${esc(def.id)} · ${esc(def.title)}</p>
            </div>
            <button class="modal-x" type="button" data-action="verify-cancel" aria-label="关闭" ${v.pending ? 'disabled' : ''}>×</button>
          </div>
          <p class="verify-task"><b>做完能</b>${esc(unit.can || '')}</p>
          <div class="verify-q">
            <span class="verify-q-label">用自己的话回答</span>
            <p>${esc(check.question || '')}</p>
          </div>
          ${res ? resultHtml : `<p class="verify-rubric">参考思路：${esc(check.rubric || '讲清是什么、为什么、怎么验证')}</p>`}
          <label class="verify-label" for="verify-answer">你的回答 <span id="verify-count">${answer.length} / 600</span></label>
          <textarea id="verify-answer" class="textarea verify-textarea" data-verify-input maxlength="600"
            placeholder="别照抄，用你自己的话讲；讲清「是什么、为什么、怎么验证」。"
            ${v.pending ? 'disabled' : ''}>${esc(answer)}</textarea>
          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" data-action="verify-cancel" ${v.pending ? 'disabled' : ''}>先不做</button>
            <button class="btn btn-primary" type="button" data-action="verify-submit" ${v.pending ? 'disabled' : ''}>${v.pending ? '正在验证…' : (res && !res.passed ? '再验证一次' : '提交验证')}</button>
          </div>
          <p class="modal-foot">AI 验证只负责帮你确认「真的讲得清」。通过后任务记为完成；之后也可以随时撤回，重新验证。</p>
        </div>
      </div>`;
  }

  function renderOnboardingModal() {
    const i = app.onboardingStep;
    if (i === null || i === undefined) return '';
    const step = ONBOARDING_STEPS[i];
    if (!step) return '';
    const last = i === ONBOARDING_STEPS.length - 1;
    const dots = ONBOARDING_STEPS.map((_, k) => `<span class="onb-dot ${k === i ? 'is-on' : ''}"></span>`).join('');
    return `
      <div class="modal-backdrop onboarding-backdrop">
        <div class="modal onboarding-modal" role="dialog" aria-modal="true" aria-labelledby="onb-title">
          <div class="onb-fish ${app.onboardingDir === 'prev' ? 'is-back' : ''}" aria-hidden="true">
            <img src="../../assets/icon.png" alt="">
            <span class="onb-bubble b1"></span><span class="onb-bubble b2"></span><span class="onb-bubble b3"></span>
          </div>
          <div class="onb-kicker">${esc(step.tag)}</div>
          <h2 class="modal-title onb-title" id="onb-title">${esc(step.title)}</h2>
          <p class="onb-text">${esc(step.text)}</p>
          <div class="onb-dots">${dots}</div>
          <div class="modal-actions">
            ${i > 0 ? '<button class="btn btn-ghost" type="button" data-action="onboarding-prev">上一步</button>' : ''}
            <button class="btn btn-primary" type="button" data-action="${last ? 'onboarding-done' : 'onboarding-next'}">${last ? '开始使用' : '下一步'}</button>
          </div>
          ${last ? '' : '<button class="onb-skip-link" type="button" data-action="onboarding-skip">跳过引导</button>'}
        </div>
      </div>`;
  }

  function renderModal() {
    if (!modalRoot) return;
    if (app.onboardingStep !== null && app.onboardingStep !== undefined) {
      modalRoot.innerHTML = renderOnboardingModal();
    } else if (app.verify) {
      modalRoot.innerHTML = renderVerifyModal();
    } else {
      modalRoot.innerHTML = '';
    }
  }

  /* ---------------- sidebar ---------------- */

  function renderSidebar() {
    const view = app.view;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      const active = btn.dataset.view === view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (!app.data) return;
    const active = app.data.challenges.filter((c) => ['accepted', 'grading'].includes(c.status));
    const readyCount = unlockedChallenges().length;
    const badge = document.getElementById('nav-badge-challenge');
    if (active.length) {
      badge.hidden = false;
      badge.textContent = String(active.length);
    } else {
      badge.hidden = true;
      badge.textContent = '';
    }

    let kicker = 'NEXT CHALLENGE';
    let title = '挑战还没解锁';
    let text = '完成任务并通过小验证；每到一个触发点，就会解锁一场挑战。';
    let cls = '';
    if (active.length) {
      const rec = active[0];
      const def = challengeDef(rec.challengeId);
      const name = def ? `「${def.title}」` : '限时挑战';
      if (rec.status === 'accepted') {
        kicker = 'CHALLENGE LIVE';
        title = `挑战进行中${name ? '：' + name : ''}`;
        text = '计时正在进行，别让它等你。';
        cls = 'is-live';
      } else {
        kicker = 'GRADING';
        title = '考官正在评分…';
        text = '稍等片刻，结果马上出来。';
      }
    } else if (readyCount) {
      kicker = 'CHALLENGE UNLOCKED';
      title = readyCount === 1 ? '有 1 场挑战可以开始' : `有 ${readyCount} 场挑战可以开始`;
      text = '准备好再去挑战页点开始；计时不会自己走。';
      cls = 'is-ready';
    }
    nextCardEl.className = `next-card ${cls}`;
    nextCardEl.innerHTML = `
      <button class="next-inner" type="button" aria-label="前往限时挑战">
        <div class="next-kicker">${esc(kicker)}</div>
        <div class="next-title">${esc(title)}</div>
        <div class="next-text">${esc(text)}</div>
      </button>`;

    const dot = document.getElementById('ai-dot');
    const chipText = document.getElementById('ai-chip-text');
    if (app.ai.mock) {
      dot.className = 'status-dot mock';
      chipText.textContent = '演示模式 · 不调模型';
    } else if (app.ai.hasKey) {
      dot.className = 'status-dot ok';
      chipText.textContent = `AI 已配置 · ${app.ai.model}`;
    } else {
      dot.className = 'status-dot warn';
      chipText.textContent = 'AI 未配置 · 去设置';
    }
    const ver = app.appInfo && app.appInfo.version ? ` v${app.appInfo.version}` : '';
    document.getElementById('side-version').textContent = `北辰${ver} · 本地数据`;
  }

  /* ---------------- learn view ---------------- */

  function renderStageRail() {
    const rail = TQ.stages.map((s, i) => {
      const st = app.data.stages[s.id];
      const done = st && st.trial && st.trial.status === 'passed';
      const unlocked = isUnlocked(s.id);
      const activeStage = s.id === resolveStageId();
      const dot = done ? ICON.check : unlocked ? String(i) : ICON.lock;
      const cls = ['stage-node', activeStage ? 'is-active' : '', done ? 'is-done' : '', !unlocked ? 'is-locked' : ''].filter(Boolean).join(' ');
      return `
        <button class="${cls}" type="button" data-action="select-stage" data-stage="${esc(s.id)}"
          aria-label="${esc(s.code)} ${esc(s.title)}${done ? '（已通过）' : unlocked ? '' : '（未解锁）'}"
          ${activeStage ? 'aria-current="step"' : ''}>
          <span class="stage-dot">${dot}</span>
          <span class="stage-code">${esc(s.code)}</span>
          <span class="stage-name">${esc(s.title)}</span>
        </button>`;
    }).join('');
    return `<nav class="stage-rail" aria-label="阶段路线图">${rail}</nav>`;
  }

  function renderUnits(def, st, opts) {
    const units = def.units || [];
    const locked = opts.locked;
    const html = units.map((u) => {
      const ustate = st.units[u.id] || {};
      const done = !!ustate.doneAt;
      const evidence = ustate.evidence;
      const busy = !!app.busy[`unit:${def.id}:${u.id}`];
      // 已完成的任务永远允许撤回；未完成的任务在阶段锁定或忙碌时不可点。
      const disabled = busy || (locked && !done);
      let side = '待完成';
      if (locked) side = '未解锁';
      else if (done) side = fmtDate(ustate.doneAt);
      const hint = done ? '点击方框或「撤回」撤回这个任务，重新完成要再过一次小验证' : '点击完成任务，并做一个小验证';
      return `
        <article class="unit-card ${done ? 'is-done' : ''} ${locked ? 'is-locked' : ''}">
          <button class="unit-check" type="button" data-action="toggle-unit" data-stage="${esc(def.id)}"
            data-unit="${esc(u.id)}" aria-pressed="${done}" aria-label="${done ? '撤回' : '完成'}：${esc(u.title)}"
            ${disabled ? 'disabled' : ''} ${hint ? `title="${esc(hint)}"` : ''}>${ICON.check}</button>
          <div class="unit-main">
            <div class="unit-title-row">
              <span class="unit-code">${esc(u.id)}</span>
              <h3 class="unit-title">${esc(u.title)}</h3>
              ${done ? '<span class="unit-tag">已完成</span>' : ''}
            </div>
            <p class="unit-learn">${esc(u.learn || '')}</p>
            <p class="unit-can"><b>做完能</b>${esc(u.can || '')}</p>
            ${done && evidence ? `<div class="unit-evidence"><span class="unit-evidence-score">验证 ${evidence.score != null ? esc(evidence.score) + ' 分' : '通过'}</span><span>${esc(evidence.feedback || '用自己的话通过了小验证。')}</span></div>` : ''}
          </div>
          <div class="unit-side">
            <span class="unit-date">${esc(side)}</span>
            ${done && !busy ? `<button class="unit-undo" type="button" data-action="unit-undo" data-stage="${esc(def.id)}" data-unit="${esc(u.id)}">撤回</button>` : ''}
          </div>
        </article>`;
    }).join('');
    return `<div class="unit-list">${html}</div>`;
  }

  function renderDeltaList(items, gaps) {
    if (!items || !items.length) return '';
    return `<ul class="delta-list ${gaps ? 'is-gaps' : ''}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  }

  function renderTrialCard(def, st, opts) {
    const trial = def.trial;
    const last = st.trial.lastVerdict;
    const units = def.units || [];
    const doneCount = units.filter((u) => st.units[u.id] && st.units[u.id].doneAt).length;
    const allDone = units.length > 0 && doneCount === units.length;
    const session = st.trial.session;
    const currentRound = session ? Math.min(3, session.round || 1) : 1;
    const pills = ROUND_NAMES.map((name, i) => (
      `<span class="round-pill ${opts.inProgress && i === currentRound - 1 ? 'is-current' : ''}">${i + 1} ${name}</span>`
    )).join('');
    const header = `
      <div class="trial-head">
        <div>
          <h3 class="trial-title">${esc(trial.title || `${def.title} 试炼`)}</h3>
          <div class="trial-meta">
            <span>${esc(trial.durationHint || '')}</span>
            <div class="round-pills">${pills}</div>
          </div>
        </div>
        <span class="tag">AI 考官</span>
      </div>`;

    if (opts.passed) {
      const nextIdx = TQ.stages.findIndex((s) => s.id === def.id) + 1;
      const next = TQ.stages[nextIdx];
      return `
        <div class="trial-card">
          ${header}
          <div class="trial-result is-pass">
            <div class="verdict-title pass">${ICON.check} 试炼通过</div>
            <p class="verdict-text">${esc((last && last.message) || '考官确认你过关了。')}</p>
            ${renderDeltaList(last && last.strengths, false)}
            <p class="soft-note">能力边界已写入：<b>${esc(trial.ledgerTitle || '')}</b></p>
            <div class="btn-row">
              ${next ? `<button class="btn btn-mint" type="button" data-action="select-stage" data-stage="${esc(next.id)}">前往${esc(next.code)} · ${esc(next.title)} →</button>` : ''}
              <button class="btn btn-ghost" type="button" data-action="goto-view" data-view="ledger">看看能力边界</button>
            </div>
          </div>
        </div>`;
    }

    if (opts.inProgress && session) {
      const draft = app.trialDrafts[def.id] || '';
      const composerDisabled = app.trialPending || session.userAnswers >= MAX_TRIAL_ANSWERS;
      const messages = session.messages.map((m) => {
        const user = m.role === 'user';
        return `<div class="msg ${user ? 'is-user' : ''}"><span class="msg-avatar">${user ? '我' : 'AI'}</span><div class="msg-bubble">${esc(m.content)}</div></div>`;
      }).join('');
      const typing = app.trialPending
        ? '<div class="msg is-typing" aria-label="考官正在输入"><span class="msg-avatar">AI</span><div class="msg-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div></div>'
        : '';
      return `
        <div class="trial-card">
          ${header}
          <div class="chat">
            <div class="chat-log" id="chat-log" aria-live="polite">${messages}${typing}</div>
            <div class="chat-compose">
              <textarea class="textarea" id="trial-input" data-trial-input data-stage="${esc(def.id)}" maxlength="4000"
                placeholder="用你自己的话回答考官……" ${composerDisabled ? 'disabled' : ''}>${esc(draft)}</textarea>
              <div class="chat-compose-row">
                <span class="compose-hint">第 ${currentRound} / 3 轮 · 已答 ${session.userAnswers} / ${MAX_TRIAL_ANSWERS} 次 · Enter 发送，Shift+Enter 换行</span>
                <span class="compose-hint" id="trial-count">${draft.length} / 4000</span>
              </div>
              ${session.userAnswers >= MAX_TRIAL_ANSWERS && !app.trialPending ? '<p class="soft-note">回答次数已用完，等考官给出最终判定。</p>' : ''}
              <div class="btn-row is-tight">
                <button class="btn btn-mint" type="button" data-action="trial-send" data-stage="${esc(def.id)}" ${composerDisabled ? 'disabled' : ''}>${app.trialPending ? '考官正在看…' : '发给考官'}</button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="trial-cancel" data-stage="${esc(def.id)}" ${app.trialPending ? 'disabled' : ''}>放下这次试炼</button>
                <span class="compose-hint">试炼不限时，最多回答 ${MAX_TRIAL_ANSWERS} 次。</span>
              </div>
            </div>
          </div>
        </div>`;
    }

    const failedBlock = last && !last.passed ? `
      <div class="trial-result is-fail">
        <div class="verdict-title fail">上次试炼未通过</div>
        <p class="verdict-text">${esc(last.message || '考官没有让你过。按下面的缺口补一补，再约一次。')}</p>
        ${renderDeltaList(last.gaps, true)}
      </div>` : '';
    const busy = !!app.busy[`trial-start:${def.id}`];
    const missing = units.length - doneCount;
    return `
      <div class="trial-card">
        ${header}
        <div class="trial-rule"><b>过关标准</b>${esc(trial.passRule || '')}</div>
        ${failedBlock}
        <div class="btn-row">
          <button class="btn btn-primary" type="button" data-action="trial-start" data-stage="${esc(def.id)}" ${!allDone || busy ? 'disabled' : ''}>
            ${busy ? '正在准备考官…' : last && !last.passed ? '重新开始试炼' : '开始试炼'}
          </button>
          <span class="compose-hint">${allDone ? '最多回答 6 次 · 不限时' : `还差 ${missing} 个任务才能开始`}</span>
        </div>
      </div>`;
  }

  function renderNextStep(def, st, doneCount, passed, inProgress, unlocked) {
    const idx = TQ.stages.findIndex((s) => s.id === def.id);
    if (!unlocked) {
      const prev = TQ.stages[idx - 1];
      return `<div class="next-step-card"><div class="next-step-main"><div class="next-step-kicker">NEXT STEP · 下一步</div><p class="next-step-text">先通过「${esc(prev.code)} ${esc(prev.title)}」的试炼，这一阶段才会解锁。</p></div></div>`;
    }
    const active = activeChallenge();
    const units = def.units || [];
    let text = '';
    let btn = '';
    if (active) {
      const d = challengeDef(active.challengeId);
      text = active.status === 'grading'
        ? '限时挑战已经交卷，正在等考官评分。'
        : `限时挑战「${d ? d.title : ''}」正在计时，先去把它做完。`;
      btn = '<button class="btn btn-primary btn-sm" type="button" data-action="goto-view" data-view="challenge">去限时挑战</button>';
    } else if (passed) {
      const next = TQ.stages[idx + 1];
      if (next && (next.units || []).length) {
        text = `这一阶段已经通过。下一站：${next.code} ${next.title}。`;
        btn = `<button class="btn btn-ghost btn-sm" type="button" data-action="select-stage" data-stage="${esc(next.id)}">前往下一阶段</button>`;
      } else {
        text = '这一阶段已经通过，能力边界里多了一条证据。';
        btn = '<button class="btn btn-ghost btn-sm" type="button" data-action="goto-view" data-view="ledger">看看能力边界</button>';
      }
    } else if (inProgress) {
      text = '试炼还在进行：接着回答考官的问题，直到他给出结论。';
      btn = '<button class="btn btn-primary btn-sm" type="button" data-action="focus-trial">继续试炼</button>';
    } else if (units.length && doneCount === units.length) {
      text = '任务都完成了。下一步是阶段试炼：AI 考官会当面问你，确认你是真的懂了。';
      btn = `<button class="btn btn-primary btn-sm" type="button" data-action="trial-start" data-stage="${esc(def.id)}">开始试炼</button>`;
    } else {
      const nextUnit = units.find((u) => !(st.units[u.id] && st.units[u.id].doneAt));
      if (nextUnit) {
        text = `下一步：完成任务 ${nextUnit.id}「${nextUnit.title}」。点它左边的方框，用自己的话通过小验证，进度就会往前走一格。`;
        btn = `<button class="btn btn-ghost btn-sm" type="button" data-action="start-verify" data-stage="${esc(def.id)}" data-unit="${esc(nextUnit.id)}">去完成这个任务</button>`;
      } else {
        text = '这一阶段暂时没有更多任务了，可以先看看能力边界。';
        btn = '<button class="btn btn-ghost btn-sm" type="button" data-action="goto-view" data-view="ledger">看看能力边界</button>';
      }
    }
    return `<div class="next-step-card"><div class="next-step-main"><div class="next-step-kicker">NEXT STEP · 下一步</div><p class="next-step-text">${esc(text)}</p></div>${btn}</div>`;
  }

  function renderLearn() {
    const stageId = resolveStageId();
    const def = stageDef(stageId);
    const st = app.data.stages[stageId];
    const stages = TQ.stages;
    const idx = stages.indexOf(def);
    const unlocked = isUnlocked(stageId);
    const units = def.units || [];
    const doneCount = units.filter((u) => st.units[u.id] && st.units[u.id].doneAt).length;
    const passed = st.trial.status === 'passed';
    const inProgress = st.trial.status === 'in_progress' && !!st.trial.session;
    const allDone = units.length > 0 && doneCount === units.length;
    const thresholds = (def.challengeThresholds || []).slice().sort((a, b) => a - b);
    const fired = (app.data.thresholdFired && app.data.thresholdFired[stageId]) || [];
    const pct = units.length ? Math.round((doneCount / units.length) * 100) : 0;
    const ticks = thresholds.map((t) => (
      `<span class="progress-tick ${fired.includes(t) ? 'is-fired' : ''}" style="left:${Math.min(100, Math.round((t / Math.max(1, units.length)) * 100))}%"></span>`
    )).join('');
    const startedThresholds = thresholds.filter((t) => app.data.challenges.some((c) => String(c.stageId) === String(stageId) && Number(c.threshold) === Number(t)));
    const materials = (def.materials || []).map((m) => (
      m.url
        ? `<button class="material" type="button" data-action="open-url" data-url="${esc(m.url)}">${ICON.link}${esc(m.label)}</button>`
        : `<span class="material">${esc(m.label)}</span>`
    )).join('');
    let trialLabel = '未解锁';
    if (unlocked) {
      if (passed) trialLabel = '已通过';
      else if (inProgress) trialLabel = '进行中';
      else trialLabel = allDone ? '可开始' : '完成任务后开放';
    }
    const hero = `
      <header class="stage-hero">
        <div class="stage-hero-top">
          <div>
            <div class="stage-kicker">${esc(def.code)}${def.subtitle ? ' · ' + esc(def.subtitle) : ''}</div>
            <div class="stage-title-row">
              <h2 class="stage-title">${esc(def.title)}</h2>
              <span class="stage-sub">${passed ? '已通过' : unlocked ? '进行中' : '未解锁'}</span>
            </div>
            <p class="stage-goal">${esc(def.goal || '')}</p>
            ${materials ? `<div class="materials">${materials}</div>` : ''}
          </div>
          <div class="head-chips"><span class="meta-chip">STAGE ${pad2(idx)} / ${pad2(stages.length - 1)}</span></div>
        </div>
        ${units.length ? `
        <div class="stage-progress">
          <div>
            <div class="progress-head"><span>任务进度</span><span><strong>${doneCount} / ${units.length}</strong> 个任务</span></div>
            <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="${units.length}" aria-valuenow="${doneCount}" aria-label="任务完成进度">
              <div class="progress-fill" style="width:${pct}%"></div>${ticks}
            </div>
          </div>
          <div class="progress-side">试炼：${trialLabel}</div>
          ${thresholds.length ? `
          <div class="threshold-note">
            <span>◆</span>
            <span>挑战门槛：<b>${thresholds.map((t) => t + ' 个任务').join(' / ')}</b> —— 达到门槛只会「解锁」挑战，不会自动开始；想挑战时到「限时挑战」自己点开始（已解锁 ${fired.filter((t) => thresholds.includes(t)).length} / ${thresholds.length}，已开始 ${startedThresholds.length} / ${thresholds.length}）。</span>
          </div>` : ''}
        </div>` : ''}
      </header>`;

    const pageHead = `
      <div class="page-head">
        <div>
          <div class="eyebrow">TASK MAP · 北辰</div>
          <h1 class="page-title">任务路线</h1>
          <p class="page-sub">把想做的事拆成一条清楚的路：一次只走一步，每一步都做一个小验证。不看你花了多久，只看你实实在在完成了什么。</p>
        </div>
        <div class="head-chips">
          <span class="meta-chip">试炼 <b>${stages.filter((s) => app.data.stages[s.id].trial.status === 'passed').length} / ${stages.length}</b></span>
          <span class="meta-chip">已答对 <b>${app.data.challenges.reduce((sum, c) => sum + (c.stars || 0), 0)}</b> ★</span>
        </div>
      </div>`;
    const guide = renderNextStep(def, st, doneCount, passed, inProgress, unlocked);

    const body = [];
    if (!unlocked) {
      const prev = stages[idx - 1];
      body.push(`<div class="callout warn" role="note">这一阶段还没解锁：先通过「${esc(prev.code)} ${esc(prev.title)}」的试炼，它才会点亮。</div>`);
    }
    if (units.length) {
      body.push(`
        <div class="section-head">
          <h2 class="section-title"><span class="idx">01</span>任务清单</h2>
          <span class="section-hint">点方框完成任务并做小验证 · 可撤回 · 挑战由你手动开始</span>
        </div>
        ${renderUnits(def, st, { locked: !unlocked, inProgress, passed })}`);
      body.push(`
        <div class="section-head">
          <h2 class="section-title"><span class="idx">02</span>阶段试炼</h2>
          <span class="section-hint">AI 考官 · 复述 → 追问 → 迁移</span>
        </div>
        ${unlocked ? renderTrialCard(def, st, { passed, inProgress }) : `<div class="empty-panel">通过上一阶段试炼后，这一关的试炼才会开放。</div>`}`);
    } else {
      const topics = (def.topics || []).map((t) => `<span class="topic-chip">${esc(t)}</span>`).join('');
      body.push(`
        <div class="empty-panel roadmap-note">
          <b>${esc(def.code)}「${esc(def.title)}」的内容还在编写中。</b><br>
          先把阶段 0 与阶段 1 走通；这一阶段之后会有自己的任务、试炼和挑战题。
          ${topics ? `<div class="roadmap-topics">${topics}</div>` : ''}
        </div>`);
    }

    return `<div class="view">${pageHead}${renderStageRail()}${hero}${guide}${body.join('')}</div>`;
  }

  /* ---------------- challenge view ---------------- */

  function renderResultContent(rec) {
    const def = challengeDef(rec.challengeId);
    if (!def) return '<p class="soft-note">这场挑战的题目丢失了。</p>';
    if (rec.status === 'expired') {
      return `
        <div class="result-hero"><span class="result-verdict expired">⌛ 超时</span></div>
        <div class="result-meta">
          <span>${esc(def.title)}</span>
          <span>开始后 ${def.minutes} 分钟内未交卷</span>
          <span>${fmtDate(rec.finishedAt)}</span>
        </div>
        <p class="result-feedback">这场挑战超时作废，没有计分。下次开始前准备好，开始后先看一眼计时器：先写要点，再补细节。</p>`;
    }
    const r = rec.result || {};
    const vm = verdictMeta(r.verdict);
    return `
      <div class="result-hero">
        <span class="result-verdict ${vm.cls}">${vm.icon} ${vm.label}</span>
        ${r.score != null ? `<span class="result-score">${esc(r.score)}<small>/100</small></span>` : ''}
        <span class="stars" aria-label="${Number(rec.stars) || 0} 颗星">${starText(rec.stars)}</span>
      </div>
      <div class="result-meta">
        <span>${esc(def.title)}</span>
        <span>提示 ${rec.hintsUsed.length} / 3</span>
        <span>${fmtDate(rec.finishedAt)}</span>
      </div>
      ${r.feedback ? `<p class="result-feedback">${esc(r.feedback)}</p>` : ''}
      <div class="result-grid">
        ${r.hit && r.hit.length ? `<div class="result-col"><h4 class="hit">答到的点</h4><ul>${r.hit.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        ${r.missed && r.missed.length ? `<div class="result-col"><h4 class="missed">漏掉的点</h4><ul>${r.missed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      </div>
      ${rec.answer ? `<details class="result-answer"><summary>查看我的回答</summary><div class="result-answer-body">${esc(rec.answer)}</div></details>` : ''}`;
  }

  function renderActiveChallenge(rec) {
    const def = challengeDef(rec.challengeId);
    if (!def) return '<div class="challenge-live"><div class="empty-panel">题目丢失了。</div></div>';
    const stage = stageDef(rec.stageId) || { id: rec.stageId, title: '' };
    const stageLabel = `阶段 ${esc(stage.id)} ${esc(stage.title)}`;
    const tags = `<span class="tag">${stageLabel}</span><span class="tag">难度 Lv.${esc(def.level)}</span><span class="tag">限时 ${esc(def.minutes)} 分钟</span><span class="tag">来自 ${esc(def.hooks || '')}</span>`;

    if (rec.status === 'grading') {
      return `
        <article class="challenge-live" aria-label="评分中">
          <div class="challenge-kicker">GRADING</div>
          <h2 class="challenge-title">${esc(def.title)}</h2>
          <div class="challenge-tags">${tags}</div>
          <p class="challenge-scenario">已交卷，考官正在评分……</p>
          <div class="btn-row"><button class="btn btn-primary" type="button" disabled>评分中，请稍候</button></div>
        </article>`;
    }

    const draft = app.challengeDrafts[rec.id] || '';
    const totalMs = def.minutes * 60000;
    const remaining = Math.max(0, (rec.expiresAt || 0) - Date.now());
    const pct = Math.max(0, Math.min(100, (remaining / totalMs) * 100));
    const disabled = app.gradePending;
    const hintButtons = [0, 1, 2].map((i) => (
      rec.hintsUsed.includes(i)
        ? `<button class="hint-chip is-used" type="button" disabled>已看提示 ${i + 1}</button>`
        : `<button class="hint-chip" type="button" data-action="challenge-hint" data-record="${esc(rec.id)}" data-index="${i}" ${disabled ? 'disabled' : ''}>看提示 ${i + 1}<span class="hint-cost">-1★</span></button>`
    )).join('');
    const hints = rec.hintsUsed.slice().sort((a, b) => a - b).map((i) => (
      `<div class="hint-text"><b>提示 ${i + 1}</b>${esc(def.hints[i])}</div>`
    )).join('');
    const questions = (def.questions || []).map((q, i) => (
      `<li class="question-item"><span class="question-num">${i + 1}</span><span>${esc(q)}</span></li>`
    )).join('');
    return `
      <article class="challenge-live" aria-label="正在进行的挑战">
        <div class="challenge-top">
          <div>
            <div class="challenge-kicker">TIMED CHALLENGE · 计时中</div>
            <h2 class="challenge-title">${esc(def.title)}</h2>
            <div class="challenge-tags">${tags}</div>
          </div>
          <div class="timer-box">
            <div class="timer-label">TIME LEFT</div>
            <div class="timer-value" data-countdown="${esc(rec.id)}">${fmtRemaining(remaining)}</div>
          </div>
        </div>
        <div class="timer-bar"><div class="timer-bar-fill" data-timer-bar="${esc(rec.id)}" style="width:${pct}%"></div></div>
        <p class="challenge-scenario">${esc(def.scenario)}</p>
        <ol class="question-list">${questions}</ol>
        <div class="hint-box">
          <div class="hint-row">${hintButtons}<span class="compose-hint">已用 ${rec.hintsUsed.length} / 3 · 通关最多 3★</span></div>
          ${hints}
        </div>
        <div class="answer-area">
          <textarea class="textarea" id="challenge-answer" data-challenge-input="${esc(rec.id)}" maxlength="6000"
            placeholder="写答案……分点作答，说清你的判断、理由和边界。" ${disabled ? 'disabled' : ''}>${esc(draft)}</textarea>
          <div class="answer-meta">
            <span>交卷后由考官评分；交卷后不能修改</span>
            <span id="answer-count">${draft.length} / 6000</span>
          </div>
          <div class="btn-row is-tight">
            <button class="btn btn-primary" type="button" data-action="challenge-submit" data-record="${esc(rec.id)}" ${disabled ? 'disabled' : ''}>${disabled ? '考官评分中…' : '交卷 · 让考官评分'}</button>
            <span class="compose-hint">时间到会自动作废</span>
          </div>
        </div>
      </article>`;
  }

  function renderChallenge() {
    const state = app.data;
    const active = activeChallenge();
    const ready = unlockedChallenges();
    const finished = state.challenges
      .filter((c) => c.status === 'submitted' || c.status === 'expired')
      .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
    let latest = app.lastResultId ? finished.find((c) => c.id === app.lastResultId) : null;
    if (!latest) latest = finished[0] || null;
    const passedCount = state.challenges.filter((c) => c.status === 'submitted' && c.result && c.result.verdict === 'pass').length;
    const totalStars = state.challenges.reduce((sum, c) => sum + (c.stars || 0), 0);
    const head = `
      <div class="page-head">
        <div>
          <div class="eyebrow">TIMED CHALLENGES · 准备好再开始</div>
          <h1 class="page-title">限时挑战</h1>
          <p class="page-sub">任务进度达到挑战门槛后，会在这里解锁一场随机小考。它不会偷袭你——只有你点下「开始挑战」才开始计时，交卷后由 AI 考官评分。</p>
        </div>
        <div class="head-chips">
          <span class="meta-chip">通过 <b>${passedCount}</b> 场</span>
          <span class="meta-chip">★ <b>${totalStars}</b> 颗</span>
        </div>
      </div>`;
    const blocks = [];
    let sec = 0;
    const nextSec = () => String(++sec).padStart(2, '0');

    if (active) blocks.push(renderActiveChallenge(active));

    if (!active && ready.length) {
      const rows = ready.map((r) => {
        const s = stageDef(r.stageId);
        const usedIds = new Set(state.challenges.map((rec) => rec.challengeId));
        const pool = ((s && s.challengePool) || []).map(challengeDef).filter(Boolean);
        const thresholds = ((s && s.challengeThresholds) || []).map(Number);
        const preferred = pool[thresholds.indexOf(Number(r.threshold))];
        const def = preferred && !usedIds.has(preferred.id) ? preferred : (pool.find((c) => !usedIds.has(c.id)) || null);
        const busy = !!app.busy[`start:${r.stageId}:${r.threshold}`];
        return `
          <article class="unlock-card" data-unlock-stage="${esc(r.stageId)}" data-unlock-threshold="${esc(r.threshold)}">
            <div class="unlock-main">
              <div class="challenge-kicker">CHALLENGE UNLOCKED · 已解锁</div>
              <h3 class="unlock-title">${def ? esc(def.title) : '下一场挑战'}</h3>
              <div class="challenge-tags">
                <span class="tag">阶段 ${esc(r.stageId)} ${s ? esc(s.title) : ''}</span>
                ${def ? `<span class="tag">难度 Lv.${esc(def.level)}</span><span class="tag">限时 ${esc(def.minutes)} 分钟</span>` : ''}
              </div>
              <p class="unlock-desc">解锁条件：完成 ${esc(r.threshold)} 个任务。准备好再点开始——计时不会自己走；用提示会少一颗星，超时作废。</p>
            </div>
            <button class="btn btn-primary" type="button" data-action="challenge-start" data-stage="${esc(r.stageId)}" data-threshold="${esc(r.threshold)}" ${busy ? 'disabled' : ''}>${busy ? '正在准备题目…' : '开始挑战'}</button>
          </article>`;
      }).join('');
      blocks.push(`
        <div class="section-head">
          <h2 class="section-title"><span class="idx">${nextSec()}</span>可开始的挑战</h2>
          <span class="section-hint">不计时 · 你准备好再点开始</span>
        </div>
        <div class="unlock-list">${rows}</div>`);
    }

    if (!active && !ready.length && !latest && !state.challenges.length) {
      blocks.push(`
        <div class="empty-panel">
          <b>还没有解锁限时挑战。</b><br>
          回到任务路线，完成对应数量的任务后，这里会解锁一场随机小考。准备好再点开始。<br>
          <div class="btn-row"><button class="btn btn-ghost" type="button" data-action="goto-view" data-view="learn">去任务路线</button></div>
        </div>`);
    }

    if (latest) {
      const badge = statusMeta(latest);
      blocks.push(`
        <div class="section-head">
          <h2 class="section-title"><span class="idx">${nextSec()}</span>最近一次结果</h2>
          <span class="section-hint">${esc(badge.label)} · ${fmtDate(latest.finishedAt)}</span>
        </div>
        <article class="challenge-live is-quiet">${renderResultContent(latest)}</article>`);
    }

    const past = state.challenges
      .filter((c) => !active || c.id !== active.id)
      .slice()
      .sort((a, b) => (b.startedAt || b.acceptedAt || b.scheduledAt || 0) - (a.startedAt || a.acceptedAt || a.scheduledAt || 0));
    if (past.length) {
      const items = past.map((rec) => {
        const d = challengeDef(rec.challengeId);
        const sm = statusMeta(rec);
        const title = d ? esc(d.title) : '挑战';
        const stars = rec.status === 'submitted' && rec.stars ? ` · ${'★'.repeat(rec.stars)}` : '';
        const body = renderResultContent(rec);
        return `
          <details class="history-item">
            <summary>
              <span class="history-summary-main">
                <span class="history-date">${fmtDate(rec.startedAt || rec.acceptedAt || rec.scheduledAt)}</span>
                <span>${title}</span>
              </span>
              <span class="status-badge ${sm.cls}">${esc(sm.label)}${stars}</span>
            </summary>
            <div class="history-body">${body}</div>
          </details>`;
      }).join('');
      blocks.push(`
        <div class="section-head">
          <h2 class="section-title"><span class="idx">${nextSec()}</span>挑战记录</h2>
          <span class="section-hint">共 ${state.challenges.length} 场</span>
        </div>
        <div class="history-list">${items}</div>`);
    }

    return `<div class="view">${head}${blocks.join('')}</div>`;
  }

  /* ---------------- ledger view ---------------- */

  function starUnits(state) {
    const out = [];
    for (const def of TQ.stages) {
      for (const u of def.units || []) {
        const st = state.stages[def.id];
        const ustate = st && st.units ? st.units[u.id] : null;
        const meta = STAR_MAP[u.id] || { x: 500, y: 300, name: '星' };
        out.push({
          id: u.id,
          title: u.title,
          stageCode: def.code,
          doneAt: ustate && ustate.doneAt ? ustate.doneAt : null,
          x: meta.x,
          y: meta.y,
          starName: meta.name || '星'
        });
      }
    }
    return out;
  }

  function renderStarMap(state) {
    const stars = starUnits(state);
    const byId = {};
    stars.forEach((s) => { byId[s.id] = s; });
    const litCount = stars.filter((s) => s.doneAt).length;
    const lines = STAR_EDGES.map(([a, b]) => {
      const A = byId[a];
      const B = byId[b];
      if (!A || !B) return '';
      const lit = !!(A.doneAt && B.doneAt);
      return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" class="${lit ? 'is-lit' : ''}" />`;
    }).join('');
    const labels = STAR_LABELS.map((l) =>
      `<span class="star-stage-label" style="left:${(l.x / 10).toFixed(4)}%;top:${(l.y / 6).toFixed(4)}%">${esc(l.code)} · ${esc(l.title)}</span>`
    ).join('');
    const nodes = stars.map((s) => {
      const lit = !!s.doneAt;
      const edge = s.x < 135 ? ' tip-start' : (s.x > 865 ? ' tip-end' : '');
      const aria = lit
        ? `${s.starName}星，${s.title}，${fmtFullDate(s.doneAt)} 点亮`
        : `${s.title}，未点亮，完成并通过验证后点亮`;
      const tip = lit
        ? `<span class="star-tip" role="tooltip"><span class="star-tip-kicker">成就 · ${esc(s.starName)}星</span><b class="star-tip-title">${esc(s.title)}</b><time>${esc(fmtFullDate(s.doneAt))} 点亮</time></span>`
        : `<span class="star-tip" role="tooltip"><span class="star-tip-kicker">尚未点亮</span><b class="star-tip-title">${esc(s.title)}</b><time>完成并通过验证后点亮</time></span>`;
      return `
        <button class="star-node${lit ? ' is-lit' : ''}${edge}" type="button" data-star="${esc(s.id)}" style="left:${(s.x / 10).toFixed(2)}%;top:${(s.y / 6).toFixed(2)}%" aria-label="${esc(aria)}">
          <span class="star-halo" aria-hidden="true"></span>
          <span class="star-core" aria-hidden="true"></span>
          ${lit ? `<span class="star-name" aria-hidden="true">${esc(s.starName)}</span>` : ''}
          ${tip}
        </button>`;
    }).join('');
    return `
      <section class="star-chart" aria-label="能力星图">
        <div class="star-chart-head">
          <div>
            <div class="star-eyebrow">CAPABILITY CONSTELLATION</div>
            <h2 class="star-chart-title">点亮你的能力星图</h2>
            <p class="star-chart-sub">每完成并通过一个任务验证，就有一颗星亮起来。鼠标放到星星上，会放大并显示成就名与点亮时间。</p>
          </div>
          <div class="star-count" aria-label="${litCount} / ${stars.length} 颗星已点亮"><b>${litCount}</b><span>/ ${stars.length} 颗已点亮</span></div>
        </div>
        <div class="star-map" role="group" aria-label="任务成就星图">
          <svg class="star-lines" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
          ${labels}
          ${nodes}
        </div>
      </section>`;
  }

  function renderLedger() {
    const state = app.data;
    const entries = state.ledger.slice().sort((a, b) => (b.earnedAt || 0) - (a.earnedAt || 0));
    const stages = TQ.stages;
    const passedStages = stages.filter((s) => state.stages[s.id].trial.status === 'passed').length;
    const stars = starUnits(state);
    const litStars = stars.filter((s) => s.doneAt).length;
    const totalStars = state.challenges.reduce((sum, c) => sum + (c.stars || 0), 0);
    const nextStage = stages.find((s) => s.trial && state.stages[s.id].trial.status !== 'passed');
    const cards = [];

    entries.forEach((e) => {
      const s = stageDef(e.stageId);
      cards.push(`
        <article class="ledger-card">
          <div class="ledger-stamp">${ICON.check} VERIFIED · 已验证</div>
          <h3 class="ledger-title">${esc(e.title)}</h3>
          <p class="ledger-text">${esc(e.text)}</p>
          <div class="ledger-foot"><span>${s ? `${esc(s.code)} · ${esc(s.title)}` : `阶段 ${esc(e.stageId)}`}</span><span>获得于 ${fmtDate(e.earnedAt)}</span></div>
        </article>`);
    });
    stages.filter((s) => s.trial && state.stages[s.id].trial.status !== 'passed').forEach((s) => {
      cards.push(`
        <article class="ledger-card ledger-pending">
          <div class="ledger-stamp">待点亮</div>
          <h3 class="ledger-title">${esc(s.trial.ledgerTitle || `${s.title} 试炼`)}</h3>
          <p class="ledger-text">通过「${esc(s.code)} ${esc(s.title)}」试炼后，这条能力会被考官验证并写入能力边界。</p>
          <div class="ledger-foot"><span>${esc(s.code)} · ${esc(s.title)}</span><span>尚未获得</span></div>
        </article>`);
    });

    return `
      <div class="view">
        <div class="page-head">
          <div>
            <div class="eyebrow">CAPABILITY HORIZON · 能力边界</div>
            <h1 class="page-title">能力边界</h1>
            <p class="page-sub">你能走到哪里，由点亮的星和验证过的能力说了算。每完成一个任务点亮一颗星，每通过一个阶段试炼留下一张能力凭证。</p>
          </div>
          <div class="head-chips">
            <span class="meta-chip">★ <b>${litStars} / ${stars.length}</b> 星</span>
            <span class="meta-chip">已验证 <b>${entries.length}</b> 条</span>
          </div>
        </div>

        ${renderStarMap(state)}

        <div class="stat-strip">
          <div class="stat"><div class="stat-num mint">${entries.length}</div><div class="stat-label">已验证的能力</div></div>
          <div class="stat"><div class="stat-num">${passedStages} / ${stages.length}</div><div class="stat-label">通过试炼的阶段</div></div>
          <div class="stat"><div class="stat-num accent">${litStars} / ${stars.length}</div><div class="stat-label">点亮的星</div></div>
          <div class="stat"><div class="stat-num">${totalStars}</div><div class="stat-label">挑战星数</div></div>
        </div>

        ${nextStage ? `<div class="next-proof">下一张凭证：<b>${esc(nextStage.trial.ledgerTitle || '')}</b> —— 通过「${esc(nextStage.code)} ${esc(nextStage.title)}」试炼后写入能力边界。</div>` : ''}

        <div class="section-head">
          <h2 class="section-title"><span class="idx">01</span>能力凭证</h2>
          <span class="section-hint">${entries.length ? `按获得时间倒序 · 共 ${entries.length} 条` : '通过阶段试炼后，凭证会出现在这里'}</span>
        </div>
        <div class="ledger-grid">${cards.join('')}</div>
      </div>`;
  }

  /* ---------------- settings view ---------------- */

  function renderSettings() {
    const s = app.data.settings;
    const ai = app.ai;
    const info = app.appInfo;
    const modelVal = app.settingsDraft.model !== null ? app.settingsDraft.model : s.model;
    const urlVal = app.settingsDraft.baseUrl !== null ? app.settingsDraft.baseUrl : s.baseUrl;

    let aiCallout = '';
    if (ai.mock) {
      aiCallout = '<div class="callout warn">当前是演示模式（TQ_LLM=mock）：考官和评分使用本地规则模拟，不调用模型。要连真实模型，去掉环境变量 TQ_LLM 再启动。</div>';
    } else if (ai.source === 'env') {
      aiCallout = '<div class="callout ok">Key 来自环境变量 DEEPSEEK_API_KEY，当前生效。</div>';
    } else if (ai.source === 'saved') {
      aiCallout = '<div class="callout ok">正在使用已加密保存的 Key（Windows 安全存储）。</div>';
    } else {
      aiCallout = '<div class="callout warn">还没有配置 API Key。完成任务验证、试炼或交卷评分前会提示；在下面填一个，或设置环境变量 DEEPSEEK_API_KEY。</div>';
    }

    return `
      <div class="view">
        <div class="page-head">
          <div>
            <div class="eyebrow">SETTINGS · 调校</div>
            <h1 class="page-title">设置</h1>
            <p class="page-sub">模型和 Key 只存在本机。数据保存在本机 JSON 里，不登录、不上传。</p>
          </div>
        </div>

        <div class="settings-grid">
          <section class="card" aria-labelledby="set-model-title">
            <div class="card-head">
              <h2 class="card-title" id="set-model-title">模型 · 考官与评分</h2>
              <span class="status-line"><span class="status-dot ${ai.mock ? 'mock' : ai.hasKey ? 'ok' : 'warn'}"></span>${ai.mock ? '演示模式' : ai.hasKey ? '已配置' : '未配置'}</span>
            </div>
            <p class="card-desc">任务验证、试炼考官与挑战评分都调用一个 OpenAI 兼容的聊天接口（默认 DeepSeek）。模型只返回 JSON，本地负责校验。</p>
            ${aiCallout}
            <div class="form-row">
              <label for="model-input">模型名 <span class="form-hint">默认 deepseek-chat</span></label>
              <input class="input" id="model-input" type="text" data-setting="model" autocomplete="off" spellcheck="false" value="${esc(modelVal)}" placeholder="deepseek-chat">
            </div>
            <div class="form-row">
              <label for="url-input">Base URL <span class="form-hint">OpenAI 兼容地址，末尾不带 /</span></label>
              <input class="input" id="url-input" type="text" data-setting="baseUrl" autocomplete="off" spellcheck="false" value="${esc(urlVal)}" placeholder="https://api.deepseek.com">
            </div>
            <div class="inline-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-action="save-settings">保存模型设置</button>
            </div>
            <div class="form-row" style="margin-top:16px">
              <label for="key-input">API Key <span class="form-hint">用 Windows 安全存储加密保存；也可以走环境变量</span></label>
              <div class="key-row">
                <input class="input" id="key-input" type="password" data-setting="key" autocomplete="off" spellcheck="false" value="${esc(app.settingsDraft.key)}" placeholder="sk-…">
                <button class="btn btn-mint btn-sm" type="button" data-action="save-key">保存 Key</button>
                <button class="btn btn-danger-ghost btn-sm" type="button" data-action="clear-key" ${ai.source !== 'saved' ? 'disabled' : ''}>清除已保存的 Key</button>
              </div>
            </div>
            <p class="soft-note">显示模型名：${esc(ai.model || '')} · 当前来源：${ai.mock ? '演示模式' : ai.source === 'env' ? '环境变量' : ai.source === 'saved' ? '已加密保存' : '未配置'}</p>
          </section>

          <section class="card" aria-labelledby="set-help-title">
            <div class="card-head">
              <h2 class="card-title" id="set-help-title">怎么用北辰</h2>
            </div>
            <p class="card-desc">这是一条帮你把事情一件件做完的路线：<b>完成任务 → 用自己的话过验证 → 完成阶段试炼 → 通过后记进能力边界</b>。</p>
            <p class="soft-note">· 任务完成前要做一个小验证，告别「凭感觉打勾」。<br>· 每一项完成的任务都可以撤回，进度会跟着退回去。<br>· 挑战只会在达到门槛后解锁，什么时候开始由你决定。<br>· 忘了怎么用？随时可以再看一遍新手引导。</p>
            <div class="inline-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-action="show-onboarding">再看一遍新手引导</button>
            </div>
          </section>

          <section class="card" aria-labelledby="set-data-title">
            <div class="card-head">
              <h2 class="card-title" id="set-data-title">数据与退出</h2>
            </div>
            <p class="card-desc">所有进度都在这个目录的 <code>state.json</code> 里。关闭窗口后应用会留在系统托盘，随时可以从托盘重新打开。</p>
            <div class="code-path">${esc(info.dataDir)}</div>
            <div class="inline-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-action="open-data">打开数据目录</button>
              <button class="btn btn-danger-ghost btn-sm" type="button" data-action="quit-app">退出应用</button>
            </div>
            <p class="soft-note">版本 ${esc(info.version)} · Electron 桌面应用 · 所有数据仅保存在本机</p>
          </section>
          ${renderUpdateCard()}
        </div>
      </div>`;
  }

  /* ---------------- update ---------------- */

  function updateStatusText(u) {
    if (!u) return '还没有读取到更新状态。';
    if (!u.packaged) return '当前是源码运行模式，不自动检查更新；打包安装后会自动检查。';
    if (u.status === 'checking') return '正在检查更新…';
    if (u.status === 'downloading') return `发现 v${u.latestVersion || ''}，正在下载并校验…`;
    if (u.status === 'ready') return `新版本 v${u.latestVersion} 已下载并校验完成，重启后生效。`;
    if (u.status === 'up-to-date') return `已经是最新版本（v${u.currentVersion}）。`;
    if (u.status === 'applying') return '正在替换程序文件并重启…';
    if (u.status === 'error') return u.error || '检查更新失败。';
    if (u.status === 'unsupported') return '开发模式不支持自动更新。';
    return '还没有检查过更新。';
  }

  function shortenFeed(feed) {
    return String(feed || '').replace(/^[A-Za-z]:\\Users\\[^\\]+\\AppData\\Roaming\\/i, '%APPDATA%\\');
  }

  function renderUpdateCard() {
    const u = app.update || null;
    const info = app.appInfo || {};
    const version = (u && u.currentVersion) || info.version || '';
    const ready = !!(u && u.status === 'ready');
    const busy = !!(u && ['checking', 'downloading', 'applying'].includes(u.status));
    const packaged = !!(u && u.packaged);
    const dotClass = ready ? 'ok' : (u && u.status === 'error') ? 'warn' : '';
    const statusLabel = ready ? '有更新' : (u && u.status === 'error') ? '检查失败' : `v${version}`;
    const feed = u && u.feed ? u.feed : '';
    const notes = ready && u.notes ? `<div class="callout ok">${esc(u.notes)}</div>` : '';
    const lastCheck = u && u.lastCheckedAt ? fmtDate(u.lastCheckedAt) : '还没有检查过';
    const action = ready
      ? `<button class="btn btn-mint btn-sm" type="button" data-action="update-apply">更新并重启</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" data-action="check-update" ${(!packaged || busy) ? 'disabled' : ''}>${busy ? '处理中…' : '检查更新'}</button>`;
    return `
      <section class="card" id="update-card" aria-labelledby="set-update-title">
        <div class="card-head">
          <h2 class="card-title" id="set-update-title">版本与更新</h2>
          <span class="status-line"><span class="status-dot ${dotClass}"></span>${esc(statusLabel)}</span>
        </div>
        <p class="card-desc">应用会自动检查更新；新版本下载并校验完成后，点「更新并重启」生效。学习进度不会丢。</p>
        <div class="update-row">
          <div class="update-copy">
            <div class="update-version">当前版本 <b>v${esc(version)}</b>${ready ? ` → <b class="update-next">v${esc(u.latestVersion)}</b>` : ''}</div>
            <p class="soft-note">${esc(updateStatusText(u))}</p>
          </div>
          <div class="inline-actions">${action}</div>
        </div>
        ${notes}
        <p class="soft-note">最近检查：${esc(lastCheck)}${feed ? ` · 更新源：<span class="update-feed">${esc(shortenFeed(feed))}</span>` : ''}${u && u.packaged ? '' : ' · 开发模式'}</p>
      </section>`;
  }

  function renderUpdateCardInPlace() {
    const el = document.getElementById('update-card');
    if (el) el.outerHTML = renderUpdateCard();
  }

  function renderUpdateBar() {
    const bar = document.getElementById('update-bar');
    if (!bar) return;
    const u = app.update;
    if (!u || u.status !== 'ready' || app.updateDismissedVersion === u.latestVersion) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <span class="update-bar-dot" aria-hidden="true"></span>
      <span class="update-bar-text">新版本 <b>v${esc(u.latestVersion)}</b> 已准备好，重启后生效</span>
      <button class="btn btn-mint btn-sm" type="button" data-action="update-apply">更新并重启</button>
      <button class="update-bar-close" type="button" data-action="update-dismiss" aria-label="暂时收起">×</button>`;
  }

  function handleUpdate(snap) {
    if (!snap) return;
    app.update = snap;
    renderUpdateBar();
    if (app.view === 'settings') renderUpdateCardInPlace();
  }

  async function applyUpdate() {
    if (!app.update || app.update.status !== 'ready') {
      toast('现在没有准备好的更新。', 'info');
      return;
    }
    if (app.busy.applyUpdate) return;
    app.busy.applyUpdate = true;
    app.update = { ...app.update, status: 'applying' };
    renderUpdateBar();
    if (app.view === 'settings') renderUpdateCardInPlace();
    try {
      const res = await api.update.apply();
      if (!res || !res.ok) {
        delete app.busy.applyUpdate;
        app.update = { ...app.update, status: 'ready' };
        renderUpdateBar();
        if (app.view === 'settings') renderUpdateCardInPlace();
        showError(res, '应用更新失败。');
      }
    } catch (_) {
      delete app.busy.applyUpdate;
    }
  }

  /* ---------------- render + timers ---------------- */

  function renderAll() {
    renderSidebar();
    if (!app.data) return;
    let html;
    if (app.view === 'challenge') html = renderChallenge();
    else if (app.view === 'ledger') html = renderLedger();
    else if (app.view === 'settings') html = renderSettings();
    else html = renderLearn();
    mainEl.innerHTML = html;
    renderModal();
    afterRender();
  }

  function afterRender() {
    if (app.focusVerify) {
      const el = document.getElementById('verify-answer');
      if (el) {
        el.focus();
        const end = el.value.length;
        try { el.setSelectionRange(end, end); } catch (_) { /* ignore */ }
      }
      app.focusVerify = false;
    }
    if (app.focusComposer) {
      const el = document.getElementById('trial-input');
      if (el) {
        el.focus();
        const end = el.value.length;
        try { el.setSelectionRange(end, end); } catch (_) { /* ignore */ }
      }
      app.focusComposer = false;
    }
    if (app.view === 'learn') {
      const log = document.getElementById('chat-log');
      if (log) log.scrollTop = log.scrollHeight;
    }
    tickTimers();
  }

  function tickTimers() {
    if (!app.data) return;
    document.querySelectorAll('[data-countdown]').forEach((el) => {
      const id = el.getAttribute('data-countdown');
      const rec = app.data.challenges.find((c) => c.id === id);
      if (!rec || rec.status !== 'accepted') return;
      const remaining = Math.max(0, (rec.expiresAt || 0) - Date.now());
      el.textContent = fmtRemaining(remaining);
      el.classList.toggle('is-low', remaining <= 60000);
      const bar = document.querySelector(`[data-timer-bar="${id}"]`);
      if (bar) {
        const def = challengeDef(rec.challengeId);
        const total = (def ? def.minutes : 10) * 60000;
        bar.style.width = `${Math.max(0, Math.min(100, (remaining / total) * 100))}%`;
      }
      if (remaining <= 0 && !app.expiring[id]) {
        app.expiring[id] = true;
        api.challenge.tick().then((res) => {
          if (!res || res.ok === false) app.expiring[id] = false;
        }).catch(() => { app.expiring[id] = false; });
      }
    });
  }

  /* ---------------- actions ---------------- */

  function setView(view) {
    if (!['learn', 'challenge', 'ledger', 'settings'].includes(view)) return;
    app.view = view;
    mainEl.scrollTop = 0;
    renderAll();
  }

  function setStage(stageId) {
    if (!TQ.stages.some((s) => s.id === stageId)) return;
    app.stageId = stageId;
    app.focusComposer = false;
    renderAll();
    mainEl.scrollTop = 0;
  }

  async function toggleUnit(stageId, unitId, wasDone) {
    if (wasDone) {
      await undoUnit(stageId, unitId);
    } else {
      openVerify(stageId, unitId);
    }
  }

  function openVerify(stageId, unitId) {
    const unit = unitDefFor(stageId, unitId);
    if (!unit || !unit.check) {
      toast('这项任务没有配置小验证。', 'warn');
      return;
    }
    if (!isUnlocked(stageId)) {
      toast('先通过上一阶段的试炼，这一阶段才会解锁。', 'warn');
      return;
    }
    const st = app.data.stages[stageId];
    if (!st) return;
    if (st.units[unitId] && st.units[unitId].doneAt) {
      toast('这个任务已经完成并验证过了。', 'info');
      return;
    }
    app.verify = { stageId, unitId, answer: '', pending: false, result: null };
    app.focusVerify = true;
    renderAll();
  }

  async function submitVerify() {
    const v = app.verify;
    if (!v || v.pending) return;
    const answer = String(v.answer || '').trim();
    if (answer.length < 4) {
      toast('先写一两句你的理解，再提交验证。', 'warn');
      return;
    }
    v.pending = true;
    renderAll();
    let res;
    try {
      res = await api.unit.verify(v.stageId, v.unitId, answer);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    v.pending = false;
    if (!app.verify || app.verify !== v) { renderAll(); return; }
    if (!res || !res.ok) {
      showError(res, '验证没有成功，请稍后再试。');
      app.focusVerify = true;
      renderAll();
      return;
    }
    if (!res.passed) {
      v.result = Object.assign({}, res.grade || {}, { passed: false });
      app.focusVerify = true;
      renderAll();
      return;
    }
    const code = v.unitId;
    const unlockedCount = Array.isArray(res.unlocked) ? res.unlocked.length : 0;
    app.verify = null;
    app.focusVerify = false;
    toast(unlockedCount
      ? `任务 ${code} 完成，进度往前走了一格，还解锁了 ${unlockedCount} 场限时挑战（到「限时挑战」自己点开始计时）。`
      : `任务 ${code} 完成，进度往前走了一格。`, 'success', {
      actionLabel: '看看',
      duration: 6500,
      onAction: () => setView('learn')
    });
    renderAll();
  }

  async function undoUnit(stageId, unitId) {
    const key = `unit:${stageId}:${unitId}`;
    if (app.busy[key]) return;
    app.busy[key] = true;
    renderAll();
    let res;
    try {
      res = await api.unit.undo(stageId, unitId);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy[key];
    if (!res || !res.ok) {
      showError(res, '撤回失败，请再试一次。');
      renderAll();
      return;
    }
    toast(`已撤回任务 ${unitId}。进度退回去了，重新完成要再过一次小验证。`, 'info');
    renderAll();
  }

  async function startChallenge(stageId, threshold) {
    const key = `start:${stageId}:${threshold}`;
    if (app.busy[key]) return;
    app.busy[key] = true;
    renderAll();
    let res;
    try {
      res = await api.challenge.start(stageId, threshold);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy[key];
    if (!res || !res.ok) {
      showError(res, '开始挑战失败，请稍后再试。');
      renderAll();
      return;
    }
    setView('challenge');
    toast('开始计时了。按你的节奏答，交卷后 AI 考官评分。', 'info');
  }

  function openOnboarding() {
    app.onboardingStep = 0;
    app.onboardingDir = 'next';
    renderAll();
  }

  function closeOnboarding() {
    try { localStorage.setItem(ONBOARDING_KEY, 'done'); } catch (_) { /* ignore */ }
    app.onboardingStep = null;
    renderAll();
  }

  function onboardingGo(delta) {
    const cur = app.onboardingStep || 0;
    app.onboardingDir = delta >= 0 ? 'next' : 'prev';
    app.onboardingStep = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, cur + delta));
    renderAll();
  }

  async function startTrial(stageId) {
    const key = `trial-start:${stageId}`;
    if (app.busy[key]) return;
    app.busy[key] = true;
    renderAll();
    let res;
    try {
      res = await api.trial.start(stageId);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy[key];
    if (!res || !res.ok) {
      showError(res);
      renderAll();
      return;
    }
    app.stageId = stageId;
    app.focusComposer = true;
    renderAll();
  }

  async function cancelTrial(stageId) {
    if (app.trialPending) return;
    if (!window.confirm('放下这次试炼？本轮回答会清空，任务和进度不受影响。')) return;
    const key = `trial-cancel:${stageId}`;
    if (app.busy[key]) return;
    app.busy[key] = true;
    renderAll();
    let res;
    try {
      res = await api.trial.cancel(stageId);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy[key];
    if (!res || !res.ok) {
      showError(res, '放下试炼失败，请再试一次。');
      renderAll();
      return;
    }
    app.trialDrafts[stageId] = '';
    app.focusComposer = false;
    toast('已放下这次试炼，随时可以重新开始。', 'info');
    renderAll();
  }

  async function sendTrial(stageId) {
    if (app.trialPending) return;
    const text = String(app.trialDrafts[stageId] || '').trim();
    if (!text) {
      toast('先写点回答再发给考官。', 'warn');
      return;
    }
    app.trialPending = true;
    app.trialDrafts[stageId] = '';
    app.focusComposer = true;
    renderAll();
    let res;
    try {
      res = await api.trial.reply(stageId, text);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    app.trialPending = false;
    if (!res || !res.ok) {
      app.trialDrafts[stageId] = text;
      showError(res);
      app.focusComposer = true;
      renderAll();
      return;
    }
    if (res.type === 'verdict') {
      const attempt = res.verdict || {};
      if (attempt.passed) {
        toast('试炼通过！能力边界多了一条证据。', 'success');
        app.focusComposer = false;
      } else {
        toast('这次没过。看反馈把缺口补上，再来一次。', 'warn');
        app.focusComposer = false;
      }
    } else {
      app.focusComposer = true;
    }
    renderAll();
  }

  async function revealHint(recordId, index) {
    const key = `hint:${recordId}:${index}`;
    if (app.busy[key]) return;
    app.busy[key] = true;
    let res;
    try {
      res = await api.challenge.hint(recordId, index);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy[key];
    if (!res || !res.ok) {
      showError(res);
      renderAll();
      return;
    }
    renderAll();
  }

  async function submitChallenge(recordId) {
    if (app.gradePending) return;
    const draft = String(app.challengeDrafts[recordId] || '').trim();
    if (!draft) {
      toast('先写点答案再交卷。', 'warn');
      return;
    }
    app.gradePending = true;
    renderAll();
    let res;
    try {
      res = await api.challenge.submit(recordId, draft);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    app.gradePending = false;
    if (!res || !res.ok) {
      showError(res);
      renderAll();
      return;
    }
    if (res.expired) {
      toast('时间到，这一场过期了，没有计分。', 'warn');
      renderAll();
      return;
    }
    delete app.challengeDrafts[recordId];
    app.lastResultId = recordId;
    renderAll();
    const r = res.result || {};
    if (r.verdict === 'pass') toast(`通过！这题拿到 ${res.stars || 0} 颗星。`, 'success');
    else if (r.verdict === 'partial') toast('部分通过，看看反馈里漏了哪些点。', 'warn');
    else toast('这次没通过，反馈里有缺口清单。', 'warn');
  }

  async function saveSettings() {
    if (app.busy.settings) return;
    const model = String(app.settingsDraft.model !== null ? app.settingsDraft.model : app.data.settings.model).trim();
    const baseUrl = String(app.settingsDraft.baseUrl !== null ? app.settingsDraft.baseUrl : app.data.settings.baseUrl).trim();
    if (!model) { toast('模型名不能为空。', 'warn'); return; }
    if (!/^https?:\/\//i.test(baseUrl)) { toast('Base URL 需要以 http:// 或 https:// 开头。', 'warn'); return; }
    app.busy.settings = true;
    let res;
    try {
      res = await api.settings.set({ model, baseUrl });
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy.settings;
    if (!res || !res.ok) {
      showError(res);
      renderAll();
      return;
    }
    app.settingsDraft.model = null;
    app.settingsDraft.baseUrl = null;
    toast('模型设置已保存。', 'success');
    renderAll();
  }

  async function saveKey() {
    if (app.busy.key) return;
    const key = String(app.settingsDraft.key || '').trim();
    if (key.length < 8) { toast('这看起来不像一个完整的 API Key，至少 8 个字符。', 'warn'); return; }
    app.busy.key = true;
    let res;
    try {
      res = await api.settings.saveKey(key);
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy.key;
    if (!res || !res.ok) {
      showError(res);
      return;
    }
    app.settingsDraft.key = '';
    toast('API Key 已加密保存。', 'success');
    renderAll();
  }

  async function clearKey() {
    if (app.busy.key) return;
    app.busy.key = true;
    let res;
    try {
      res = await api.settings.clearKey();
    } catch (err) {
      res = { ok: false, error: { message: err && err.message } };
    }
    delete app.busy.key;
    if (!res || !res.ok) {
      showError(res);
      return;
    }
    toast('已清除保存的 Key。', 'info');
    renderAll();
  }

  async function runAction(action, el) {
    if (el && el.disabled) return;
    switch (action) {
      case 'select-stage':
        setStage(el.dataset.stage || '');
        break;
      case 'goto-view':
        setView(el.dataset.view || 'learn');
        break;
      case 'toggle-unit': {
        const wasDone = el.getAttribute('aria-pressed') === 'true';
        await toggleUnit(el.dataset.stage, el.dataset.unit, wasDone);
        break;
      }
      case 'unit-undo':
        await undoUnit(el.dataset.stage, el.dataset.unit);
        break;
      case 'start-verify':
        openVerify(el.dataset.stage, el.dataset.unit);
        break;
      case 'verify-submit':
        await submitVerify();
        break;
      case 'verify-cancel':
        if (app.verify && !app.verify.pending) {
          app.verify = null;
          renderAll();
        }
        break;
      case 'focus-trial': {
        const input = document.getElementById('trial-input');
        if (input) {
          input.scrollIntoView({ block: 'center', behavior: 'smooth' });
          input.focus();
        } else {
          setView('learn');
        }
        break;
      }
      case 'show-onboarding':
        openOnboarding();
        break;
      case 'onboarding-prev':
        onboardingGo(-1);
        break;
      case 'onboarding-next':
        onboardingGo(1);
        break;
      case 'onboarding-skip':
      case 'onboarding-done':
        closeOnboarding();
        break;
      case 'trial-start':
        await startTrial(el.dataset.stage);
        break;
      case 'trial-send':
        await sendTrial(el.dataset.stage);
        break;
      case 'trial-cancel':
        await cancelTrial(el.dataset.stage);
        break;
      case 'open-url': {
        const res = await api.app.openExternal(el.dataset.url || '');
        if (!res || !res.ok) showError(res);
        break;
      }
      case 'challenge-start':
        await startChallenge(el.dataset.stage, Number(el.dataset.threshold));
        break;
      case 'challenge-hint':
        await revealHint(el.dataset.record, Number(el.dataset.index));
        break;
      case 'challenge-submit':
        await submitChallenge(el.dataset.record);
        break;
      case 'save-settings':
        await saveSettings();
        break;
      case 'save-key':
        await saveKey();
        break;
      case 'clear-key':
        await clearKey();
        break;
      case 'check-update': {
        if (app.busy.update) break;
        if (!api.update || !api.update.check) {
          toast('当前版本不支持在线更新。', 'error');
          break;
        }
        app.busy.update = true;
        const res = await api.update.check();
        delete app.busy.update;
        if (!res || !res.ok) {
          showError(res, '检查更新失败。');
          renderUpdateCardInPlace();
          break;
        }
        app.update = res.update || app.update;
        renderUpdateBar();
        if (app.view === 'settings') renderUpdateCardInPlace();
        const u = res.update || {};
        if (u.status === 'up-to-date') toast(`已经是最新版本 v${u.currentVersion}。`, 'success');
        else if (u.status === 'error') toast(u.error || '检查更新失败。', 'error');
        else if (u.status === 'unsupported') toast('开发模式（源码运行）不检查更新。', 'warn');
        else notifyUpdateReady(u);
        break;
      }
      case 'update-apply':
        await applyUpdate();
        break;
      case 'update-dismiss':
        app.updateDismissedVersion = app.update && app.update.latestVersion;
        renderUpdateBar();
        break;
      case 'open-data': {
        const res = await api.app.openData();
        if (!res || !res.ok) showError(res);
        break;
      }
      case 'quit-app':
        await api.app.quit();
        break;
      default:
        break;
    }
  }

  /* ---------------- events ---------------- */

  document.querySelector('.sidebar').addEventListener('click', (event) => {
    const nav = event.target.closest('.nav-item');
    if (nav && nav.dataset.view) { setView(nav.dataset.view); return; }
    if (event.target.closest('.next-card')) { setView('challenge'); return; }
    if (event.target.closest('#how-btn')) { openOnboarding(); return; }
    if (event.target.closest('#ai-chip')) setView('settings');
  });

  if (modalRoot) {
    modalRoot.addEventListener('click', (event) => {
      if (event.target.classList && event.target.classList.contains('modal-backdrop')) {
        if (app.verify && !app.verify.pending && (app.onboardingStep === null || app.onboardingStep === undefined)) {
          app.verify = null;
          renderAll();
        }
        return;
      }
      const el = event.target.closest('[data-action]');
      if (!el || el.disabled) return;
      runAction(el.dataset.action, el);
    });
    modalRoot.addEventListener('input', (event) => {
      const t = event.target;
      if (t && t.matches && t.matches('[data-verify-input]')) {
        if (app.verify) app.verify.answer = t.value;
        const counter = document.getElementById('verify-count');
        if (counter) counter.textContent = `${t.value.length} / 600`;
      }
    });
    modalRoot.addEventListener('keydown', (event) => {
      const t = event.target;
      if (!t || !t.matches || !t.matches('[data-verify-input]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (app.verify && !app.verify.pending) submitVerify();
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (app.onboardingStep !== null && app.onboardingStep !== undefined) { closeOnboarding(); return; }
    if (app.verify && !app.verify.pending) { app.verify = null; renderAll(); }
  });

  mainEl.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || !mainEl.contains(el) || el.disabled) return;
    runAction(el.dataset.action, el);
  });

  const updateBarEl = document.getElementById('update-bar');
  if (updateBarEl) {
    updateBarEl.addEventListener('click', (event) => {
      const el = event.target.closest('[data-action]');
      if (!el || el.disabled) return;
      runAction(el.dataset.action, el);
    });
  }

  mainEl.addEventListener('input', (event) => {
    const t = event.target;
    if (!t || !t.dataset) return;
    if (t.matches('[data-trial-input]')) {
      app.trialDrafts[t.dataset.stage] = t.value;
      const counter = document.getElementById('trial-count');
      if (counter) counter.textContent = `${t.value.length} / 4000`;
    } else if (t.matches('[data-challenge-input]')) {
      app.challengeDrafts[t.dataset.challengeInput] = t.value;
      const counter = document.getElementById('answer-count');
      if (counter) counter.textContent = `${t.value.length} / 6000`;
    } else if (t.dataset.setting) {
      const k = t.dataset.setting;
      if (k === 'model') app.settingsDraft.model = t.value;
      else if (k === 'baseUrl') app.settingsDraft.baseUrl = t.value;
      else if (k === 'key') app.settingsDraft.key = t.value;
    }
  });

  mainEl.addEventListener('keydown', (event) => {
    const t = event.target;
    if (!t || !t.matches || !t.matches('[data-trial-input]')) return;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (app.trialPending) return;
    sendTrial(t.dataset.stage);
  });

  /* ---------------- state + boot ---------------- */

  function applyState(payload) {
    if (!payload || !payload.state) return;
    app.data = payload.state;
    if (payload.ai) app.ai = payload.ai;
    renderAll();
  }

  function handleNavigate(payload) {
    if (!payload) return;
    if (payload.view) setView(payload.view);
  }

  async function init() {
    try {
      const res = await api.bootstrap();
      if (!res || !res.ok) throw new Error(errorMessage(res, '启动失败'));
      app.data = res.state;
      app.ai = res.ai;
      app.appInfo = res.appInfo;
      app.update = res.update || null;
      app.booted = true;
      api.onState(applyState);
      api.onNavigate(handleNavigate);
      if (api.update && api.update.onStatus) api.update.onStatus(handleUpdate);
      resolveStageId();
      let onboardingSeen = true;
      try { onboardingSeen = localStorage.getItem(ONBOARDING_KEY) === 'done'; } catch (_) { onboardingSeen = false; }
      if (!onboardingSeen) app.onboardingStep = 0;
      renderUpdateBar();
      renderAll();
      setInterval(tickTimers, 500);
    } catch (err) {
      mainEl.innerHTML = `<div class="loading"><div class="loading-fish">!</div><p>启动失败：${esc((err && err.message) || '未知错误')}</p></div>`;
    }
  }

  init();
})();
