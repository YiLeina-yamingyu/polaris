'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const content = require('../src/shared/content.js');
const { createAI, parseJsonLoose } = require('../src/main/ai.js');

const stage0 = content.stages.find((s) => s.id === '0');
const stage1 = content.stages.find((s) => s.id === '1');
const challenge0 = content.challenges.find((c) => c.id === 'C0-1');

test('parseJsonLoose accepts plain, fenced and embedded JSON', () => {
  assert.deepEqual(parseJsonLoose('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('```json\n{"a":{"b":2}}\n```'), { a: { b: 2 } });
  assert.deepEqual(parseJsonLoose('他说：{"action":"ask","message":"为什么？"} 完毕'), {
    action: 'ask',
    message: '为什么？'
  });
  assert.throws(() => parseJsonLoose('not json at all'));
});

test('mock examiner uses stage-specific prompts and a length gate', async () => {
  const ai = createAI({ mode: 'mock', getConfig: () => ({}) });
  const base = { messages: [{ role: 'assistant', content: '开场' }], round: 1, userAnswers: 0 };

  const ask0 = await ai.examinerReply({ stage: stage0, session: base });
  assert.equal(ask0.action, 'ask');
  assert.equal(ask0.round, 1);
  assert.match(ask0.message, /Key|venv/);

  const ask1 = await ai.examinerReply({ stage: stage1, session: { ...base, messages: [...base.messages, { role: 'user', content: '回答' }], userAnswers: 2 } });
  assert.equal(ask1.action, 'ask');
  assert.match(ask1.message, /Harness|异常|回填/);

  const longAnswer = '我把环境变量、请求链路和状态码排查顺序都按因果讲清楚了，也能迁移到新脚本里。';
  const verdict = await ai.examinerReply({
    stage: stage0,
    session: { round: 3, userAnswers: 5, messages: [{ role: 'assistant', content: '开场' }, { role: 'user', content: longAnswer }] }
  });
  assert.equal(verdict.action, 'verdict');
  assert.equal(verdict.passed, true);
  assert.ok(verdict.message.length > 5);

  const failed = await ai.examinerReply({
    stage: stage0,
    session: { round: 3, userAnswers: 5, messages: [{ role: 'assistant', content: '开场' }, { role: 'user', content: '不知道' }] }
  });
  assert.equal(failed.action, 'verdict');
  assert.equal(failed.passed, false);
  assert.ok(failed.gaps.length > 0);
});

test('mock grade maps short / forbidden / long answers to fail / partial / pass', async () => {
  const ai = createAI({ mode: 'mock', getConfig: () => ({}) });

  const fail = await ai.gradeAnswer({ challenge: challenge0, answer: '不知道' });
  assert.equal(fail.verdict, 'fail');
  assert.equal(fail.score, 28);

  const partial = await ai.gradeAnswer({ challenge: challenge0, answer: '这是一段超过十二个字但还不够五十个字的回答' });
  assert.equal(partial.verdict, 'partial');
  assert.equal(partial.score, 62);

  const pass = await ai.gradeAnswer({ challenge: challenge0, answer: '先看环境变量是否真的加载；再打印状态码，401 查 key；返回 200 后先打印响应体再看字段结构。' });
  assert.equal(pass.verdict, 'pass');
  assert.equal(pass.score, 86);
  assert.ok(pass.hit.length > 0);
});

test('mock checkUnit requires a real explanation with enough key points', async () => {
  const ai = createAI({ mode: 'mock', getConfig: () => ({}) });
  const stage = stage0;
  const unit = stage.units.find((u) => u.id === '0.1');

  const short = await ai.checkUnit({ stage, unit, answer: '不知道' });
  assert.equal(short.passed, false);
  assert.equal(short.score, 30);
  assert.ok(short.missed.length > 0);

  const vague = await ai.checkUnit({ stage, unit, answer: '这是一个足够长但完全没有讲到关键点的回答。' });
  assert.equal(vague.passed, false);
  assert.ok(vague.missed.includes('venv'));

  const good = await ai.checkUnit({
    stage,
    unit,
    answer: 'venv 是虚拟环境，用来隔离每个项目用的 Python 解释器，再用 pip 把依赖装进这个环境里。'
  });
  assert.equal(good.passed, true);
  assert.ok(good.score >= 80);
  assert.ok(good.hit.includes('venv'));
  assert.ok(good.feedback.length > 5);
});

test('real mode posts an OpenAI-compatible JSON request', async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) });
    return {
      status: 200,
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"action":"ask","round":2,"message":"为什么？"}' } }] })
    };
  };
  const ai = createAI({
    mode: 'real',
    fetchImpl,
    getConfig: () => ({ apiKey: 'sk-test', model: 'deepseek-chat', baseUrl: 'https://api.example.test/v1/' })
  });

  const res = await ai.examinerReply({
    stage: stage0,
    session: { round: 1, userAnswers: 1, messages: [{ role: 'assistant', content: '开场' }, { role: 'user', content: '回答' }] }
  });
  assert.equal(res.action, 'ask');
  assert.equal(res.round, 2);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.example.test/v1/chat/completions');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer sk-test');
  assert.deepEqual(requests[0].body.response_format, { type: 'json_object' });
  assert.equal(requests[0].body.stream, false);
  assert.equal(requests[0].body.model, 'deepseek-chat');
});

test('real mode reports missing key and auth errors without leaking the key', async () => {
  const missing = createAI({ mode: 'real', getConfig: () => ({}), fetchImpl: async () => { throw new Error('must not fetch'); } });
  await assert.rejects(
    () => missing.gradeAnswer({ challenge: challenge0, answer: '一段回答' }),
    (err) => err.code === 'NO_API_KEY'
  );

  const denied = createAI({
    mode: 'real',
    getConfig: () => ({ apiKey: 'sk-secret-value', baseUrl: 'https://api.example.test' }),
    fetchImpl: async () => ({ status: 401, ok: false, text: async () => 'unauthorized' })
  });
  await assert.rejects(
    () => denied.gradeAnswer({ challenge: challenge0, answer: '一段回答' }),
    (err) => err.code === 'AI_AUTH' && !String(err.message).includes('sk-secret-value')
  );
});
