// 端到端验收（mock 模式）：通过 CDP 操作正在运行的 Electron 窗口，要求 fresh 数据。
//
// 终端 1（先删掉旧数据目录，再启动）：
//   $env:TQ_LLM = 'mock'
//   $env:TQ_DATA_DIR = '<project>\.e2e-data'
//   node scripts/launch.js --remote-debugging-port=9333
// 终端 2：
//   node scripts/e2e.mjs
// 截图输出到 .e2e-artifacts/shots/
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const content = require('../src/shared/content.js');
const port = process.env.TQ_CDP_PORT || '9333';
const dataDir = process.env.TQ_DATA_DIR || path.join(here, '..', '.e2e-data');
const stateFile = path.join(dataDir, 'state.json');
const shotsDir = path.join(here, '..', '.e2e-artifacts', 'shots');
fs.mkdirSync(shotsDir, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
if (!page) throw new Error('CDP 里找不到 page target');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
const pageErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    pageErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  }
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await send('Runtime.enable');
async function ev(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.exceptionDetails) {
    throw new Error('页面脚本异常：' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
  }
  return res.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(name) {
  await sleep(400);
  const res = await send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(shotsDir, name + '.png');
  fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
  return file;
}
async function waitFor(expression, label, timeout = 8000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await ev(expression);
      if (last) return last;
    } catch (err) { last = err.message; }
    await sleep(80);
  }
  throw new Error(`等待超时：${label}（最后值：${JSON.stringify(last)}）`);
}
const q = (value) => JSON.stringify(value);
const checks = [];
function check(name, ok, extra = '') {
  checks.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}
function state() {
  return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
}
function unitOf(stageId, unitId) {
  return content.stages.find((s) => s.id === stageId).units.find((u) => u.id === unitId);
}
function goodAnswer(stageId, unitId) {
  const kws = unitOf(stageId, unitId).check.keywords;
  return `我先用自己的话讲清楚：关键是 ${kws[0]} 和 ${kws[1]}，它们各自解决不同的问题；实际做的时候我会先验证，再继续往下走。`;
}
async function snap() {
  return JSON.parse(await ev(`JSON.stringify({
    title: (document.querySelector('.page-title') || {}).textContent || '',
    nav: (document.querySelector('.nav-item.is-active') || {dataset:{}}).dataset.view || '',
    body: document.body.innerText,
    units: [...document.querySelectorAll('.unit-check')].map((b) => ({
      stage: b.dataset.stage, unit: b.dataset.unit,
      pressed: b.getAttribute('aria-pressed') === 'true', disabled: b.disabled
    })),
    unitUndo: [...document.querySelectorAll('.unit-undo')].map((b) => b.dataset.unit),
    evidence: [...document.querySelectorAll('.unit-evidence')].map((e) => e.innerText),
    onbTag: (document.querySelector('.onb-kicker') || {}).textContent || '',
    onbTitle: (document.querySelector('.onb-title') || {}).textContent || '',
    onbText: (document.querySelector('.onb-text') || {}).textContent || '',
    onbDots: document.querySelectorAll('.onb-dot').length,
    onbOn: document.querySelectorAll('.onb-dot.is-on').length,
    verifyOpen: !!document.querySelector('.verify-modal'),
    verifyTitle: (document.querySelector('#verify-title') || {}).textContent || '',
    verifyQuestion: (document.querySelector('.verify-q p') || {}).textContent || '',
    verifyResult: (document.querySelector('.verify-result') || {}).innerText || '',
    verifyResultClass: (document.querySelector('.verify-result') || {}).className || '',
    nextStep: (document.querySelector('.next-step-card') || {}).innerText || '',
    nextCard: (document.querySelector('.next-card') || {}).innerText || '',
    navBadge: (document.getElementById('nav-badge-challenge') || {}).hidden === false,
    trialBtnDisabled: (document.querySelector('[data-action="trial-start"]') || {}).disabled,
    trialCardText: (document.querySelector('.trial-card') || {}).innerText || '',
    progressNow: (document.querySelector('.progress-track') || {}).getAttribute ? document.querySelector('.progress-track').getAttribute('aria-valuenow') : '',
    unlockCards: [...document.querySelectorAll('.unlock-card')].map((c) => ({
      stage: c.dataset.unlockStage, threshold: c.dataset.unlockThreshold, text: c.innerText.replace(/\\s+/g, ' ').trim()
    })),
    unlockTitles: [...document.querySelectorAll('.unlock-title')].map((e) => e.textContent.trim()),
    activeChallenge: !!document.querySelector('.challenge-live[aria-label="正在进行的挑战"]'),
    timer: (document.querySelector('.timer-value') || {}).textContent || '',
    challengeTitle: (document.querySelector('.challenge-title') || {}).textContent || '',
    challengeAnswer: !!document.querySelector('#challenge-answer'),
    questionCount: document.querySelectorAll('.question-list li').length,
    hintTexts: [...document.querySelectorAll('.hint-text')].map((h) => h.innerText),
    resultVerdict: (document.querySelector('.challenge-live .result-verdict') || {}).textContent || '',
    resultScore: (document.querySelector('.challenge-live .result-score') || {}).innerText || '',
    resultStars: (document.querySelector('.challenge-live .stars') || {}).getAttribute ? (document.querySelector('.challenge-live .stars') || {}).getAttribute('aria-label') || '' : '',
    historyCount: document.querySelectorAll('.history-item').length,
    ledgerCards: document.querySelectorAll('.ledger-card:not(.ledger-pending)').length,
    ledgerPending: document.querySelectorAll('.ledger-pending').length,
    sideVersion: (document.querySelector('#side-version') || {}).textContent || '',
    star: {
      chart: !!document.querySelector('.star-chart'),
      count: document.querySelectorAll('.star-node').length,
      stageLabels: document.querySelectorAll('.star-stage-label').length,
      lit: document.querySelectorAll('.star-node.is-lit').length,
      names: [...document.querySelectorAll('.star-node.is-lit .star-name')].map((n) => n.textContent.trim()),
      countText: (document.querySelector('.star-count') || {}).innerText || ''
    },
    stageTitle: (document.querySelector('.stage-title') || {}).textContent || '',
    verifyAnswer: (document.querySelector('#verify-answer') || {}).value || '',
    toasts: [...document.querySelectorAll('.toast')].map((t) => t.innerText.replace(/\\s+/g, ' ').trim()),
    settings: {
      oldNotificationControls: document.querySelectorAll('[data-action="toggle-notifications"],[data-action="toggle-mute"],[data-action="test-notification"],[data-action="trigger-due"]').length,
      helpCard: !!document.querySelector('[data-action="show-onboarding"]'),
      updateCard: !!document.getElementById('update-card'),
      mockCallout: document.body.innerText.includes('演示模式（TQ_LLM=mock）')
    }
  })`));
}
async function nav(view) {
  await ev(`document.querySelector('.nav-item[data-view="${view}"]').click()`);
  await waitFor(`!!document.querySelector('.nav-item.is-active[data-view="${view}"]')`, `nav ${view}`);
  await sleep(120);
}
async function typeInto(selector, text) {
  await ev(`(() => {
    const ta = document.querySelector(${q(selector)});
    if (!ta) throw new Error('textarea missing: ' + ${q(selector)});
    const proto = ta instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(ta, ${q(text)});
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return ta.value.length;
  })()`);
}
async function refresh() {
  await ev(`localStorage.removeItem('polaris.onboarding.v1'); location.reload(); true`);
  await sleep(700);
  await waitFor(`document.querySelector('.page-title')?.textContent.trim() === '任务路线'`, '页面重新加载');
  await waitFor(`!!document.querySelector('.onboarding-modal')`, '引导弹窗');
}
async function answerVerify(stageId, unitId, answer) {
  await waitFor(`!!document.querySelector('#verify-answer') && !document.querySelector('#verify-answer').disabled`, '验证输入框');
  await typeInto('#verify-answer', answer);
  await ev(`document.querySelector('[data-action="verify-submit"]').click()`);
}

/* ---------- 0. 首次引导 ---------- */
await refresh();
let s = await snap();
check('首次启动：弹出第 1 步引导', s.onbTag.includes('01 / 04') && s.onbTitle.includes('拆成一条走得完的线'), s.onbTag);
check('引导：共 4 步，4 个圆点在第 1 步点亮', s.onbDots === 4 && s.onbOn === 1);
const onbButtons = await ev(`[...document.querySelectorAll('.onboarding-modal button')].map((b) => b.innerText.trim())`);
check('引导第 1 步：只有一个主要按钮 + 跳过链接', onbButtons.length === 2 && onbButtons.includes('下一步') && onbButtons.includes('跳过引导'), JSON.stringify(onbButtons));
await shot('01-onboarding');
await ev(`document.querySelector('[data-action="onboarding-next"]').click()`);
await waitFor(`document.querySelector('.onb-kicker')?.textContent.includes('02 / 04')`, '引导第 2 步');
s = await snap();
check('引导第 2 步：讲小验证', s.onbTitle.includes('小验证') && s.onbText.includes('答到点子上') && s.onbText.includes('不是点一下就算数'), s.onbTitle);
await ev(`document.querySelector('[data-action="onboarding-next"]').click()`);
await waitFor(`document.querySelector('.onb-kicker')?.textContent.includes('03 / 04')`, '引导第 3 步');
s = await snap();
check('引导第 3 步：讲进度可见和撤回', s.onbTitle.includes('撤回') && s.onbText.includes('撤回'), s.onbTitle);
await ev(`document.querySelector('[data-action="onboarding-next"]').click()`);
await waitFor(`document.querySelector('.onb-kicker')?.textContent.includes('04 / 04')`, '引导第 4 步');
s = await snap();
check('引导第 4 步：讲挑战解锁后手动开始', s.onbTitle.includes('什么时候开始你说了算') && s.onbText.includes('不会突然弹出来'), s.onbTitle);
await shot('02-onboarding-last');
await ev(`document.querySelector('[data-action="onboarding-done"]').click()`);
await waitFor(`!document.querySelector('.onboarding-modal')`, '引导关闭');
check('引导关闭后写入 localStorage', await ev(`localStorage.getItem('polaris.onboarding.v1') === 'done'`));

/* ---------- 1. fresh 任务路线 ---------- */
await waitFor(`!document.querySelector('.modal-backdrop')`, '引导完全关闭');
s = await snap();
check('初始：标题为 任务路线', s.title.trim() === '任务路线', s.title);
  check('初始：版本为 v0.6.0', s.sideVersion.includes('北辰 v0.6.0'), s.sideVersion);
check('初始：导航激活 learn', s.nav === 'learn', s.nav);
const navLabels = await ev(`[...document.querySelectorAll('.nav-item .nav-label')].map((n) => n.textContent.trim())`);
check('初始：导航包含「任务路线 / 限时挑战 / 能力边界 / 设置」，旧称已换', JSON.stringify(navLabels) === JSON.stringify(['任务路线', '限时挑战', '能力边界', '设置']), JSON.stringify(navLabels));
check('初始：阶段 0 有 3 个任务，全部未完成且可点', s.units.length === 3 && s.units.every((u) => u.stage === '0' && !u.pressed && !u.disabled), JSON.stringify(s.units));
check('初始：下一步引导指向任务 0.1', s.nextStep.includes('下一步：完成任务 0.1'), s.nextStep.slice(0, 60));
check('初始：侧栏挑战未解锁', s.nextCard.includes('挑战还没解锁'));
check('初始：试炼按钮禁用，文字改为「还差 3 个任务」', s.trialBtnDisabled === true && s.trialCardText.includes('还差 3 个任务才能开始'), s.trialCardText.slice(-40));
check('初始：门槛说明写明只解锁不自动开始', s.body.includes('不会自动开始') && s.body.includes('已开始 0 / 2'));
check('初始：引导不会自动弹出（已记录）', await ev(`document.querySelector('.onboarding-modal') === null`));
await shot('03-learn-fresh');

/* ---------- 2. 任务验证：失败一次、通过、撤回、重做 ---------- */
const badAnswer = '我不知道';
await ev(`document.querySelector('.unit-check[data-unit="0.1"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '任务 0.1 验证弹窗');
s = await snap();
check('点任务方框：弹出验证弹窗（标题/问题/参考思路）', s.verifyOpen && s.verifyTitle.includes('0.1 环境与终端') && s.verifyQuestion.length > 0 && s.body.includes('参考思路'), s.verifyTitle);
await shot('04-verify-modal');
await answerVerify('0', '0.1', badAnswer);
await waitFor(`!!document.querySelector('.verify-result.is-fail')`, '验证失败结果');
s = await snap();
check('验证失败：弹窗保留并显示「还差一点」+ 分数', s.verifyResult.includes('还差一点') && /验证\s*\d+\s*分|\d+\s*分/.test(s.verifyResult), s.verifyResult.replace(/\s+/g, ' ').slice(0, 80));
check('验证失败：任务未完成', s.units.find((u) => u.unit === '0.1').pressed === false);
check('验证失败：state.json 无完成记录', !state().stages['0'].units['0.1'].doneAt);
await shot('05-verify-fail');
await answerVerify('0', '0.1', goodAnswer('0', '0.1'));
await waitFor(`!document.querySelector('.verify-modal')`, '验证通过后关闭弹窗');
await waitFor(`document.querySelector('.unit-check[data-unit="0.1"]')?.getAttribute('aria-pressed') === 'true'`, '任务 0.1 完成');
s = await snap();
check('验证通过：任务 0.1 完成并显示验证证据', s.units.find((u) => u.unit === '0.1').pressed && s.evidence[0].includes('验证') && s.evidence[0].includes('分'), s.evidence[0]);
check('验证通过：出现撤回按钮', s.unitUndo.includes('0.1'));
check('验证通过：toast 提到解锁了 1 场挑战', s.toasts.some((t) => t.includes('解锁了 1 场')), JSON.stringify(s.toasts));
let st = state();
check('state：0.1 有 evidence（回答/分数/反馈），thresholdFired=[1]，没有排期/通知类挑战', !!(st.stages['0'].units['0.1'].evidence && st.stages['0'].units['0.1'].evidence.answer && typeof st.stages['0'].units['0.1'].evidence.score === 'number') && JSON.stringify(st.thresholdFired['0']) === '[1]' && st.challenges.length === 0, JSON.stringify(st.thresholdFired));
check('下一步引导：完成 0.1 后指向任务 0.2，而不是打断去做挑战', s.nextStep.includes('下一步：完成任务 0.2'), s.nextStep.slice(0, 60));
check('侧栏：显示 1 场挑战可开始，并写明自己决定何时开始', s.nextCard.includes('有 1 场挑战可以开始') && s.nextCard.includes('计时不会自己走'), s.nextCard.replace(/\s+/g, ' '));
await shot('06-verify-success');

// 撤回 0.1
await ev(`document.querySelector('.unit-undo[data-unit="0.1"]').click()`);
await waitFor(`document.querySelector('.unit-check[data-unit="0.1"]')?.getAttribute('aria-pressed') === 'false'`, '任务 0.1 撤回');
await waitFor(`[...document.querySelectorAll('.toast')].some((t) => t.innerText.includes('已撤回任务 0.1'))`, '撤回 toast');
s = await snap();
st = state();
check('撤回：0.1 回到未完成，证据与撤回按钮消失', !s.units.find((u) => u.unit === '0.1').pressed && s.evidence.length === 0 && !s.unitUndo.includes('0.1'));
check('撤回：state 清掉 doneAt/evidence 并回滚 thresholdFired', !st.stages['0'].units['0.1'].doneAt && !st.stages['0'].units['0.1'].evidence && JSON.stringify(st.thresholdFired['0']) === '[]', JSON.stringify(st.thresholdFired));
check('撤回：toast 说明进度退回', s.toasts.some((t) => t.includes('已撤回任务 0.1')));
// 重做 0.1
await ev(`document.querySelector('.unit-check[data-unit="0.1"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '重做 0.1 验证弹窗');
check('重做：验证弹窗是空白的（未通过内容不残留）', (await snap()).verifyAnswer === '');
await answerVerify('0', '0.1', goodAnswer('0', '0.1'));
await waitFor(`!document.querySelector('.verify-modal')`, '重做后验证关闭');
await waitFor(`document.querySelector('.unit-check[data-unit="0.1"]')?.getAttribute('aria-pressed') === 'true'`, '0.1 重做完成');
st = state();
check('重做：0.1 再次完成并重新解锁门槛 1', !!st.stages['0'].units['0.1'].doneAt && JSON.stringify(st.thresholdFired['0']) === '[1]');

/* ---------- 3. 通过「下一步」按钮完成 0.2 / 0.3 ---------- */
await ev(`document.querySelector('.next-step-card [data-action="start-verify"][data-unit="0.2"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '下一步按钮打开 0.2 验证');
s = await snap();
check('下一步按钮：打开任务 0.2 的验证弹窗', s.verifyTitle.includes('0.2 Python 最小必要'), s.verifyTitle);
await answerVerify('0', '0.2', goodAnswer('0', '0.2'));
await waitFor(`!document.querySelector('.verify-modal')`, '0.2 验证关闭');
await waitFor(`document.querySelector('.unit-check[data-unit="0.2"]')?.getAttribute('aria-pressed') === 'true'`, '0.2 完成');
await ev(`document.querySelector('.unit-check[data-unit="0.3"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '0.3 验证弹窗');
await answerVerify('0', '0.3', goodAnswer('0', '0.3'));
await waitFor(`!document.querySelector('.verify-modal')`, '0.3 验证关闭');
await waitFor(`document.querySelector('.unit-check[data-unit="0.3"]')?.getAttribute('aria-pressed') === 'true'`, '0.3 完成');
await sleep(200);
s = await snap();
st = state();
check('三个任务完成：进度 3/3，门槛解锁 [1,2]', s.progressNow === '3' && JSON.stringify(st.thresholdFired['0'].slice().sort((a, b) => a - b)) === '[1,2]', s.progressNow);
check('三个任务完成：挑战仍为 0 条（没有自动开始或排期）', st.challenges.length === 0);
check('三个任务完成：下一步引导切到「开始试炼」', s.nextStep.includes('下一步是阶段试炼') && s.nextStep.includes('开始试炼'), s.nextStep.slice(0, 80));
check('三个任务完成：试炼按钮可用', s.trialBtnDisabled === false);
check('侧栏：有 2 场挑战可以开始', s.nextCard.includes('有 2 场挑战可以开始'), s.nextCard.replace(/\s+/g, ' '));
check('导航：没有应用内通知红点（挑战需手动开始）', s.navBadge === false);
await shot('07-learn-three-done');

/* ---------- 4. 手动开始挑战 → 计时 → 提示 → 交卷 ---------- */
await nav('challenge');
await waitFor(`document.querySelector('.page-title')?.textContent.trim() === '限时挑战'`, '挑战页');
s = await snap();
check('挑战页：有 2 张「已解锁、可开始」卡片', s.unlockCards.length === 2 && s.unlockCards.some((c) => c.threshold === '1') && s.unlockCards.some((c) => c.threshold === '2'), JSON.stringify(s.unlockCards.map((c) => c.threshold)));
const stage0Pool = content.stages.find((x) => x.id === '0').challengePool;
const poolTitle = (id) => content.challenges.find((c) => c.id === id).title;
check('挑战页：两张卡预览的是不同题目（按门槛顺序）', s.unlockTitles.length === 2 && s.unlockTitles[0] === poolTitle(stage0Pool[0]) && s.unlockTitles[1] === poolTitle(stage0Pool[1]), JSON.stringify(s.unlockTitles));
check('挑战页：解锁卡片说明计时不会自己走', s.unlockCards[0].text.includes('计时不会自己走') && s.unlockCards[0].text.includes('解锁条件：完成'));
check('挑战页：未开始时没有倒计时在跑', s.activeChallenge === false && s.timer === '');
await shot('08-challenge-ready');
await ev(`document.querySelector('.unlock-card[data-unlock-threshold="1"] [data-action="challenge-start"]').click()`);
await waitFor(`!!document.querySelector('.timer-value')`, '挑战倒计时出现');
await sleep(180);
s = await snap();
check('开始挑战：立即进入计时状态，倒计时 08:00 左右', s.activeChallenge && /^\d{2}:\d{2}$/.test(s.timer) && s.challengeTitle.length > 0, `${s.challengeTitle} · ${s.timer}`);
check('开始挑战：显示题目与答题框', s.challengeAnswer && s.questionCount >= 2 && s.body.includes('交卷 · 让考官评分'), `questions=${s.questionCount}, answer=${s.challengeAnswer}`);
await shot('09-challenge-active');
await ev(`document.querySelector('.hint-chip[data-index="0"]').click()`);
await waitFor(`!!document.querySelector('.hint-text')`, '提示展开');
s = await snap();
check('提示：展开提示 1 并显示内容', s.hintTexts.length === 1 && s.hintTexts[0].includes('提示 1') && s.hintTexts[0].length > 20, s.hintTexts[0]);
const challengeAnswer = '先看环境变量有没有真正加载，再检查变量名是否一致；401 先检查 Key、认证头和有效期；返回 200 但取字段报错时，先打印完整响应结构，再判断字段名是否正确，不要盲猜不同厂商的返回结构。';
await typeInto('#challenge-answer', challengeAnswer);
await ev(`document.querySelector('[data-action="challenge-submit"]').click()`);
await waitFor(`!!document.querySelector('.challenge-live .result-verdict.pass')`, '挑战评分通过');
await sleep(200);
s = await snap();
check('交卷评分：显示通过、86 分、用了 1 个提示所以 2 星', s.resultVerdict.includes('通过') && s.resultScore.includes('86') && s.resultStars.includes('2 颗星'), `${s.resultVerdict.trim()} ${s.resultScore} ${s.resultStars}`);
check('交卷评分：结果里显示反馈与我的回答', s.body.includes('关键点基本都答到了') && s.body.includes('查看我的回答'));
check('交卷后：剩余 1 张解锁卡片（门槛 2），历史 1 条', s.unlockCards.length === 1 && s.unlockCards[0].threshold === '2' && s.historyCount === 1, `cards=${s.unlockCards.length} history=${s.historyCount}`);
check('交卷后：剩余卡片预览的是下一道题', s.unlockTitles.length === 1 && s.unlockTitles[0] === poolTitle(stage0Pool[1]), JSON.stringify(s.unlockTitles));
st = state();
const rec = st.challenges[0];
check('state：挑战记录 1 条，已提交、通过、2 星、记录了 hint 1', st.challenges.length === 1 && rec.status === 'submitted' && rec.result.verdict === 'pass' && rec.stars === 2 && JSON.stringify(rec.hintsUsed) === '[0]', JSON.stringify({ status: rec.status, verdict: rec.result && rec.result.verdict, stars: rec.stars, hints: rec.hintsUsed }));
check('state：没有 scheduled / notified 状态', !st.challenges.some((c) => ['scheduled', 'notified'].includes(c.status)));
await shot('10-challenge-result');

/* ---------- 5. 阶段试炼（mock 5 轮） ---------- */
await nav('learn');
await waitFor(`document.querySelector('.unit-check[data-unit="0.3"]')?.getAttribute('aria-pressed') === 'true'`, '回到任务路线');
await ev(`document.querySelector('[data-action="trial-start"]').click()`);
await waitFor(`!!document.querySelector('#trial-input') && !document.querySelector('#trial-input').disabled`, '试炼开始');
s = await snap();
check('试炼：考官开场白出现，输入框可用', s.body.includes('第一轮 · 复述') && s.body.includes('AI 考官'), s.body.match(/第一轮 · 复述[^\n]*/)?.[0] || '');

// 试炼进行中撤回任务 0.3 → 再重新验证完成（用户反馈的撤回场景）
await ev(`document.querySelector('.unit-undo[data-unit="0.3"]').click()`);
await waitFor(`document.querySelector('.unit-check[data-unit="0.3"]')?.getAttribute('aria-pressed') === 'false'`, '试炼中撤回任务 0.3');
await sleep(180);
s = await snap();
st = state();
check('试炼中可撤回：0.3 回到未完成，toast 说明已撤回', !s.units.find((u) => u.unit === '0.3').pressed && s.toasts.some((t) => t.includes('已撤回任务 0.3')), JSON.stringify(s.toasts));
check('试炼中可撤回：试炼仍在进行，0.3 记录清空', st.stages['0'].trial.status === 'in_progress' && st.stages['0'].units['0.3'].doneAt === null && !!st.stages['0'].trial.session);
await ev(`document.querySelector('.unit-check[data-unit="0.3"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '试炼中重做 0.3 的验证弹窗');
await answerVerify('0', '0.3', goodAnswer('0', '0.3'));
await waitFor(`!document.querySelector('.verify-modal')`, '试炼中 0.3 验证关闭');
await waitFor(`document.querySelector('.unit-check[data-unit="0.3"]')?.getAttribute('aria-pressed') === 'true'`, '试炼中 0.3 重做完成');
// 放下这次试炼，再重新开始
await ev(`window.confirm = () => true; document.querySelector('[data-action="trial-cancel"]').click()`);
await waitFor(`!!document.querySelector('[data-action="trial-start"]')`, '放下试炼后回到开始按钮');
st = state();
check('放下这次试炼：状态清空，可重新开始', st.stages['0'].trial.status === null && st.stages['0'].trial.session === null);
await ev(`document.querySelector('[data-action="trial-start"]').click()`);
await waitFor(`!!document.querySelector('#trial-input') && !document.querySelector('#trial-input').disabled`, '重新开始试炼');
await sleep(150);
const trialAnswer = '我理解这个概念的核心是：先搞清楚输入输出和状态，再用小步骤验证。出现问题时先看报错位置，再检查 key、工具调用与 schema 结构。做题时我不靠死记，而是复述机制并迁移到新例子，必要时做最小实验确认。';
for (let round = 1; round <= 5; round += 1) {
  await waitFor(`!!document.querySelector('#trial-input') && !document.querySelector('#trial-input').disabled && !document.querySelector('.msg.is-typing')`, `试炼第 ${round} 轮可输入`);
  await typeInto('#trial-input', trialAnswer);
  await ev(`document.querySelector('[data-action="trial-send"]').click()`);
  if (round < 5) {
    await waitFor(`document.querySelectorAll('.chat-log .msg.is-user').length >= ${round} && !document.querySelector('.msg.is-typing') && !!document.querySelector('#trial-input') && !document.querySelector('#trial-input').disabled`, `试炼第 ${round} 轮回答完成`, 10000);
  } else {
    await waitFor(`!!document.querySelector('.trial-result.is-pass')`, '试炼通过', 12000);
  }
}
s = await snap();
check('试炼：5 轮回答后通过，账本提示出现', s.body.includes('试炼通过') && s.body.includes('能力边界已写入') && s.body.includes('独立调通一次大模型 API'));
st = state();
check('state：阶段 0 试炼通过，账本 1 条', st.stages['0'].trial.status === 'passed' && st.ledger.length === 1 && st.ledger[0].stageId === '0', JSON.stringify({ trial: st.stages['0'].trial.status, ledger: st.ledger.length }));
check('试炼通过：出现「前往阶段 1」按钮', await ev(`!!document.querySelector('[data-action="select-stage"][data-stage="1"]')`));
await shot('11-trial-pass');

/* ---------- 6. 能力边界与阶段 1 ---------- */
await nav('ledger');
await waitFor(`document.querySelector('.page-title')?.textContent.trim() === '能力边界'`, '账本页');
await ev(`document.querySelector('.star-chart')?.scrollIntoView({ block: 'center' }); true`);
await sleep(350);
s = await snap();
  check('账本：1 张已点亮 + 6 张待点亮', s.ledgerCards === 1 && s.ledgerPending === 6, `cards=${s.ledgerCards} pending=${s.ledgerPending}`);
check('账本：包含通过试炼获得的能力与阶段归属', s.body.includes('独立调通一次大模型 API') && s.body.includes('阶段 0'));
check('能力边界：页面与文案都已改名，不再出现「能力账本」', s.body.includes('能力边界') && !s.body.includes('能力账本'));
  check('星图：40 颗星、7 个阶段星群，阶段 0 的 3 颗任务星已点亮', s.star.chart && s.star.count === 40 && s.star.stageLabels === 7 && s.star.lit === 3, `lit=${s.star.lit}/${s.star.count} labels=${s.star.stageLabels}`);
  check('星图：点亮星带名字，计数显示 3 / 40', s.star.names.length === 3 && s.star.names.some((n) => n.includes('启航')) && s.star.countText.replace(/\s+/g, ' ').includes('3 / 40'), s.star.countText.replace(/\s+/g, ' '));
await ev(`document.querySelector('.star-node.is-lit').scrollIntoView({ block: 'center' }); true`);
await sleep(300);
const starPoint = JSON.parse(await ev(`(() => { const n = document.querySelector('.star-node.is-lit'); const r = n.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: starPoint.x, y: starPoint.y });
await sleep(340);
const hover = JSON.parse(await ev(`(() => { const n = document.querySelector('.star-node.is-lit'); const tip = n.querySelector('.star-tip'); const cs = getComputedStyle(tip); return JSON.stringify({ hover: n.matches(':hover'), width: Math.round(n.getBoundingClientRect().width), opacity: cs.opacity, visibility: cs.visibility, title: tip.querySelector('.star-tip-title')?.textContent || '', time: tip.querySelector('time')?.textContent || '' }); })()`));
  check('星图悬停：星星放大、tooltip 可见并显示成就名与完整时间', hover.hover && hover.width >= 54 && hover.opacity === '1' && hover.visibility === 'visible' && hover.title.length > 0 && /\d{4}年\d{1,2}月\d{1,2}日 \d{2}:\d{2} 点亮/.test(hover.time), JSON.stringify(hover));
await ev(`document.querySelectorAll('.toast').forEach((t) => t.remove()); true`);
await sleep(120);
await shot('12b-star-hover');
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
await sleep(150);
await shot('12-ledger');
await nav('learn');
await ev(`document.querySelector('.trial-result [data-action="select-stage"][data-stage="1"]').click()`);
await waitFor(`document.querySelector('.stage-title')?.textContent.includes('最小 Agent')`, '进入阶段 1');
s = await snap();
check('阶段 1 解锁：显示 7 个任务', s.units.length === 7 && s.units.every((u) => u.stage === '1'), String(s.units.length));
check('阶段 1：试炼按钮禁用（还差 7 个任务）', s.trialBtnDisabled === true && s.trialCardText.includes('还差 7 个任务才能开始'));
await shot('13-stage1');
// 在阶段 1 完成一个任务（验证按阶段配置生效），但不触发挑战
await ev(`document.querySelector('.unit-check[data-unit="1.1"]').click()`);
await waitFor(`!!document.querySelector('.verify-modal')`, '阶段 1 任务验证弹窗');
await answerVerify('1', '1.1', goodAnswer('1', '1.1'));
await waitFor(`!document.querySelector('.verify-modal')`, '1.1 验证关闭');
await waitFor(`document.querySelector('.unit-check[data-unit="1.1"]')?.getAttribute('aria-pressed') === 'true'`, '1.1 完成');
await sleep(200);
s = await snap();
st = state();
check('阶段 1：1.1 验证通过并写入证据', s.evidence.some((e) => e.includes('验证')) && !!st.stages['1'].units['1.1'].evidence);
check('阶段 1：未到门槛 3，不产生新解锁', JSON.stringify((st.thresholdFired['1'] || []).slice().sort((a, b) => a - b)) === '[]', JSON.stringify(st.thresholdFired['1']));
check('阶段 1：挑战仍只有已完成的 1 条', st.challenges.length === 1);

/* ---------- 7. 设置页与重看引导 ---------- */
await nav('settings');
await waitFor(`document.querySelector('.page-title')?.textContent.trim() === '设置'`, '设置页');
s = await snap();
check('设置：移除旧的通知/自动触发控件', s.settings.oldNotificationControls === 0, String(s.settings.oldNotificationControls));
check('设置：有「怎么用北辰」卡片和重看引导按钮', s.settings.helpCard === true);
check('设置：有版本与更新卡片、演示模式提示', s.settings.updateCard === true && s.settings.mockCallout === true);
check('设置：不再出现「通知」「自动弹」等文案', !/通知|自动弹/.test(s.body));
await shot('14-settings');
await ev(`document.querySelector('[data-action="show-onboarding"]').click()`);
await waitFor(`!!document.querySelector('.onboarding-modal')`, '重看引导');
check('设置：重看引导打开第 1 步', (await snap()).onbTag.includes('01 / 04'));
await ev(`document.querySelector('.onboarding-modal [data-action="onboarding-skip"]').click()`);
await waitFor(`!document.querySelector('.onboarding-modal')`, '跳过引导关闭');
check('引导：跳过也写入 localStorage', await ev(`localStorage.getItem('polaris.onboarding.v1') === 'done'`));

/* ---------- 8. 持久化与数据完整性 ---------- */
st = state();
check('持久化：state version=2，无旧通知设置', st.version === 2 && !('notificationsEnabled' in st.settings) && !('muteDate' in st.settings));
check('持久化：阶段 0 三个任务均有 evidence', ['0.1', '0.2', '0.3'].every((id) => st.stages['0'].units[id].doneAt && st.stages['0'].units[id].evidence && st.stages['0'].units[id].evidence.answer && typeof st.stages['0'].units[id].evidence.score === 'number'));
check('持久化：试炼 ledger 1 条，挑战 1 条，无 scheduled/notified', st.ledger.length === 1 && st.challenges.length === 1 && st.challenges[0].status === 'submitted');
check('持久化：不保存明文 API Key', !JSON.stringify(st.settings).includes('sk-'));
check('页面无未捕获异常', pageErrors.length === 0, pageErrors.join(' | '));

/* ---------- 汇总 ---------- */
const failed = checks.filter((c) => !c.ok);
console.log(`\n=== E2E 汇总：${checks.length - failed.length}/${checks.length} 通过 ===`);
if (failed.length) {
  console.log('失败项：');
  failed.forEach((f) => console.log(' - ' + f.name));
}
ws.close();
process.exit(failed.length ? 1 : 0);
