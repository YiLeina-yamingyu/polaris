'use strict';

const MAX_TRIAL_ANSWERS = 6;
const ROUND_NAMES = ['复述', '追问', '迁移'];

function aiError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function toStringArray(value, max = 8) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v == null ? '' : v).trim()).filter(Boolean).slice(0, max);
}

function parseJsonLoose(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('empty model output');
  let t = text.trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(t);
  } catch (_) { /* fall through */ }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(t.slice(start, end + 1));
  }
  throw new Error('no JSON object in model output');
}

function clampRound(value, fallback) {
  const n = Number(value);
  if (!Number.isInteger(n)) return fallback;
  return Math.max(1, Math.min(3, n));
}

function examinerSystemPrompt(stage, session, forceVerdict) {
  const trial = stage.trial;
  const units = stage.units.map((u) => `- ${u.id} ${u.title}：学的是「${u.learn}」；学完应能做到「${u.can}」`).join('\n');
  const keyPoints = trial.keyPoints.map((k, i) => `${i + 1}. ${k}`).join('\n');
  const round = clampRound(session.round, 1);
  const answered = session.userAnswers;
  const forceNote = forceVerdict
    ? '\n【注意】学生已经用完 6 个回答，必须立刻输出 verdict，不要再提问。'
    : '';
  return `你是「北辰」的口试考官「深鲸」。你的任务是用三轮口试判断学生是否真的掌握了本阶段内容，并给出具体缺口。语气直接、简短、像一位认真的老师：不客套，不浮夸，不轻易放水，也不故意为难。

【考试范围】${stage.code} · ${stage.title}
阶段目标：${stage.goal}
学习单元：
${units}

【试炼规则（固定三轮）】
- 第一轮 · 复述：用对话开头的问题，让学生合上资料讲清整体流程或核心概念。
- 第二轮 · 追问：从「前提、为什么、改一个条件会怎样」的角度追问，优先追问学生答案里没有覆盖的关键点。出题依据见下方「试炼设计」中的追问，不要逐条念，一次只挑最值得问的一个。
- 第三轮 · 迁移：把「试炼设计」里的迁移题交给学生，让学生把知识用到新场景；学生作答后，最多再追问 1 次就必须结束。

【试炼设计】
${trial.brief}

【过关标准】关键点基本答到，并且能讲清「为什么」才算过；只背结论、答不出所以然不算过。
【判断依据（关键点）】
${keyPoints}
${trial.passRule ? `补充：${trial.passRule}` : ''}

【输出格式】只输出一个 JSON 对象，不要 markdown 代码块，不要任何额外文字：
问问题时：{"action":"ask","round":1,"message":"一句简短反馈＋下一个问题"}
结束时：{"action":"verdict","passed":true或false,"message":"2–3 句总评：点出具体缺口与下一步","strengths":["学生答得好的点"],"gaps":["缺口，具体到回看哪个单元、补什么"]}

【硬性规则】
- 一次只问一个问题；问问题时先给 1 句简短反馈（对 / 哪里不对 / 还缺什么），再给问题，但不要直接给出完整答案。
- 每轮最多问 2 个问题（含追问），总共最多 6 个学生回答。不能让学生一直答下去。
- 在不通过时，gaps 必须具体可执行（例如「回看 1.4：工具报错为什么也要作为结果回填」），不能只写「理解不深」。
- 不要要求学生回答超出本阶段材料的内容；学生答偏时把问题拉回来。
- 不要替学生答题，也不要因为学生答得多就放水。

【当前状态】第 ${round} 轮 / 共 3 轮（${ROUND_NAMES[round - 1]}）；学生已回答 ${answered} 次（上限 ${MAX_TRIAL_ANSWERS} 次）。${forceNote}`;
}

function gradeSystemPrompt(challenge, answer) {
  const questions = (challenge.questions || []).map((q, i) => `${i + 1}. ${q}`).join('\n');
  const points = challenge.keyPoints.map((k, i) => `${i + 1}. ${k}`).join('\n');
  return `你是「北辰」的限时挑战评分员。请按题目与评分要点判断学生答案，不要求逐字一致，只看意思是否到位、因果是否讲清。

【题目】
${challenge.scenario}
${questions}

【评分要点】
${points}

【学生答案】
${answer}

【判分口径】
- pass：关键要点基本覆盖，能讲清为什么或职责边界；表述不同但意思对，算过。
- partial：有正确方向，但漏了关键点或因果说不清。
- fail：核心概念错误，或基本没答到。
- 不要因为写得多而加分；不要要求超出评分要点的内容。

【输出格式】只输出一个 JSON 对象，不要 markdown 代码块，不要额外文字：
{"verdict":"pass"|"partial"|"fail","score":0-100的整数,"feedback":"2–4 句中文反馈：先肯定答对的，再指出缺口，最后给一句怎么补","hit":["答到的要点"],"missed":["没答到的要点"]}`;
}

function normalizeAsk(parsed, fallbackRound) {
  const message = String(parsed.message == null ? '' : parsed.message).trim();
  if (!message) throw aiError('AI_BAD_RESPONSE', '考官这条回复没有内容，请再试一次。');
  return {
    action: 'ask',
    round: clampRound(parsed.round, fallbackRound),
    message
  };
}

function normalizeVerdict(parsed) {
  const passed = parsed.passed === true || parsed.passed === 'true' || parsed.passed === 1;
  const message = String(parsed.message == null ? '' : parsed.message).trim();
  return {
    action: 'verdict',
    passed,
    message: message || (passed ? '这轮过了。' : '还有缺口，回看一下材料再来。'),
    strengths: toStringArray(parsed.strengths, 6),
    gaps: toStringArray(parsed.gaps, 8)
  };
}

function normalizeGrade(parsed) {
  let verdict = String(parsed.verdict || '').trim().toLowerCase();
  if (verdict === 'passed' || verdict === '通过') verdict = 'pass';
  if (verdict === 'failed' || verdict === '没过') verdict = 'fail';
  if (!['pass', 'partial', 'fail'].includes(verdict)) verdict = 'fail';
  const score = Number(parsed.score);
  const hit = toStringArray(parsed.hit, 8);
  let missed = toStringArray(parsed.missed, 8);
  if (verdict !== 'pass' && missed.length === 0) missed = ['还有关键点没答到，回看一下解析。'];
  return {
    verdict,
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null,
    feedback: String(parsed.feedback == null ? '' : parsed.feedback).trim() || (verdict === 'pass' ? '关键点基本都答到了。' : '还有缺口，看看下面的要点。'),
    hit,
    missed
  };
}

function checkSystemPrompt(stage, unit, answer) {
  const check = unit.check || {};
  return `你是「北辰」的任务验证员。学生刚学完一项小任务，想把它标记为完成；你要用一句话的小验证判断他是不是真的懂了，而不是随手点完成。

【任务】${stage.code} · ${stage.title} / ${unit.id} ${unit.title}
【任务要求】${unit.learn}
【学完应该能】${unit.can}
【验证问题】${check.question || '用一两句话说说这个任务的关键点。'}
【参考要点】
${check.rubric || '（无）'}

【学生的回答】
${answer}

【判分口径】
- passed=true：回答用自己的话覆盖了至少 ${check.minHits || 2} 个关键点，能讲清为什么或怎么做；不要求逐字一致。
- passed=false：只复述名词、答非所问、明显漏掉关键点或只有一句空话。
- score 给 0–100 的整数；feedback 用 1–2 句中文说清楚过了没有、差在哪；不通过时给一点方向，但不要把标准答案整段念出来。
- 不要因为写得多就放水，也不要要求超出这个任务范围的内容。

【输出格式】只输出一个 JSON 对象，不要 markdown 代码块：
{"passed":true或false,"score":0-100的整数,"feedback":"1–2 句反馈","hit":["答到的要点"],"missed":["没答到的要点"]}`;
}

function normalizeCheck(parsed) {
  const passed = parsed.passed === true || parsed.passed === 'true' || parsed.passed === 1;
  const rawScore = Number(parsed.score);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : (passed ? 80 : 40);
  const hit = toStringArray(parsed.hit, 8);
  let missed = toStringArray(parsed.missed, 8);
  if (!passed && missed.length === 0) missed = ['按提示再补一句完整的话，然后重试。'];
  return {
    passed: passed && score >= 60,
    score,
    feedback: String(parsed.feedback == null ? '' : parsed.feedback).trim() || (passed ? '通过。这个任务算你真的做到了。' : '还没答到点子上，按提示再试一次。'),
    hit,
    missed
  };
}

function mockCheckAnswer(unit, answer) {
  const text = String(answer || '').trim();
  const check = unit.check || {};
  const keywords = (check.keywords || []).map((k) => String(k));
  const hit = keywords.filter((k) => text.toLowerCase().includes(k.toLowerCase()));
  const need = Math.max(1, Number(check.minHits) || 2);
  const enough = text.length >= 12 && hit.length >= need && !/不知道|不会|放弃/.test(text);
  const score = enough ? Math.min(100, 80 + Math.round(20 * (hit.length / Math.max(1, need)))) : Math.min(70, 30 + Math.round(40 * (hit.length / Math.max(1, need))));
  return {
    passed: enough,
    score,
    feedback: enough
      ? '关键点答到了，用自己的话讲清楚了。这个任务算完成。'
      : `还差一点：至少提到 ${need} 个关键点（现在提到 ${hit.length} 个）。按提示再试一次。`,
    hit,
    missed: keywords.filter((k) => !hit.includes(k))
  };
}

function mockExaminerReply(stage, session) {
  const n = session.userAnswers;
  if (stage.id === '0') {
    if (n <= 1) {
      return {
        action: 'ask',
        round: 1,
        message: '复述里的主线有了。追问一个：为什么 API Key 不该直接写进代码？venv 又是解决什么问题的？'
      };
    }
    if (n === 2) {
      return {
        action: 'ask',
        round: 2,
        message: '再往下：key 取到了但接口返回 401，先查什么？返回 200 但取字段时报 KeyError，又该先看什么？'
      };
    }
    if (n === 3) {
      return {
        action: 'ask',
        round: 2,
        message: '继续：如果没加载 .env、也没检查状态码，分别会在哪一步、以什么现象暴露出来？'
      };
    }
    if (n === 4) {
      return {
        action: 'ask',
        round: 3,
        message: '第三轮 · 迁移：一段 10 行的 API 调用脚本里藏着「没加载 .env」和「没检查状态码」两个坑。说说你会按什么顺序定位并改掉它们。'
      };
    }
  }
  if (n <= 1) {
    return {
      action: 'ask',
      round: 1,
      message: '复述里的主线有了。追问一个：模型决定调用工具之后，真正执行函数的是谁？模型能看到你的函数代码吗？'
    };
  }
  if (n === 2) {
    return {
      action: 'ask',
      round: 2,
      message: '再往下想一步：工具函数抛了异常，如果 Harness 什么都不回填，模型接下来会怎么答？为什么？'
    };
  }
  if (n === 3) {
    return {
      action: 'ask',
      round: 2,
      message: '那 State 里现在多了哪几条消息？两次独立 invoke 之间，这些消息会自己保留下来吗？'
    };
  }
  if (n === 4) {
    return {
      action: 'ask',
      round: 3,
      message: '第三轮 · 迁移：用户要「查一下订单 A123 到哪了，最后返回 {status, eta, reply}」，Agent 已有 query_order 工具。请把这四件事分给 System Prompt / 工具 / Structured Output / State，并说哪一步最容易先出问题。'
    };
  }
  const joined = session.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const passed = joined.length >= 24 && !/不知道|不会|放弃/.test(joined) && (stage.id !== '1' || /订单|工具|State|schema|结构化|System Prompt/i.test(joined));
  return {
    action: 'verdict',
    passed,
    message: passed
      ? '三轮都答下来了，关键点基本到位，也能讲清为什么。可以进入下一阶段。'
      : '主流程能说个大概，但几个「为什么」还没讲清。回看对应单元，再约一次。',
    strengths: passed ? ['能讲清执行循环与职责边界'] : ['能说出执行循环的基本顺序'],
    gaps: passed ? [] : ['回看本阶段的关键点，逐个用自己的话讲一遍为什么', '迁移题要能说出你的判断顺序']
  };
}

function mockGrade(challenge, answer) {
  const text = String(answer || '').trim();
  if (/不知道|不会|放弃/.test(text) || text.length < 12) {
    return {
      verdict: 'fail',
      score: 28,
      feedback: '基本没有答到要点。先看解析，把关键链路和排查顺序理一遍。',
      hit: [],
      missed: challenge.keyPoints.slice(0, 3)
    };
  }
  if (text.length < 50) {
    return {
      verdict: 'partial',
      score: 62,
      feedback: '方向是对的，但关键点还没展开。补上「为什么」和验证方法。',
      hit: challenge.keyPoints.slice(0, 1),
      missed: challenge.keyPoints.slice(1, 3)
    };
  }
  return {
    verdict: 'pass',
    score: 86,
    feedback: '关键点基本都答到了，因果也能连起来。可以看看解析对照一下。',
    hit: challenge.keyPoints.slice(0, 3),
    missed: []
  };
}

function createAI(options) {
  const getConfig = options.getConfig;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const mode = options.mode || 'real';

  async function callJson({ messages, temperature, maxTokens }) {
    const cfg = getConfig() || {};
    const apiKey = String(cfg.apiKey || '').trim();
    const model = String(cfg.model || 'deepseek-chat').trim() || 'deepseek-chat';
    const base = String(cfg.baseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
    if (!apiKey) {
      throw aiError('NO_API_KEY', '还没配置模型 API Key。打开「设置」填一个，或设置环境变量 DEEPSEEK_API_KEY。');
    }
    const url = `${base}/chat/completions`;
    const timeoutSignal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(90000)
      : undefined;

    async function post(withFormat) {
      const body = {
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false
      };
      if (withFormat) body.response_format = { type: 'json_object' };
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify(body),
          signal: timeoutSignal
        });
      } catch (err) {
        if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw aiError('AI_TIMEOUT', '模型响应超时了，稍后再试一次。');
        }
        throw aiError('AI_NETWORK', '连不上模型 API。检查网络或设置里的 Base URL，然后重试。');
      }
      return res;
    }

    let res = await post(true);
    if (res.status === 400) {
      // Some OpenAI-compatible gateways do not support response_format. Retry once without it.
      res = await post(false);
    }
    if (!res.ok) {
      let raw = '';
      try { raw = await res.text(); } catch (_) { /* ignore */ }
      let detail = raw.slice(0, 300);
      try {
        const j = JSON.parse(raw);
        detail = (j && j.error && (j.error.message || j.error)) || (j && j.message) || detail;
      } catch (_) { /* ignore */ }
      const msg = String(detail || '').trim();
      if (res.status === 401 || res.status === 403) {
        throw aiError('AI_AUTH', '模型 API 返回 401/403：API Key 不对、过期或没有权限，去设置里检查一下。');
      }
      if (res.status === 402) throw aiError('AI_QUOTA', '模型 API 返回 402：账户余额不足。');
      if (res.status === 429) throw aiError('AI_RATE', '模型 API 返回 429：请求太频繁或额度受限，等一会儿再试。');
      throw aiError('AI_HTTP', `模型 API 返回 ${res.status}${msg ? `：${msg.slice(0, 160)}` : ''}`);
    }
    let data;
    try {
      data = await res.json();
    } catch (_) {
      throw aiError('AI_BAD_RESPONSE', '模型返回的不是合法 JSON 响应。');
    }
    let content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (Array.isArray(content)) {
      content = content.map((part) => (typeof part === 'string' ? part : (part && part.text) || '')).join('');
    }
    if (typeof content !== 'string' || !content.trim()) throw aiError('AI_BAD_RESPONSE', '模型这次没有返回内容，请再试一次。');
    try {
      return parseJsonLoose(content);
    } catch (_) {
      throw aiError('AI_BAD_RESPONSE', '模型这次没有按格式返回，请再试一次。');
    }
  }

  return {
    mode,
    async examinerReply({ stage, session, forceVerdict }) {
      if (mode === 'mock') {
        if (session.userAnswers >= MAX_TRIAL_ANSWERS || forceVerdict) {
          return mockExaminerReply(stage, { ...session, userAnswers: Math.max(session.userAnswers, 5) });
        }
        return mockExaminerReply(stage, session);
      }
      const system = examinerSystemPrompt(stage, session, forceVerdict);
      const messages = [{ role: 'system', content: system }, ...session.messages.map((m) => ({ role: m.role, content: m.content }))];
      if (forceVerdict) {
        messages.push({
          role: 'user',
          content: '（系统提示：学生已经用完 6 个回答，现在必须输出 action 为 verdict 的 JSON，不要再提问。）'
        });
      }
      let parsed = await callJson({ messages, temperature: 0.4, maxTokens: 650 });
      let action = String(parsed.action || '').toLowerCase();
      if (forceVerdict && action !== 'verdict') {
        const retryMessages = [
          ...messages,
          { role: 'user', content: '（系统提示：这是最后机会。不要提问，立刻只输出 {"action":"verdict","passed":...,"message":"...","strengths":[...],"gaps":[...]}）' }
        ];
        parsed = await callJson({ messages: retryMessages, temperature: 0.2, maxTokens: 500 });
        action = String(parsed.action || '').toLowerCase();
        if (action !== 'verdict') throw aiError('AI_BAD_RESPONSE', '考官这次没有给出结论，请再组织一下答案发一次。');
      }
      if (action === 'verdict') return normalizeVerdict(parsed);
      if (action === 'ask') return normalizeAsk(parsed, session.round || 1);
      throw aiError('AI_BAD_RESPONSE', '考官这次的返回格式不对，请再试一次。');
    },
    async gradeAnswer({ challenge, answer }) {
      if (mode === 'mock') return mockGrade(challenge, answer);
      const messages = [
        { role: 'system', content: gradeSystemPrompt(challenge, String(answer || '').trim()) }
      ];
      const parsed = await callJson({ messages, temperature: 0.2, maxTokens: 700 });
      return normalizeGrade(parsed);
    },
    async checkUnit({ stage, unit, answer }) {
      if (mode === 'mock') return mockCheckAnswer(unit, answer);
      const messages = [
        { role: 'system', content: checkSystemPrompt(stage, unit, String(answer || '').trim()) }
      ];
      const parsed = await callJson({ messages, temperature: 0.2, maxTokens: 420 });
      return normalizeCheck(parsed);
    }
  };
}

module.exports = {
  createAI,
  MAX_TRIAL_ANSWERS,
  ROUND_NAMES,
  parseJsonLoose,
  aiError,
  normalizeCheck,
  mockCheckAnswer
};
