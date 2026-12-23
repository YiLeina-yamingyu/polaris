(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TQ_CONTENT = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const stages = [
    {
      id: '0',
      code: '阶段 0',
      title: '开机',
      subtitle: '轻量热身',
      goal: '从 0 到「环境能跑、能调一次大模型 API、能看懂报错」。',
      materials: [
        { label: 'Python 官方中文教程', url: 'https://docs.python.org/zh-cn/3/tutorial/index.html' },
        { label: '所用模型厂商的 API 文档', url: 'https://api-docs.deepseek.com/zh-cn/' },
        { label: '任务书第 1 节的环境部分', url: '' }
      ],
      units: [
        {
          id: '0.1',
          title: '环境与终端',
          learn: '安装 Python、VS Code/Cursor、终端；venv 与 pip；运行 .py；读 traceback 最后一行',
          can: '建 venv、装包、跑脚本；说清 ModuleNotFoundError / NameError 从哪来',
          check: {
            question: '不打开电脑，口述一下：运行脚本报 `ModuleNotFoundError: No module named \'requests\'`，你会怎么排查？至少说两步，并说说 venv 在这里起什么作用。',
            rubric: '能说出至少两种可能（没装包、用错解释器/venv），给出验证方式（pip list、which/where python、重新安装），并知道 venv 用来隔离依赖。',
            keywords: ['venv', '解释器', 'pip'],
            minHits: 2
          }
        },
        {
          id: '0.2',
          title: 'Python 最小必要',
          learn: '变量与类型、字符串、list/dict、函数、import、if/for、try/except、f-string',
          can: '读懂 20–30 行脚本；改一个 dict 字段、包一个 try；能按报错定位到行',
          check: {
            question: '一个 20 行的脚本读取 dict 字段并用 int() 转换，运行时抛了 `KeyError` 或 `ValueError`。你会怎么定位到出错行？怎么用 try/except 兜住并让报错告诉你哪个字段有问题？',
            rubric: '能用 traceback 定位到最后一行；知道 KeyError 查键是否存在、ValueError 查输入能否转成 int；try/except 能指出字段名、给出可读提示或默认值。',
            keywords: ['KeyError', 'try', '字段'],
            minHits: 2
          }
        },
        {
          id: '0.3',
          title: '第一次 API 调用',
          learn: 'HTTP 请求/响应；200 / 401 / 429 / 5xx 分别先查什么；API key 放 .env；JSON 字段；用 Python 发一次聊天请求',
          can: '调通一次模型 API，打印回复文本；知道 401 和 429 分别先查什么',
          check: {
            question: '脚本调用模型 API 时，一次返回 401，一次返回 429。分别先查什么？另外，为什么 API key 要放在 `.env` 或环境变量里，而不是写死在代码里？',
            rubric: '401 先查 key 是否正确/过期与认证头；429 先查限流/额度并稍后重试；能说出 key 不进代码库、方便轮换、避免泄露。',
            keywords: ['401', '429', 'key'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [1, 2],
      challengePool: ['C0-1', 'C0-2'],
      trial: {
        title: '阶段 0 试炼',
        durationHint: '约 8–10 分钟',
        opening: '第一轮 · 复述：从你点 Run 到屏幕打印出模型回复，中间发生了什么？key 从哪来、请求去了哪、回来的 JSON 里你要取哪个字段？',
        brief: '第一轮复述题：从点 Run 到屏幕打印出回复，中间发生了什么？key 从哪来、请求去了哪、回来的 JSON 里要取哪个字段？\n第二轮追问（根据回答追 2–4 层）：为什么要用 venv？为什么 key 不能直接写在代码里？`KeyError: \'LLM_API_KEY\'` 和 401 分别先查什么？返回 200 但取字段报 KeyError 又该先看什么？\n第三轮迁移：现场给一段 10 行左右的 API 调用脚本（含 2 个坑：没加载 `.env`、没检查状态码），考生要边改边讲。\n过关标准：能解释环境变量、状态码、响应体的关系；改对两处坑；能讲清每一步「为什么」。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          'venv 是隔离依赖的环境；key 应放在环境变量或 .env 里，不能直接写进代码',
          '请求链路：Python 代码 → HTTP → 模型 API → 返回 JSON → 取字段；取字段前应先看状态码',
          '常见报错排查顺序：ModuleNotFoundError 先看解释器/venv 与包；NameError 看变量是否定义或拼错；KeyError 看键是否存在、.env 是否真的加载；401 先查 key 与认证头；429 先看限流/额度；200 但 KeyError 先打印响应体看结构',
          '迁移题：能找出「没加载 .env」和「没检查状态码」两处坑并改对，能讲清为什么'
        ],
        passRule: '关键点基本答到并能讲清「为什么」；只会背结论不算过，概念性缺口或迁移题改不出要回看。',
        ledgerTitle: '独立调通一次大模型 API',
        ledger: '能独立搭好 Python 环境并用代码调通一次大模型 API；能按「环境变量 → 状态码 → 响应结构」定位基础错误。'
      }
    },
    {
      id: '1',
      code: '阶段 1',
      title: '最小 Agent',
      subtitle: 'create_agent 起步',
      goal: '能独立跑通一个带工具、带结构化输出的 create_agent，并能用大白话讲清执行循环。',
      materials: [
        { label: '任务书第 1 节（1）、第 2 节（5）的配置部分', url: '' },
        { label: 'LangChain Agents 官方文档', url: 'https://docs.langchain.com/oss/python/langchain/agents' },
        { label: 'Models', url: 'https://docs.langchain.com/oss/python/langchain/models' },
        { label: 'Tools', url: 'https://docs.langchain.com/oss/python/langchain/tools' },
        { label: 'Structured Output', url: 'https://docs.langchain.com/oss/python/langchain/structured-output' },
        { label: 'Streaming', url: 'https://docs.langchain.com/oss/python/langchain/streaming' }
      ],
      units: [
        {
          id: '1.1',
          title: 'Agent 与 Agent Harness',
          learn: 'LLM、Agent、Agent Harness 的分工；执行循环：输入 → 模型 → 若有 tool_calls 由 Harness 执行 → 结果回填 → 再问模型 → 结束或到上限',
          can: '合上资料把循环画出来；说清「谁决定、谁执行、什么时候停」',
          check: {
            question: '合上资料，用 60 秒讲清 Agent 的执行循环：用户输入后经过哪些角色？模型说想调用工具后，谁去执行？循环什么时候停？',
            rubric: '模型决定是否调用工具；Harness 执行工具并把结果回填；再问模型；直到没有 tool_calls 或达到步数上限。',
            keywords: ['Harness', '模型', '上限'],
            minHits: 2
          }
        },
        {
          id: '1.2',
          title: '模型接入',
          learn: '环境变量与 key；创建模型对象；system / user / assistant 三种消息；单轮调用',
          can: '跑通一次对话；看懂返回的消息对象',
          check: {
            question: '写一个最小对话调用时：环境变量里的 key 怎么进代码？system / user / assistant 三种消息各自是什么角色？调用一次后，返回对象里从哪里拿回复文本？',
            rubric: '用 os.environ/getenv 读取；三种角色含义正确；从返回的 choices[0].message.content 或等价的消息对象读取回复文本。',
            keywords: ['system', 'assistant', '消息'],
            minHits: 2
          }
        },
        {
          id: '1.3',
          title: 'create_agent 最小闭环',
          learn: 'model、tools、system_prompt 三件套；先无工具再有工具；最小 System Prompt',
          can: '从零跑通一个能聊天、能调工具的 Agent',
          check: {
            question: '从零搭一个 create_agent 最小闭环，需要哪三样东西？为什么建议先跑无工具版，再加工具？最小 System Prompt 里要写清什么？',
            rubric: 'model、tools、system_prompt；先确认模型能对话再加工具，避免一次排查多个变量；prompt 写清身份、任务和边界。',
            keywords: ['model', 'tools', 'system_prompt'],
            minHits: 2
          }
        },
        {
          id: '1.4',
          title: '工具调用机制',
          learn: '工具的 name / description / 参数说明；tool_calls 只是「模型说它想调」；Harness 执行并回填结果；工具报错会怎样',
          can: '追踪一次完整工具调用；说清模型看不到也执行不了你的函数',
          check: {
            question: '模型返回了 tool_calls。它是工具结果吗？谁真正执行函数、结果怎么回到模型？如果工具函数抛错，应该怎么处理？',
            rubric: 'tool_calls 只是调用意图；Harness 执行并把结果作为 tool 消息回填；工具报错也要作为可读结果返回，不能悄悄吞掉。',
            keywords: ['tool_calls', 'Harness', '回填'],
            minHits: 2
          }
        },
        {
          id: '1.5',
          title: '结构化输出',
          learn: '为什么需要 schema / Pydantic 校验；校验失败会怎样；结构化输出与工具调用的区别',
          can: '让最终输出稳定成字段；说清「请只返回 JSON」为什么不是保证',
          check: {
            question: '为什么让模型「请只返回 JSON」不算保证？Structured Output 加 schema 校验解决什么问题？校验失败时你打算怎么办？它和工具调用分别解决什么？',
            rubric: '自然语言约束不保证格式；schema 校验保证结构，失败可重试或报错；工具调用负责调用外部能力。',
            keywords: ['schema', '校验', '工具'],
            minHits: 2
          }
        },
        {
          id: '1.6',
          title: 'State、多轮与流式',
          learn: 'messages 是 State 的核心；一次运行内的多轮；两次独立调用之间没有共享状态；流式事件与最终消息的关系',
          can: '解释「第二次调用为什么忘了」；说出流式与最终结果怎么对齐',
          check: {
            question: '为什么两次独立的 invoke 之间，第二句问「我叫什么」它不记得？一次运行内多轮靠什么累积？流式打印与最终消息是什么关系？',
            rubric: 'messages/State 只在一次运行内累积；跨调用要显式传历史或持久化；流式是事件流，最终以完整 State/消息为准。',
            keywords: ['messages', 'State', '流式'],
            minHits: 2
          }
        },
        {
          id: '1.7',
          title: '最小模块化',
          learn: '把 model / prompt / tools / agent 拆到不同文件；模型名、key 走环境变量',
          can: '把 1.3 的玩具拆成 4 个文件后仍能跑；不把配置写死在逻辑里',
          check: {
            question: '把 1.3 的玩具拆成 model / prompt / tools / agent 四个文件：哪些东西不该写死在逻辑里？怎么组织配置？拆完如何确认它还能跑？',
            rubric: '模型名、key、baseUrl 等配置走环境变量或配置文件；模块各司其职；拆完跑一遍回归用例，确认行为没变。',
            keywords: ['环境变量', '配置', '文件'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [3, 5],
      challengePool: ['C1-1', 'C1-2', 'C1-3', 'C1-4'],
      trial: {
        title: '阶段 1 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：合上资料，用 1 分钟讲清：用户输入进去后，经过哪些角色、工具在哪一步被谁执行、什么时候停。',
        brief: '第一轮复述：用户输入进去后，经过哪些角色、工具在哪一步被谁执行、什么时候停？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. 模型返回 tool_calls 后，谁去执行函数？模型看得到函数代码吗？\n2. 工具结果以什么形式回到模型？State 里多了哪些消息？\n3. Structured Output 和工具调用分别在解决什么？两者同时存在时会不会打架？\n4. 两次独立 invoke 之间，为什么第二句「我叫什么」它不记得？阶段 1 内怎么临时解决？\n5. 流式打印出来的是哪一层的东西？为什么最终 State 和屏幕上的字可能对不齐？\n第三轮迁移：新场景「帮我看看订单 A123 到哪了，我急着用。最后要返回 {status, eta, reply}。」Agent 已有 query_order 工具。请把需求分给 System Prompt / 工具 / Structured Output / State，并说出哪一步最容易先出问题。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          '循环顺序与角色正确：模型决定是否调用工具，Harness 执行工具，结果回填后再问模型，直到没有 tool_calls 或达到上限',
          'tool_calls 是调用意图，不是工具结果；模型看不到也执行不了你的函数；工具报错也应作为结果回到模型',
          'State / messages 的边界：一次运行内累积（user、assistant、tool 消息），跨运行不自动保留',
          'Structured Output 解决最终输出格式稳定性（schema 校验），工具调用解决「调用外部能力」；两者可能互相干扰，要注意',
          '流式输出与最终消息要能对齐，知道以最终 State/消息为准；流式打印只是事件流的一部分',
          '能给出新场景的组件分配：System Prompt 定行为与不编造、工具查订单、结构化输出约束 status/eta/reply、State 保存本轮消息；能指出一个合理风险（如工具超时/参数错误/字段校验失败）'
        ],
        passRule: '关键点基本答到且能讲清为什么（如为什么必须回填、为什么跨调用不保留、为什么 prompt-only 不保证）；只会背名词不算过。',
        ledgerTitle: '跑通带工具与结构化输出的最小 Agent',
        ledger: '能用 create_agent 跑通一个带工具和结构化输出的最小 Agent；能解释执行循环与工具调用职责边界；能定位 State、多轮与流式输出的基本问题。'
      }
    },
    {
      id: '2',
      code: '阶段 2',
      title: 'Harness 骨架',
      subtitle: 'Middleware 与工具权限',
      goal: '看懂并搭起最小 Harness：Middleware 四个 hook、自研监控中间件、工具注册与权限第一版、可配置的模块结构。',
      topics: ['Middleware 四个 hook', '自研监控 / 上下文中间件', '工具权限第一版'],
      materials: [
        { label: 'Prebuilt middleware', url: 'https://docs.langchain.com/oss/python/langchain/middleware/built-in' },
        { label: 'Custom middleware', url: 'https://docs.langchain.com/oss/python/langchain/middleware/custom' },
        { label: 'Tools', url: 'https://docs.langchain.com/oss/python/langchain/tools' }
      ],
      units: [
        {
          id: '2.1',
          title: 'Middleware 与四个 hook',
          learn: 'Middleware 是夹在 Agent 循环里的可组合层；before_model / after_model（节点式）与 wrap_model_call / wrap_tool_call（包裹式）；request.override、handler 与 state 更新',
          can: '说出四个 hook 分别在什么时候运行；给一个需求选出该用哪个 hook；理解中间件列表的洋葱顺序',
          check: {
            question: '想统计「每次模型调用用了多久」并「在工具真正执行前拦截危险操作」，分别该挂在哪个 hook？wrap 系列和 before/after 系列有什么不同？',
            rubric: '统计时长用 wrap_model_call（包围整次调用），工具拦截用 wrap_tool_call；节点式在节点前后各跑一次，包裹式拿到 handler，可决定是否/如何调用，并可改请求与响应。',
            keywords: ['wrap_model_call', 'wrap_tool_call', 'handler'],
            minHits: 2
          }
        },
        {
          id: '2.2',
          title: '自研监控 Middleware',
          learn: '继承 AgentMiddleware 或用装饰器写中间件；记录模型调用次数、工具调用次数、耗时、异常、token 用量；after_model 读 response 的用量信息；wrap_tool_call 里 try/except/finally 计时并记录工具名与参数摘要',
          can: '写出一个最小耗时/异常监控中间件并挂到 create_agent(middleware=[...])；输出结构化日志且不泄露 key 与 PII',
          check: {
            question: '要实现监控中间件：模型调用次数和耗时在哪个 hook 记？工具失败在哪个 hook 能捕获？为什么不建议把完整 prompt、工具参数原样写进日志？',
            rubric: '模型调用用 wrap_model_call（或 before/after 组合）；工具失败用 wrap_tool_call 的 try/except/finally 捕获并累计失败数；完整 prompt/参数可能含密钥与隐私，应记录摘要、长度或截断并脱敏。',
            keywords: ['wrap_model_call', 'wrap_tool_call', '脱敏'],
            minHits: 2
          }
        },
        {
          id: '2.3',
          title: '工具注册与描述',
          learn: '用 @tool / 类型注解 + docstring 定义工具；name、description、参数 schema 决定模型会不会用、怎么传参；ToolRuntime 可读取 state / store / context；工具可返回文本或用 Command 更新 state；工具错误应显式返回给模型',
          can: '写一个参数清晰、描述到位的工具；说清 description 写不好会怎样；把工具异常变成模型可读的提示',
          check: {
            question: '模型总是调不对你的工具：description 和参数 schema 应该怎么写？工具内部抛异常时应该直接抛出，还是怎么处理？',
            rubric: 'description 写清用途、何时用/不用、参数含义与示例；参数用类型注解与字段描述约束；异常捕获后返回可读错误供模型修正，而不是静默吞掉或让整个运行崩掉。',
            keywords: ['description', 'schema', '错误'],
            minHits: 2
          }
        },
        {
          id: '2.4',
          title: '工具权限第一版',
          learn: '程序化工具权限：工具分级（只读 / 写 / 危险）、白名单、参数校验、路径与域名限制；在 wrap_tool_call 中统一检查；拒绝时返回原因而不是抛未处理异常；权限结果要可审计',
          can: '列一个工具权限矩阵；在工具执行前拦截不在白名单或越权路径的调用，并把「为什么拒绝」返回给模型',
          check: {
            question: '工具权限第一版可以做在哪一层？至少说三条检查规则，并说明被拒绝时为什么要把原因返回给模型。',
            rubric: '放在 wrap_tool_call、独立权限检查函数或工具包装层；规则包括工具白名单、只读与写区分、参数类型与范围、文件路径/域名限制；返回原因让模型能换方案或向用户说明，也便于审计。',
            keywords: ['白名单', 'wrap_tool_call', '参数'],
            minHits: 2
          }
        },
        {
          id: '2.5',
          title: '模块化架构与配置',
          learn: '把模型、Prompt、工具、Middleware、权限策略拆成模块；用 JSON / YAML 配置模型名、工具开关、系统提示词、中间件列表；启动时校验配置，密钥只从环境变量读取',
          can: '把阶段 1 的玩具升级成可配置的 Harness 目录；改 YAML 不改代码就能切换模型、开或关中间件',
          check: {
            question: '把 Harness 做成模块化 + JSON / YAML 配置：哪些东西应该放进配置文件？哪些绝不能明文放进去，放也要怎么处理？配置写错时你希望程序怎么表现？',
            rubric: '可配：模型名、工具开关或白名单、System Prompt、中间件列表、超时与重试等；密钥不能明文写（用环境变量或密钥管理）；启动时做 schema 校验并给出明确错误。',
            keywords: ['配置', '环境变量', '校验'],
            minHits: 2
          }
        },
        {
          id: '2.6',
          title: '中间件组合与运行轨迹',
          learn: 'create_agent(middleware=[...]) 的列表顺序决定嵌套顺序：before_model 按正序、after_model 按倒序，wrap 系列像洋葱一样层层包裹；用日志和状态记录每层输入输出摘要，出问题先定位是哪一层',
          can: '给定中间件列表推出执行顺序；看到一段执行记录能说出从外到内哪层先跑；用最小日志定位异常层',
          check: {
            question: 'middleware=[A, B] 时，before_model、after_model、wrap_model_call 的执行顺序分别是什么样？如果 A 的 after_model 把 state 改坏了，怎么定位？',
            rubric: 'before_model 先 A 后 B；after_model 先 B 后 A；wrap_model_call 是 A 包住 B（A 在外）；定位方法：每层前后记录摘要与层名，或逐层开关中间件二分排查。',
            keywords: ['顺序', '洋葱', '日志'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [2, 4],
      challengePool: ['C2-1', 'C2-2'],
      trial: {
        title: '阶段 2 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：给你一个需求「给 Agent 加监控 + 工具权限」。从 create_agent(middleware=[...]) 开始，你会放哪些中间件、每个用哪个 hook、执行顺序如何？',
        brief: '第一轮复述：给 Agent 加监控 + 工具权限，你会放哪些中间件、每个用哪个 hook、执行顺序如何？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. before_model 和 wrap_model_call 都能改请求，它们有什么区别？\n2. 统计工具耗时和失败数应该挂在哪个 hook？工具抛异常时怎么办？\n3. 工具权限为什么不能只写在 System Prompt 里？第一版至少要有哪些规则？\n4. JSON / YAML 配置里什么能放、什么不能放？配置写错时程序应该怎样？\n第三轮迁移：新工具 delete_file(path)、send_email(to, body) 要接进 Harness。请给出权限矩阵、check 放在哪里、每个工具拒绝时返回什么；并说明「删除前要人工确认」将来会接到哪个阶段。\n过关标准：能讲清四个 hook 与洋葱顺序、监控中间件的挂点、权限检查的落点与理由；能给出可用的配置边界。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          '四个 hook：before_model / after_model 在模型节点的前后，wrap_model_call / wrap_tool_call 包裹模型调用或工具调用，可通过 handler 控制是否继续',
          '中间件列表顺序影响嵌套：before_model 正序、after_model 倒序；用逐层日志或开关二分法定位问题',
          '监控中间件：wrap_model_call 记模型次数/耗时/token，wrap_tool_call 记工具次数/耗时/异常；日志要截断脱敏',
          '工具权限第一版：工具白名单、读写分级、参数与路径/域名校验；放在 wrap_tool_call 或统一检查层，拒绝原因返回给模型并审计',
          '模块化与配置：模型名、Prompt、工具、中间件列表可配置并做 schema 校验；密钥走环境变量，不写进配置',
          '迁移题能说清：delete_file/send_email 的风险分级、拒绝策略与返回内容，并知道人工确认属于阶段 5 的 HITL'
        ],
        passRule: '关键点基本答到并能讲清「为什么」（为什么选这个 hook、为什么权限不能只靠 prompt）；只会背四个名字不算过。',
        ledgerTitle: '搭起带监控与权限的最小 Harness',
        ledger: '能说清 Middleware 四个 hook 与执行顺序；能写出监控中间件和工具权限第一版；能用 JSON / YAML 配出可切换的 Harness。'
      }
    },
    {
      id: '3',
      code: '阶段 3',
      title: '上下文与执行环境',
      subtitle: '记得住，也要放得下',
      goal: '让 Agent 记得住、放得下、关得住：文件系统 / 后端、检查点、摘要、记忆与技能、受限执行环境。',
      topics: ['Filesystem / Backend', 'Checkpointer', 'Summarization', 'Memory / Skills', '受限执行环境'],
      materials: [
        { label: 'Deep Agents · Backends', url: 'https://docs.langchain.com/oss/python/deepagents/backends' },
        { label: 'Deep Agents · Memory', url: 'https://docs.langchain.com/oss/python/deepagents/memory' },
        { label: 'Deep Agents · Skills', url: 'https://docs.langchain.com/oss/python/deepagents/skills' },
        { label: 'Deep Agents · Context engineering', url: 'https://docs.langchain.com/oss/python/deepagents/context-engineering' }
      ],
      units: [
        {
          id: '3.1',
          title: 'FilesystemMiddleware 与 Backend',
          learn: 'FilesystemMiddleware 提供 ls / read_file / write_file / edit_file / glob / grep 等文件工具；backend 决定文件存在哪：内存 StateBackend、本地 FilesystemBackend、长期 StoreBackend 或 CompositeBackend 路由',
          can: '给 Agent 接一个工作空间；说清 backend 的边界（隔离目录、只读 / 可写）；不让 Agent 读写工作区之外的文件',
          check: {
            question: '用 FilesystemMiddleware 给 Agent 一个工作目录：backend 至少要限制什么？如果希望 /memories 走长期存储、/workspace 走本地磁盘，应该用什么 backend？',
            rubric: '根目录限制、路径规范化与防目录穿越、可读写策略、文件大小与忽略规则；用 CompositeBackend 把不同路径前缀路由到不同 backend（StoreBackend + FilesystemBackend）。',
            keywords: ['backend', '路径', 'CompositeBackend'],
            minHits: 2
          }
        },
        {
          id: '3.2',
          title: '受限执行环境',
          learn: '为什么模型生成的代码和命令不能在主进程直接 exec；隔离执行（容器、虚拟机或受限子进程，加上用户权限、超时、资源上限、网络限制）；最小权限与可销毁工作目录',
          can: '说出至少四条隔离要求；解释「在本地 subprocess 跑一下」相比容器差在哪',
          check: {
            question: 'Agent 要执行模型写出的 Python 代码，你会给它什么执行环境？至少列四个隔离维度，并说明为什么不能直接在主进程 exec。',
            rubric: '容器、沙箱或受限子进程；维度包括文件系统隔离、用户权限、网络、资源与超时、环境变量与密钥、可销毁工作目录；直接 exec 会共享权限和文件，错误或恶意代码可读写主机、读到密钥。',
            keywords: ['隔离', '容器', '超时'],
            minHits: 2
          }
        },
        {
          id: '3.3',
          title: 'Checkpointer 会话记忆',
          learn: 'create_agent 接入 checkpointer；thread_id 区分会话；每一步 state 被持久化，可暂停恢复或回看（HITL 的前置条件）；不同 thread 之间仍不共享记忆',
          can: '说清 Checkpointer 存什么、以什么为键、什么时候用；解释为什么它不能代替长期记忆',
          check: {
            question: '用户在同一个 thread_id 里聊了三轮，Agent 记得前面的话；换一个 thread_id 就不记得了。是谁做到的？如果想跨 thread 保留「用户偏好」，该用 Checkpointer 还是 Store？',
            rubric: 'Checkpointer 按 thread_id 保存图状态（messages 等）并在跨 invoke 时恢复；跨 thread 的长期偏好用 Store / Memory；Checkpointer 不是语义记忆，也不是长期知识库。',
            keywords: ['thread_id', 'Checkpointer', 'Store'],
            minHits: 2
          }
        },
        {
          id: '3.4',
          title: 'Summarization 上下文摘要',
          learn: 'SummarizationMiddleware 在消息数或 token 超过阈值时触发，把较早的消息交给模型压缩成摘要并保留最近若干条；摘要会丢细节且产生成本；阈值与保留策略按任务调整',
          can: '看懂一次摘要触发后的消息变化；解释摘要可能丢什么、怎么降低风险（保留最近消息、关键事实另存）',
          check: {
            question: '聊到 120 条消息后 Agent 突然「忘了」早期细节，但还知道大概。系统可能做了什么？这样做有什么风险，你会怎么调？',
            rubric: 'Summarization 触发：旧消息被模型摘要替代并保留最近若干条；风险是细节、数字、约束丢失；可调触发阈值与保留条数，把关键事实写进 Store 或文件，摘要后校验关键点。',
            keywords: ['摘要', '阈值', '保留'],
            minHits: 2
          }
        },
        {
          id: '3.5',
          title: 'Memory 与 Skills',
          learn: 'Memory：通过 Store 跨会话保存与检索事实、偏好；Skills：把流程知识写成技能包按需加载，先看名称与描述、需要时再读完整内容（渐进披露）；区别是记忆存事实，技能存做法',
          can: '说清什么时候用 Memory、什么时候用 Skills；给出一个 Memory 的命名空间与键设计，以及一个 SKILL.md 的触发描述',
          check: {
            question: '用户说「以后都先列清单再干活」，这该放 Memory 还是 Skills？团队的一条「发版前要跑回归测试」流程说明又该放哪？为什么？',
            rubric: '用户偏好放 Memory（Store，跨会话）；团队流程步骤放 Skills（可复用方法，按需加载）；Skills 减少上下文占用，Memory 保存个体事实。',
            keywords: ['Memory', 'Skills', 'Store'],
            minHits: 2
          }
        },
        {
          id: '3.6',
          title: 'Context Editing 与 Prompt Caching',
          learn: 'Context Editing 清理旧工具结果、裁剪消息腾出上下文；Prompt Caching 保持稳定的提示词前缀（system / prompt / tools）提高缓存命中、降本降延迟；两者是不同优化，不能互相替代',
          can: '说出一种上下文清理策略和一种提高缓存命中率的写法；知道什么时候不该清（证据、审计）',
          check: {
            question: '上下文爆了、账单也涨了：清理旧工具结果和 Prompt Caching 分别解决什么问题？各自有什么副作用？',
            rubric: 'Context Editing 删除或裁剪旧工具结果释放 token，但可能丢证据；Prompt Caching 复用稳定前缀的缓存，降低延迟和成本，但前缀一变缓存失效。',
            keywords: ['清理', '缓存', '前缀'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [2, 4],
      challengePool: ['C3-1', 'C3-2'],
      trial: {
        title: '阶段 3 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：一个长会话 Agent 要「记得住、放得下、关得住」。你会把 Checkpointer、Summarization、Store Memory、FilesystemBackend、受限执行环境分别放在哪一层、各解决什么问题？',
        brief: '第一轮复述：长会话 Agent 要记得住、放得下、关得住，Checkpointer、Summarization、Store Memory、FilesystemBackend、受限执行环境分别放在哪、解决什么？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. Checkpointer 按什么区分会话？为什么它不能代替长期记忆？\n2. Summarization 什么时候触发？摘要可能丢掉什么？怎么办？\n3. Memory 和 Skills 的区别是什么？SKILL.md 为什么要先读描述再读正文？\n4. FilesystemMiddleware 的 backend 怎么防止目录穿越？CompositeBackend 解决什么？\n5. 为什么模型生成的代码不能直接在主进程 exec？受限执行环境至少要限制哪些维度？\n第三轮迁移：一个助手要读本地资料、跨天记住用户偏好、在会话变长时压缩历史、并执行用户给的 Python 分析脚本。请给它配一套组件，说出每个组件的职责与一个风险。\n过关标准：四个组件职责不混；能讲清 thread_id、摘要风险、路径与执行隔离；迁移题能落位。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          'Checkpointer 按 thread_id 持久化并恢复 state，支撑多轮续聊、暂停恢复与 HITL；不负责跨 thread 的语义记忆',
          'Memory 用 Store 跨会话存事实与偏好；Skills 把做法写成技能包，按需加载完整内容，节省上下文',
          'Summarization 在 token 或消息超阈值时触发，保留最近消息，代价是细节可能丢失、额外模型开销',
          'FilesystemMiddleware + Backend 限定根目录与读写策略；CompositeBackend 按路径前缀路由（如 /memories 走 Store，/workspace 走本地）',
          '受限执行环境需要文件、网络、权限、资源与超时隔离，工作目录可销毁；不能直接 exec 模型生成的代码',
          'Context Editing 与 Prompt Caching 是不同优化：清理旧工具结果 vs 稳定提示词前缀；迁移题能合理放置组件并指出风险'
        ],
        passRule: '能分清五个组件各自的职责与边界，能讲清「为什么」；名词对但把 Checkpointer 当长期记忆、把摘要当无损压缩的不算过。',
        ledgerTitle: '让 Agent 记得住、放得下、关得住',
        ledger: '能为 Agent 配好文件系统、受限执行、Checkpointer、摘要、Memory / Skills；能说清各组件边界与主要风险。'
      }
    },
    {
      id: '4',
      code: '阶段 4',
      title: '规划与子 Agent',
      subtitle: '拆开、分出去、收回来',
      goal: '把大任务拆开、分出去、收回来：TodoList、SubAgent、上下文隔离与结果汇总。',
      topics: ['TodoList', 'SubAgent', '上下文隔离', '结果汇总'],
      materials: [
        { label: 'Deep Agents · Subagents', url: 'https://docs.langchain.com/oss/python/deepagents/subagents' },
        { label: 'LangChain Middleware · TodoList', url: 'https://docs.langchain.com/oss/python/langchain/middleware/built-in' },
        { label: 'LangGraph · Multi-agent', url: 'https://docs.langchain.com/oss/python/langgraph/multi-agent' }
      ],
      units: [
        {
          id: '4.1',
          title: 'TodoListMiddleware',
          learn: 'write_todos 工具维护任务清单（content 与 status：pending / in_progress / completed）；大任务显式拆解、边做边更新；计划既约束 Agent 也向用户展示进度；建了清单不更新等于没规划',
          can: '给一个多步骤任务写 4–6 条 todo；说清什么时候更新状态、什么时候重写计划',
          check: {
            question: '长任务里 TodoListMiddleware 主要解决什么问题？todo 写完之后一直不更新会怎样？',
            rubric: '显式分解、跟踪进度、防漏步和跑偏、向用户展示计划；不更新会让计划失去意义、状态失真，应每完成一步更新，重大变化时重写。',
            keywords: ['write_todos', '进度', '更新'],
            minHits: 2
          }
        },
        {
          id: '4.2',
          title: 'SubAgentMiddleware',
          learn: 'SubAgentMiddleware 注册 subagents（name、description、system_prompt、tools、middleware、response_format）；主 Agent 通过 task 工具把子任务委派给专长子 Agent；子 Agent 有自己的消息历史与工具集',
          can: '定义 2–3 个角色不同的子 Agent（资料检索 / 数据分析 / 审校）；说清 description 写不好会怎样',
          check: {
            question: '主 Agent 把任务交给子 Agent 前，需要准备什么？子 Agent 的 description 写不好会出什么问题？子 Agent 能看到主对话的全部历史吗？',
            rubric: '需要 name、description、system_prompt、tools 等定义；description 决定主 Agent 何时选它；子 Agent 默认独立上下文，看不到主对话全部历史，要在任务里写清目标、输入、输出格式与边界。',
            keywords: ['subagents', 'description', '独立'],
            minHits: 2
          }
        },
        {
          id: '4.3',
          title: '上下文隔离与结果汇总',
          learn: '子 Agent 的中间过程留在它自己的上下文里，主 Agent 只收到最终结果；好处是不污染主上下文、可并行；风险是关键证据被摘要掉、口径不一致；返回契约应含结论、证据、未解决问题',
          can: '写一份子 Agent 返回契约（结构化）；说清主 Agent 该怎么验证子 Agent 的结果',
          check: {
            question: '为什么要把子任务交给子 Agent，而不是主 Agent 自己做？主 Agent 应该要求子 Agent 返回什么，怎么防止「它说做完了但其实没做」？',
            rubric: '上下文隔离、可并行、各有专长工具；返回结构化结论、证据与数据来源、未决问题；主 Agent 用输出 schema 约束、抽查原始材料或运行验证，不能只信一句完成。',
            keywords: ['隔离', '证据', '汇总'],
            minHits: 2
          }
        },
        {
          id: '4.4',
          title: '典型任务拆解',
          learn: '把「整理资料 → 数据计算 → 写报告」拆成可交接的子任务；明确每个子任务的输入、工具、输出格式与验收标准；识别依赖关系，先定输入输出契约再分派',
          can: '为一个典型任务画出任务分解与交接物；指出哪一步最可能出错以及如何验收',
          check: {
            question: '任务：把一份销售 CSV 做成包含趋势、异常、结论的周报。请拆成 3–4 个子任务，说明各自输入 / 输出与先后依赖，以及你会检查哪一步的质量。',
            rubric: '数据检查与清洗 → 统计分析 → 可视化与报告撰写（可加审校）；输入输出契约清晰；清洗和统计口径最易错，要校验行数、缺失值、汇总值与代码、单位是否一致。',
            keywords: ['拆解', '依赖', '验收'],
            minHits: 2
          }
        },
        {
          id: '4.5',
          title: '并行子任务与合并',
          learn: '独立只读子任务可并行；共享写入、有前后依赖的任务需串行或加锁；并行结果要在主 Agent 汇总并检查冲突；注意成本、限流与异步子 Agent',
          can: '判断一个任务图中哪些节点可并行；设计并行结果的汇总方式',
          check: {
            question: '哪些子任务适合并行，哪些必须串行？并行回来两份互相矛盾的数据，主 Agent 该怎么处理？',
            rubric: '独立只读、互不依赖的可并行；有依赖、写同一资源或需要前一步结果的要串行；矛盾时核对来源、时间与优先级，回原始数据验证，必要时重跑或交给用户。',
            keywords: ['并行', '串行', '冲突'],
            minHits: 2
          }
        },
        {
          id: '4.6',
          title: '规划失败与重新规划',
          learn: 'Todo 一直 in_progress、反复调用同一工具、子 Agent 返回失败时的处理：识别停滞、改计划、缩小范围、升级给用户；设调用上限与预算；避免无限循环',
          can: '说清至少三个停滞信号和对应处理动作；知道什么时候该停下来问人',
          check: {
            question: 'Agent 卡在第 2 步，反复调同一工具 6 次，todo 进度不变。你会设计什么机制发现并处理？改计划和硬重试的区别是什么？',
            rubric: '停滞检测：重复调用、步数 / token / 时间预算、状态不变；触发重新规划（换工具、缩小任务、拆子任务）或停下询问用户；硬重试不改变策略只会重复失败，改计划要改变方法或假设。',
            keywords: ['停滞', '重新规划', '预算'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [2, 4],
      challengePool: ['C4-1', 'C4-2'],
      trial: {
        title: '阶段 4 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：接到一个需要调研 + 算数 + 写报告的大任务。你如何用 TodoList 和子 Agent 把它拆开、分出去、再收回来？主 Agent 应该看到什么、不该看到什么？',
        brief: '第一轮复述：一个需要调研 + 算数 + 写报告的大任务，如何用 TodoList 和子 Agent 拆开、分出去、再收回来？主 Agent 应看到什么、不该看到什么？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. todo 的 status 有哪几种？什么时候必须更新或重写？\n2. SubAgentMiddleware 里每个子 Agent 需要定义什么？description 为什么会决定它被不被选中？\n3. 子 Agent 的上下文如何隔离？主 Agent 只拿回什么？怎么防止它编造结果？\n4. 哪些子任务可以并行？回来两份矛盾的数据怎么办？\n5. Agent 反复调同一工具、进度不涨，怎么发现并重新规划？\n第三轮迁移：给一个「用三份资料写竞品对比并算出价格差」的任务，画出子任务图（谁并行、谁串行）、给每个子 Agent 写清输入输出契约，并说出一个最可能出错的地方和验收办法。\n过关标准：能讲清 Todo 与 SubAgent 的职责和边界，能写出可验证的返回契约，迁移题有依赖关系和验收点。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          'TodoList 用 write_todos 明确拆解并持续更新状态，作用是跟踪进度、防漏步、向用户展示计划',
          'SubAgentMiddleware 用 subagents 定义各子 Agent 的 name / description / system_prompt / tools 等；description 影响主 Agent 的选择',
          '子 Agent 拥有独立上下文，中间过程不进入主上下文；主 Agent 只接收返回结果，需要控制返回契约',
          '典型任务拆解：明确输入输出、依赖、验收标准；数据类任务优先校验数据清洗与统计口径',
          '可并行的是独立只读任务；有依赖或共享写入要串行或加锁；冲突需核对来源并回溯原始数据',
          '规划失败要有停滞检测与预算上限，重新规划是改变策略而不是重复重试；必要时停下来问人'
        ],
        passRule: '能说清上下文隔离的意义、返回契约与验收方法，能讲清并行与串行的边界；只会背「主 Agent 分任务」不够。',
        ledgerTitle: '用规划与子 Agent 完成多步骤任务',
        ledger: '能用 TodoList 拆解并维护计划，定义合适的子 Agent 并隔离上下文，写出可验收的结果契约，识别停滞并重新规划。'
      }
    },
    {
      id: '5',
      code: '阶段 5',
      title: '可靠性与人工干预',
      subtitle: '扛得住，也停得下',
      goal: '让 Agent 出错时扛得住、该停时停得住：重试 / 回退 / 上限、PII、工具权限、Human-in-the-loop。',
      topics: ['重试 / 回退 / 次数上限', 'PII 与工具权限', 'Human-in-the-loop'],
      materials: [
        { label: 'LangChain Middleware · 内置中间件', url: 'https://docs.langchain.com/oss/python/langchain/middleware/built-in' },
        { label: 'Human-in-the-loop 概览', url: 'https://docs.langchain.com/oss/python/concepts/human-in-the-loop' },
        { label: 'Deep Agents · Human-in-the-loop', url: 'https://docs.langchain.com/oss/python/deepagents/human-in-the-loop' }
      ],
      units: [
        {
          id: '5.1',
          title: 'ModelRetryMiddleware 与退避',
          learn: 'ModelRetryMiddleware 只处理模型调用失败（超时、限流、5xx 等可重试错误）；max_retries、initial_delay、backoff_factor、max_delay、jitter；认证与参数错误不要重试；流式输出重试的代价',
          can: '为一次模型调用配置重试参数；列出不该重试的错误；解释退避与随机抖动的作用',
          check: {
            question: '模型 API 报 429 / 503，应该怎么重试？401 为什么不该重试？退避加随机抖动解决什么问题？',
            rubric: '429、503、超时可重试，带指数退避、抖动和最大次数；401 / 403 是认证或权限错误，重试无用；背压与抖动避免同时重试造成雪崩。',
            keywords: ['429', '退避', '401'],
            minHits: 2
          }
        },
        {
          id: '5.2',
          title: 'ToolRetryMiddleware 与幂等',
          learn: 'ToolRetryMiddleware 重试工具调用，只重试可重试错误（网络超时、临时失败）；写操作必须幂等（幂等键、请求 ID、先查状态）才可重试；和模型调用重试的区别',
          can: '为一个下载工具和一个扣款工具分别决定是否重试以及怎么保证安全',
          check: {
            question: '下载文件失败和扣款接口超时，这两个工具都能直接加重试吗？为什么？怎么让写操作变得可重试？',
            rubric: '下载可重试（临时错误）；扣款不可盲目重试，可能重复扣款；用幂等键、请求 ID、先查状态或后端幂等实现，明确超时后的补偿与对账。',
            keywords: ['幂等', '重试', '扣款'],
            minHits: 2
          }
        },
        {
          id: '5.3',
          title: 'ModelFallback 与调用上限',
          learn: 'ModelFallbackMiddleware 在主模型失败时按顺序切换备用模型（注意能力、成本、上下文窗口差异，结果要标注降级）；调用次数、步数、token、时间上限防止死循环和烧钱',
          can: '设计主备模型降级顺序和触发条件；给一个 Agent 设至少两类预算上限',
          check: {
            question: '主模型挂了，ModelFallback 切到备用模型有什么要注意的？为什么除了重试还要设调用次数上限？',
            rubric: '备用模型能力、上下文窗口、成本与工具调用支持不同，降级结果要标注；调用上限防止无限工具循环、重复重试与费用失控，配合步数、token、时间预算。',
            keywords: ['备用', '上限', '成本'],
            minHits: 2
          }
        },
        {
          id: '5.4',
          title: 'PIIMiddleware 与数据脱敏',
          learn: 'PIIMiddleware 在输入与工具结果中检测敏感信息（邮箱、信用卡、IP、API key、自定义正则）；策略：redact / mask / block / hash；日志只记必要信息；PII 与工具权限是两层防护',
          can: '选一种 PII 策略并说明理由；写出一个自定义检测规则；知道 API key 为什么必须走环境变量而不是只靠 PII 中间件',
          check: {
            question: '用户在消息里写了手机号和信用卡号：PIIMiddleware 能做什么？四种处理策略怎么选？为什么它不能替代密钥管理？',
            rubric: '检测并 redact / mask / block / hash；按用途与合规选，需展示给用户时 mask，禁止外发时 block 或 redact；日志里也可能泄露；PII 是防泄露的一层，密钥不应进提示词和日志，需要环境变量、密钥库与最小权限。',
            keywords: ['PII', '脱敏', 'block'],
            minHits: 2
          }
        },
        {
          id: '5.5',
          title: 'Human-in-the-loop 人工干预',
          learn: 'HumanInTheLoopMiddleware 用 interrupt_on 指定需要审批的工具：工具调用前暂停，等待批准、修改参数、拒绝；需要 Checkpointer 保存现场；恢复用 Command(resume=...)；审批记录要可追溯',
          can: '给一个删除 / 发邮件工具配置 HITL；说清暂停后 state 在哪、怎么恢复、拒绝后 Agent 收到什么',
          check: {
            question: '给 send_email、delete_file 加人工审批：需要哪个组件配合？人工点「修改参数后再执行」和「拒绝」分别会怎样？如果没配 Checkpointer 会出现什么问题？',
            rubric: 'HumanInTheLoopMiddleware 加 interrupt_on，配合 Checkpointer；批准或改参后继续执行，拒绝则把拒绝结果返回给模型；没有 Checkpointer 无法跨中断保存并恢复 state 与 thread。',
            keywords: ['interrupt_on', 'Checkpointer', 'resume'],
            minHits: 2
          }
        },
        {
          id: '5.6',
          title: '故障与异常操作演练',
          learn: '测试场景：模型调用失败、工具超时、重复调用、非授权操作；观察系统是否恢复、是否越权、是否失控；定义异常恢复率等指标；HITL 策略：高风险、不可逆或外部写入操作必须人确认，低风险自动继续',
          can: '设计三个故障注入用例和通过标准；说出哪些操作应该强制人工确认',
          check: {
            question: '要做一次「故障与异常操作」演练：请给出三种注入的故障、各自期望系统怎么表现，并说明哪些操作必须人工批准。',
            rubric: '如模型 429 / 503 时重试或降级成功；工具超时后重试、替代或报错但不崩；重复调用被上限或循环检测拦下；越权被权限层拒绝并返回原因；高风险、不可逆、花钱或对外写入操作需 HITL。',
            keywords: ['故障', '恢复', '演练'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [2, 4],
      challengePool: ['C5-1', 'C5-2'],
      trial: {
        title: '阶段 5 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：一个 Agent 会遇到模型限流、工具超时、重复调用，还会碰到删文件、发邮件这类危险操作。你会按什么顺序给它加可靠性层？每层解决什么、边界在哪？',
        brief: '第一轮复述：Agent 会遇到模型限流、工具超时、重复调用和删文件、发邮件等危险操作，你会按什么顺序加可靠性层？每层解决什么、边界在哪？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. ModelRetryMiddleware 该重试哪些错误？401 呢？为什么要有退避和抖动？\n2. ToolRetryMiddleware 能直接给扣款接口加重试吗？怎么让写操作可重试？\n3. ModelFallback 切备用模型要注意什么？为什么还要调用次数上限？\n4. PIIMiddleware 的四种策略怎么选？它为什么不能替代密钥管理？\n5. Human-in-the-loop 靠什么暂停、靠什么恢复？没有 Checkpointer 会怎样？\n第三轮迁移：设计一个「自动给客户发合同邮件并更新 CRM」的流程，要求：哪些步骤重试、哪些幂等、哪些必须人工批准、怎么防止重复发送、失败后如何恢复。\n过关标准：能讲清重试 / 回退 / 上限 / HITL 各自的边界，能针对写操作给出幂等与人工审批设计。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          '模型重试针对 429 / 503 / 超时等临时错误，指数退避加抖动与最大次数；认证与参数错误不重试',
          '工具重试只用于可重试错误；写操作要有幂等键、请求 ID 或先查状态，扣款类不可盲目重试',
          'ModelFallback 按顺序切换备用模型，标注降级并注意能力与成本差异；必须配合调用次数、步数、token 或时间上限',
          'PIIMiddleware 检测并脱敏 / 屏蔽 / 阻断 / 哈希敏感信息；日志最小化，密钥走环境变量或密钥库，不依赖 PII 中间件兜底',
          'HITL 用 interrupt_on 在危险工具前暂停，需 Checkpointer 保存状态，Command(resume=...) 恢复；支持批准、改参、拒绝',
          '故障演练覆盖模型失败、工具超时、重复调用与越权操作；不可逆、对外写入或花钱的操作应强制人工确认'
        ],
        passRule: '能讲清各类可靠性措施的适用边界与「为什么」，会区分可重试与不可重试、自动与必须人工；只会背中间件名字不算过。',
        ledgerTitle: '给 Agent 加上容错、护栏与人工审批',
        ledger: '能为 Agent 配置模型与工具重试、备用模型和调用上限，处理 PII 与工具权限，并用 Human-in-the-loop 审批危险操作。'
      }
    },
    {
      id: '6',
      code: '阶段 6',
      title: '平台与实验',
      subtitle: '装进平台，用实验说话',
      goal: '把能力装进平台、用实验说话：JSON/YAML 配置、Streamlit/Gradio、三档配置、六项指标、日志与对比实验。',
      topics: ['JSON / YAML 配置', 'Streamlit / Gradio', '三档配置', '六项指标', '日志 / 链路追踪', '对比实验'],
      materials: [
        { label: 'Streamlit 官方文档', url: 'https://docs.streamlit.io/' },
        { label: 'Gradio 官方文档', url: 'https://www.gradio.app/docs' },
        { label: 'LangSmith 可观测性', url: 'https://docs.langchain.com/langsmith/observability' },
        { label: 'Deep Agents · Subagents', url: 'https://docs.langchain.com/oss/python/deepagents/subagents' }
      ],
      units: [
        {
          id: '6.1',
          title: '平台配置层',
          learn: '平台级 JSON / YAML 配置：模型、工具、System Prompt、Middleware 列表、权限策略；配置 schema、默认值、校验报错；配置与密钥分离；配置版本化',
          can: '设计一个可校验的 Harness 配置结构；说出哪些改动需要重启或重新校验',
          check: {
            question: '平台要支持用户改配置：哪些放配置文件、哪些放环境变量或密钥库？配置写错时怎么报错才不让人猜？',
            rubric: '模型、工具、提示词、中间件开关可配置；密钥走环境变量或密钥库；用 schema 校验，指出出错字段与期望值，启动前 fail fast；版本化便于回滚。',
            keywords: ['配置', '校验', '密钥'],
            minHits: 2
          }
        },
        {
          id: '6.2',
          title: '轻量 Web 界面',
          learn: '用 Streamlit 或 Gradio 搭界面：配置表单、任务输入、执行状态与进度、工具调用记录、人工审批按钮；用 thread_id 关联后台会话；显示中断与恢复后的状态',
          can: '画出平台的四个区域；说出怎么显示一次多步执行和待审批动作',
          check: {
            question: '用 Streamlit / Gradio 做 Agent 平台界面，至少要有哪几个区域？人工审批怎么和后台 Agent 的中断对接？',
            rubric: '配置区、任务输入区、运行状态与工具调用日志区、审批与结果区；保存 thread_id 与中断状态，前端提交审批决定后通过 resume 恢复同一 thread。',
            keywords: ['Streamlit', '审批', 'thread_id'],
            minHits: 2
          }
        },
        {
          id: '6.3',
          title: '自研中间件接入平台',
          learn: '把监控中间件的数据写到平台可见的位置（state、日志、数据库），记录调用次数、耗时、异常、token；在 UI 展示；不要把密钥或 PII 写进日志',
          can: '列出监控面板至少五个展示指标；说明中间件与 UI 的数据通路',
          check: {
            question: '平台要显示每次任务的工具调用次数、耗时、异常、token：监控 Middleware 的数据怎么到 UI？',
            rubric: '在 wrap_model_call 与 wrap_tool_call 收集指标，写入日志、回调、State 或数据库，经后端 API 或流式事件推送到 UI；要脱敏并截断过长内容。',
            keywords: ['指标', '日志', '展示'],
            minHits: 2
          }
        },
        {
          id: '6.4',
          title: '三档 Harness 配置',
          learn: '基础 Agent（create_agent 三件套）/ 任务执行增强（Filesystem、TodoList、SubAgent、Summarization 等）/ 可靠性增强（再加重试、Fallback、调用上限、PII、HITL、权限）；对比实验只改 Harness 变量，固定模型、任务、提示词与预算',
          can: '列出三档配置各启用哪些中间件；解释为什么不能同时改模型和中间件却把效果归因给中间件',
          check: {
            question: '做三档配置对比实验：基础版、任务执行增强版、可靠性增强版，各自至少放哪些中间件？控制变量要固定什么？',
            rubric: '基础是 create_agent 最少配置；增强加 Filesystem、TodoList、SubAgent、Summarization 等；可靠加 retry、fallback、调用上限、PII、HITL、权限；固定模型、工具、任务集、提示词、预算与环境。',
            keywords: ['三档', '控制变量', '中间件'],
            minHits: 2
          }
        },
        {
          id: '6.5',
          title: '六项指标与测试场景',
          learn: '六项指标：任务完成率、异常恢复率、上下文利用效率、安全控制有效性、执行时间、token 消耗；典型任务与故障场景；指标要有分子、分母和采集方式',
          can: '给六项指标各写一句可计算的定义；说清为什么只看完成率会骗人',
          check: {
            question: '为什么「任务完成率」高不代表 Agent 好？请再给两项指标下可计算的定义（分子 / 分母）。',
            rubric: '完成率会掩盖成本、时间、安全与恢复能力；如异常恢复率 = 恢复成功的异常次数 / 注入异常总次数；安全控制有效性 = 被正确拦截的违规操作数 / 全部违规测试数；也可定义 token / 任务、平均耗时。',
            keywords: ['完成率', '恢复率', 'Token'],
            minHits: 2
          }
        },
        {
          id: '6.6',
          title: '对比实验与实验记录',
          learn: '启用与关闭某中间件的对比实验：固定任务集、重复次数、记录完整日志或轨迹（LangSmith 或本地）；统计均值与失败案例；图表和结论只写数据支持的；实验可复现',
          can: '设计一张对比实验表（配置、任务、次数、指标、备注）；说出 LangSmith 或本地日志能帮你看见什么',
          check: {
            question: '写对比实验报告时，表格至少要有哪些列？如果增强版完成率只比基础版高 1%，你会怎么下结论、下一步测什么？',
            rubric: '列包括配置与中间件开关、任务 ID、重复次数、完成率、恢复率、耗时、token、安全事件、失败原因；小差异要看样本量、方差与任务类型细分，不夸大结论，附失败案例与原始日志。',
            keywords: ['实验', '对照', '日志'],
            minHits: 2
          }
        }
      ],
      challengeThresholds: [2, 4],
      challengePool: ['C6-1', 'C6-2'],
      trial: {
        title: '阶段 6 试炼',
        durationHint: '约 15–20 分钟',
        opening: '第一轮 · 复述：如果要把你的 Harness 变成一个能演示、能做实验的平台，你会做哪几块？三档配置怎么分、六项指标怎么量？',
        brief: '第一轮复述：把 Harness 变成一个能演示、能做实验的平台，你会做哪几块？三档配置怎么分、六项指标怎么量？\n第二轮追问（AI 根据回答继续追 2–4 层，一次只问一个）：\n1. JSON / YAML 配置里放什么、不放什么？配置写错怎么提示？\n2. Streamlit / Gradio 界面至少要有哪些区域？审批如何接回中断的 Agent？\n3. 监控数据怎么从中间件到界面？要看哪些指标？\n4. 三档 Harness 各包含什么？对比实验的控制变量有哪些？\n5. 六项指标的定义是什么？为什么完成率高不一定好？\n第三轮迁移：设计一张实验报告首页的表格与一段结论：任务集、配置、重复次数、六项指标、失败案例。若可靠版比基础版完成率仅高 2%、token 多 40%，怎么下结论、下一步做什么？\n过关标准：能讲清平台各模块与实验设计原则，能写出可计算的指标定义，结论克制、可复现。',
        rounds: ['复述', '追问', '迁移'],
        keyPoints: [
          'JSON / YAML 配置覆盖模型、工具、提示词、中间件与权限策略；schema 校验、密钥分离、配置版本化',
          '轻量 UI 至少包含配置、任务输入、运行状态与工具日志、审批与结果；用 thread_id 与中断 / resume 对接后台',
          '监控中间件采集调用次数、耗时、异常、token，通过日志 / State / 数据库与 API 到界面，并做脱敏',
          '三档配置：基础 / 任务执行增强 / 可靠性增强；对比实验固定模型、任务、提示词、预算与环境',
          '六项指标有明确分子分母与采集方式：完成率、异常恢复率、上下文利用效率、安全控制有效性、执行时间、token 消耗',
          '实验记录包含配置、任务、重复次数、指标、失败案例与原始日志；小差异要谨慎解释，结论以数据为限并保持可复现'
        ],
        passRule: '能讲清平台各模块的职责、三档配置的差别与实验控制变量；指标定义可计算，结论不夸大；只会背六个指标名字不算过。',
        ledgerTitle: '把 Harness 做成可配置、可演示、可评测的平台',
        ledger: '能设计配置层与轻量 Web 界面，接入监控数据，划分三档 Harness，定义六项指标并完成可复现的对比实验。'
      }
    }
  ];

  const challenges = [
    {
      id: 'C0-1',
      stageId: '0',
      title: '脚本为什么崩',
      minutes: 8,
      level: 1,
      hooks: '0.1–0.3',
      scenario: "你写了一段调用模型的脚本：`import os`，用 `os.environ['LLM_API_KEY']` 取 key，发请求后打印 `r.json()['choices'][0]['message']['content']`。运行报 `KeyError: 'LLM_API_KEY'`。你确认自己把 key 写进了 `.env`。请回答：",
      questions: [
        '最可能的两个原因是什么？各怎么验证？',
        '如果 key 取到了但返回 401，先查什么？',
        '如果返回 200 但取字段时报 KeyError，先看什么？'
      ],
      hints: [
        '`.env` 里的内容不会自动进环境变量。',
        '分「变量有没有 → 请求成没成 → 返回结构对不对」三层查。',
        '不同厂商返回体结构可能不一样。'
      ],
      keyPoints: [
        '没加载 `.env`（没调用 load_dotenv 或加载路径不对），或加载了但变量名不一致 / 终端没设；也可能引号/空格让变量值不对',
        '验证：打印变量是否存在、检查 `.env` 路径与变量名、确认加载语句在读取之前',
        '401 先查 key 是否正确/过期及认证头格式（如 Bearer），不要先怀疑模型',
        '200 且取字段 KeyError：先打印响应体看实际结构，不要盲猜字段名'
      ]
    },
    {
      id: 'C0-2',
      stageId: '0',
      title: '换台电脑就崩',
      minutes: 8,
      level: 2,
      hooks: '0.1–0.3',
      scenario: "你在自己电脑上跑通了脚本，屏幕打印出了模型回复。把项目文件夹拷给同学后，他运行时报 ModuleNotFoundError: No module named 'openai'；好不容易装上依赖，又返回 401。请回答：",
      questions: [
        '为什么你这边能跑、他那边不行？venv 帮你做了什么、没帮你做什么？',
        '除了重装依赖，还应该检查哪两处「不会跟着文件夹走」的东西？',
        '同学让你把包含 API Key 的 .env 直接发给他，有什么风险？更稳妥的共享方式是什么？'
      ],
      hints: [
        'venv 是本地隔离目录，通常不会进版本库；想想怎么把「依赖清单」带过去。',
        '密钥、环境变量和当前工作目录，都不会自动跟着代码走。',
        '给变量名模板，不给真实密钥。'
      ],
      keyPoints: [
        'venv 是本地隔离环境，拷贝项目通常不会带走它；应提供 requirements.txt / pyproject 让同学重建环境',
        '.env 与真实密钥不应进版本库或通过聊天传输；提供 .env.example 写变量名，各自配置 key；相对路径与工作目录不同也会让加载失败',
        '401 先查 key 是否存在、是否有效或过期、认证头格式是否正确，不要先怀疑模型；确认变量确实加载进了当前进程',
        '排查顺序：当前 Python / venv → 依赖是否安装 → 环境变量是否加载 → 请求状态码 → 响应结构'
      ]
    },
    {
      id: 'C1-1',
      stageId: '1',
      title: '工具超时之后',
      minutes: 10,
      level: 2,
      hooks: '1.3–1.4',
      scenario: '天气 Agent 有 `get_weather(city)` 工具。用户问「明天上海要带伞吗？」，模型发出 `tool_calls` 调 `get_weather`，但工具函数抛出 `TimeoutError`。请回答：',
      questions: [
        '下一步发生什么？谁执行、谁看到结果？',
        'State（messages）里现在多了什么？',
        '只用阶段 1 的组件，给一个兜底方案，并说清放在哪一层。'
      ],
      hints: [
        '`tool_calls` 只是模型说它想调。',
        '工具结果——包括失败——通常要以一条消息回给模型。',
        '工具函数自己 try/except 与让异常冒出去，区别是什么？'
      ],
      keyPoints: [
        'Harness 负责执行工具；异常不能只当程序崩溃，要把错误信息作为工具结果回填给模型',
        'messages：user、assistant（含 tool_calls）、tool（错误结果），还没有最终 assistant',
        '兜底：在工具函数内捕获异常并返回清晰错误文本，或让上层捕获后把错误送回模型，让模型重试 / 道歉 / 改答',
        '能说出「静默吞掉异常」的坏处（模型不知道失败、继续编答案）'
      ]
    },
    {
      id: 'C1-2',
      stageId: '1',
      title: '工具为什么不被调用',
      minutes: 10,
      level: 2,
      hooks: '1.4',
      scenario: '你给 Agent 一个工具 `search_customers(query)`，希望用户说「查一下张伟的订单」时自动调用。测了 5 次，有 3 次模型直接凭上下文编答案。请回答：',
      questions: [
        '从工具描述和 System Prompt 各找 2 个最可能原因；',
        '各给一个改法；',
        '你怎么验证改完确实有效？'
      ],
      hints: [
        '模型只看得到工具名、描述、参数说明。',
        '想想「什么时候必须查、查不到怎么办」写没写。',
        '固定一组测试问法跑前后对比。'
      ],
      keyPoints: [
        '工具名 / 描述没说清「何时用」；参数说明含糊（缺少示例、范围、必填项）',
        'System Prompt 没规定「涉及订单 / 客户必须查，不能编」或没有兜底指令',
        '改法具体、可执行（补使用时机、参数定义、必须调用与查不到时的处理）',
        '验证用固定测试集 + 调用日志（是否触发、调了什么参数），而非凭感觉'
      ]
    },
    {
      id: 'C1-3',
      stageId: '1',
      title: '「只返回 JSON」够不够',
      minutes: 12,
      level: 3,
      hooks: '1.5',
      scenario: '任务：从客户消息中抽出 `{product, issue, urgency}`。同事说在 System Prompt 里写「只返回 JSON」就够了；你说要用 Structured Output。请回答：',
      questions: [
        '两者差别是什么？',
        '各举一个失效场景。',
        '不引入任何新中间件，怎么给结构化输出加一道兜底？'
      ],
      hints: [
        '一个是「请求」，一个是「约束 + 校验」。',
        '模型输出带 markdown 代码块、漏字段时，谁会发现？',
        '校验失败时，你手里有什么信息可以用来再问一次？'
      ],
      keyPoints: [
        'Prompt-only 不能保证：可能带解释文字、代码块、多 / 漏字段、类型不对',
        'Structured Output 用 schema 约束并由运行时校验，不合法能被发现',
        '失效场景合理（比如此次输出被工具调用打断、模型不支持相应特性、schema 太复杂）',
        '兜底：捕获校验异常 → 带错误信息重问 / 简化 schema / 人工确认；落库前必须校验，不能盲信'
      ]
    },
    {
      id: 'C1-4',
      stageId: '1',
      title: '第二次它不认得我',
      minutes: 10,
      level: 2,
      hooks: '1.6',
      scenario: '同一个 `create_agent` 实例，连续调用两次（没有用任何持久化组件）：第一次 user 说「我叫朱明宇，记住」，第二次 user 说「我叫什么」，Agent 答「我不知道」。请回答：',
      questions: [
        '为什么？',
        '两次调用之间 State / messages 发生了什么？',
        '只用阶段 1 的知识，怎么让它记得？',
        '这样做的代价是什么，后续应该由哪个组件接管？'
      ],
      hints: [
        'State 属于一次运行，还是跨运行？',
        '第二次调用实际只带进去了什么？',
        '把第一轮的消息也带进第二轮，会有什么副作用？'
      ],
      keyPoints: [
        '没有跨运行持久化：每次 invoke 只有本次输入，State 不自动共享',
        '改法：保存 / 拼接上一轮 messages 再传入（阶段 1 内可行）',
        '代价：上下文越来越长、token 花费上升、可能超限',
        '后续：Checkpointer / 会话记忆 + Summarization 接管（阶段 3 会学，这里能说出名字即可加分）'
      ]
    },
    {
      id: 'C2-1',
      stageId: '2',
      title: '工具耗时为什么总是 0',
      minutes: 10,
      level: 1,
      hooks: '2.1–2.4',
      scenario: '你的监控中间件在 `wrap_model_call` 里记录了模型调用耗时和次数，但上线后「工具调用次数、耗时、失败数」全是 0。检查发现 middleware 列表是 `[权限, 监控]`，监控类里只实现了 `before_model` / `wrap_model_call`；另外 `search_docs` 工具里直接 `raise TimeoutError`，监控同样没记到异常。请回答：',
      questions: [
        '为什么工具相关指标全是 0？应该挂到哪个 hook？',
        '工具抛异常时，监控和权限中间件应该怎么处理，才能既不吞错又能记到失败？',
        '日志里还出现了完整的用户 prompt 和 API key，应该怎么改？'
      ],
      hints: [
        '工具调用经过哪些 hook？before_model 看得到工具执行吗？',
        'try / except / finally 里 where 记耗时、where 记失败？异常要不要继续抛出？',
        '日志最小化：摘要、截断、脱敏，密钥永不落日志。'
      ],
      keyPoints: [
        '工具调用要用 wrap_tool_call 记录，before_model 与 wrap_model_call 看不到工具执行',
        '用 try / except / finally 计时并记失败：异常记录后按策略返回错误或继续抛出，不能静默吞掉',
        '中间件顺序会影响覆盖范围与异常传播，应明确最外层放哪个、监控与权限的先后',
        '日志只记摘要、长度与截断后的内容，并做脱敏；API key 不能写进日志'
      ]
    },
    {
      id: 'C2-2',
      stageId: '2',
      title: '那行 YAML 是谁改的',
      minutes: 12,
      level: 2,
      hooks: '2.4–2.6',
      scenario: '平台支持用 YAML 配置 Harness。有人在配置里把工具改成了 `all`、删掉了权限中间件、把模型换成便宜的小模型，还把 API key 直接写进 YAML 提交到了仓库。启动后 Agent 开始读取项目根目录外的文件，还给外部地址发了请求。请回答：',
      questions: [
        '这起事故里，配置层有哪些问题？YAML 里哪些东西能放、哪些不能放？',
        '权限中间件应该放在哪一层、至少检查哪些规则？删掉它为什么不能只靠 prompt 兜底？',
        '要在配置加载时阻止这种事，应该怎么校验和报错？'
      ],
      hints: [
        '密钥只能走环境变量或密钥库；危险工具默认关闭。',
        '路径要规范化并拒绝 .. 与绝对路径；域名/工具白名单；默认拒绝。',
        'schema 校验、未知字段报错、必要中间件强制开启、启动前 fail fast。'
      ],
      keyPoints: [
        '配置里可放模型名、工具白名单、Prompt、中间件开关、超时等；密钥必须走环境变量或密钥库',
        '权限层用 wrap_tool_call 或统一检查器：工具白名单、读写分级、参数范围、路径与域名限制，默认拒绝越权',
        '权限不能只靠 System Prompt；必须在执行前以代码检查，并把拒绝原因返回给模型与审计',
        '配置加载时做 schema 校验与强制项检查，错误要指出字段与期望值；配置与密钥分离并版本化'
      ]
    },
    {
      id: 'C3-1',
      stageId: '3',
      title: '重启之后它不认得我',
      minutes: 10,
      level: 1,
      hooks: '3.1–3.5',
      scenario: '你跑了一个资料助手：同一个 `thread_id` 里连续追问能记住上文；换一个 `thread_id` 它就不认识你；重启进程后，连原来 `thread_id` 的历史也没了（用的是内存 Checkpointer）。用户还说「以后回答先给结论」——过几天新开会话它又忘了。请回答：',
      questions: [
        '同一 thread 与不同 thread 的记忆分别由什么负责？重启丢失的原因是什么？',
        '「以后回答先给结论」这种跨会话偏好该放 Checkpointer、Store Memory 还是系统提示词？为什么？',
        '历史长到 100 多条后摘要开始丢数字，怎么降低风险？'
      ],
      hints: [
        'Checkpointer 按 thread_id 保存 state，内存后端重启即丢。',
        '跨 thread 的偏好用 Store / Memory；Checkpointer 不跨 thread。',
        '摘要阈值、保留最近消息、把关键事实另存。'
      ],
      keyPoints: [
        '同 thread 的历史由 Checkpointer 按 thread_id 持久化并恢复；内存 Checkpointer 重启会丢，可换持久化后端',
        '跨 thread 的偏好与事实应放 Store Memory，而不是 Checkpointer 或单次 prompt',
        'Summarization 会在超过阈值时压缩旧消息，保留最近若干条；细节、数字与约束可能丢失',
        '降低摘要风险：调整阈值与保留条数，把关键数字/约束写入 Store 或文件，并在后续步骤中回查验证'
      ]
    },
    {
      id: 'C3-2',
      stageId: '3',
      title: '文件工具读到了 .env',
      minutes: 12,
      level: 2,
      hooks: '3.1–3.6',
      scenario: '你给 Agent 接了 `FilesystemMiddleware(backend=FilesystemBackend(root_dir="workspace"))`，让它在 workspace 里整理文件。一次任务里，它读写失败后自己拼了一个 `../.env` 路径，读到了密钥并写进报告；随后它又用 Bash 工具在主机上直接执行了模型生成的脚本。请回答：',
      questions: [
        'backend 的路径限制哪里出了问题？应该怎么修？',
        '除了文件路径，执行环境的隔离至少还要哪些维度？',
        'Prompt Caching 与 Context Editing 能解决这个安全问题吗？它们各自该用在哪？'
      ],
      hints: [
        '路径规范化、拒绝 .. 与绝对路径、只允许工作目录内，并限制符号链接。',
        '容器 / 沙箱 / 用户权限 / 网络 / 超时 / 资源上限 / 环境变量。',
        '缓存和清理是性能优化，不是安全边界。'
      ],
      keyPoints: [
        'FilesystemBackend 需限制根目录并规范化路径，拒绝 ..、绝对路径与越界符号链接，写入前再次校验',
        '执行环境隔离至少包括文件系统、用户权限、网络、资源与超时、环境变量与密钥、可销毁工作目录',
        '不能直接在主进程 exec 模型生成的代码，否则共享主机权限与文件，错误或恶意代码可读密钥、写主机',
        'Prompt Caching 复用稳定提示词前缀、Context Editing 清理旧工具结果；它们不提供安全隔离，不能替代权限层与沙箱'
      ]
    },
    {
      id: 'C4-1',
      stageId: '4',
      title: '子 Agent 说它做完了',
      minutes: 10,
      level: 1,
      hooks: '4.1–4.4',
      scenario: '你让主 Agent 调研三个竞品并生成对比表。主 Agent 用 SubAgentMiddleware 把每个竞品派给子 Agent，子 Agent 回报「已完成，价格 199 / 299 / 399」。报告交上去后，客户发现价格全是编的：子 Agent 没有联网工具，且主 Agent 只保留了它的一句话总结，原始搜索结果留在子 Agent 的上下文里丢失了。请回答：',
      questions: [
        '子 Agent 的上下文隔离在这个例子里带来了什么好处、什么风险？',
        '主 Agent 应在子 Agent 定义和返回契约里写清什么？',
        '主 Agent 怎么验证结果，防止「说完成但其实没做」？'
      ],
      hints: [
        '隔离让中间过程不进主上下文；风险是证据没回来。',
        '每个子 Agent 的 tools、system_prompt、输出格式与证据字段。',
        'schema 校验、来源链接、抽查原始数据、返回证据文件路径或数据行号。'
      ],
      keyPoints: [
        '上下文隔离保护主上下文并支持专长分工，但子 Agent 的中间证据不会自动回传，需要在返回契约中显式要求',
        '子 Agent 定义要写清 tools、system_prompt、输出格式与边界；没有联网工具就不能要求它查实时价格',
        '主 Agent 不能只信「完成」或一句话总结，应要求结构化结论 + 证据（来源、摘录、数据）',
        '验收可结合 schema 校验、抽查原始文件或回运行验证；高风险结论需回退重做或交给用户确认'
      ]
    },
    {
      id: 'C4-2',
      stageId: '4',
      title: '两份互相打架的数据',
      minutes: 12,
      level: 2,
      hooks: '4.3–4.6',
      scenario: '一个多步骤任务：并行派两个子 Agent 查同一市场的两份年度报告，各自得出「增长 12%」和「下滑 3%」，并都给了来源。主 Agent 的另一条并行分支还在重写 TODO；同时有一路反复调用同一个搜索工具 8 次没结果。请回答：',
      questions: [
        '哪些任务可以并行、哪些该串行？为什么？',
        '两份矛盾数据主 Agent 怎么处理？',
        '怎么发现第 3 步卡死并重新规划，而不是继续硬重试？'
      ],
      hints: [
        '共享写入或依赖前一步结果的不要并行。',
        '比较统计口径、时间范围与样本，回原始报告验证，必要时标注冲突。',
        '重复调用次数、步数预算、状态不变 → 停止、改计划或问人。'
      ],
      keyPoints: [
        '独立只读子任务可并行；共享写入、互相依赖或需要同一份中间结果的任务要串行或加锁',
        '冲突处理：核对统计口径、时间范围、样本与来源，回原始数据验证；无法消解时如实标注并交给用户',
        '子 Agent 结果要带证据与未决问题，主 Agent 汇总时做一致性检查，而不是简单拼接取其一',
        '停滞检测：重复工具调用、步数 / token / 时间预算、进度长期不变；触发重新规划（改方法、缩范围）或停下来问人'
      ]
    },
    {
      id: 'C5-1',
      stageId: '5',
      title: '重试把订单扣了两次',
      minutes: 10,
      level: 1,
      hooks: '5.1–5.2',
      scenario: '一个 Agent 负责「下单并扣款」：模型调用偶尔 429，`pay()` 工具偶尔超时。你加了 ModelRetryMiddleware 和 ToolRetryMiddleware 各 3 次重试。结果用户收到两次扣款；另一个任务里，模型因 401 被重试了 3 次后才报错。请回答：',
      questions: [
        'ModelRetry 与 ToolRetry 分别该重试哪些错误？401 为什么不该重试？',
        '为什么 ToolRetry 会让扣款重复？怎么让 pay 具备可重试性？',
        '重试之上还需要什么保护措施？'
      ],
      hints: [
        '429 / 超时可重试，401 是认证错误。',
        '幂等键、请求 ID、先查询订单状态。',
        'HITL、调用上限、去重、对账。'
      ],
      keyPoints: [
        '模型与工具重试都只应针对临时错误（429、503、超时等），401 / 403 / 参数错误重试无效且浪费',
        '扣款工具超时后重试可能重复扣款；写操作必须幂等（幂等键、请求 ID）或先查询订单状态再决定',
        '需要调用次数 / 步数 / 预算上限，避免无限重试与失败循环',
        '高风险、不可逆或扣费操作应加 HITL 人工确认与对账机制；重试参数要有退避与抖动'
      ]
    },
    {
      id: 'C5-2',
      stageId: '5',
      title: '删库前没人点同意',
      minutes: 12,
      level: 2,
      hooks: '5.3–5.6',
      scenario: '你给 Agent 配了 `HumanInTheLoopMiddleware(interrupt_on={"delete_file": ...})` 防止误删，但没有接 Checkpointer；测试时服务重启后无法恢复，开发者图省事把审批改成了自动通过。一次主模型超时触发 ModelFallback，备用模型直接调用了 `delete_file`，删掉了工作目录中的文件。请回答：',
      questions: [
        'HITL 依赖什么组件保存现场？没有 Checkpointer 会怎样？',
        'ModelFallback 切换备用模型时为什么也需要 HITL 与权限层？',
        '给这类流程列三条护栏，并写一个故障演练用例。'
      ],
      hints: [
        'interrupt + Checkpointer + Command(resume=...)。',
        '备用模型同样会调用工具；权限不应随模型变化。',
        '权限白名单、interrupt_on、调用上限、不可逆操作人工确认。'
      ],
      keyPoints: [
        'HITL 需要 Checkpointer 保存中断现场，通过 Command(resume=...) 恢复；没有 Checkpointer 无法可靠暂停与恢复',
        'ModelFallback 只应切换模型，不应绕过权限或 HITL；备用模型同样受工具权限与调用上限约束',
        '护栏包括：工具白名单与参数校验、危险操作 interrupt_on、调用次数上限、备份与只读默认',
        '故障演练需覆盖：删除前触发审批、服务重启后恢复待审批任务、备用模型路径仍被拦截'
      ]
    },
    {
      id: 'C6-1',
      stageId: '6',
      title: '面板上的 token 和账单对不上',
      minutes: 10,
      level: 1,
      hooks: '6.1–6.4',
      scenario: '平台的监控面板显示某任务只用了 1,200 token、3 次工具调用；可模型账单是这个的几倍，用时也比面板显示多 1 分钟。检查发现：监控中间件挂在 `after_model` 才计数，流式输出时响应还没拿到完整用量；工具重试与模型重试都发生在监控层之外；面板每 5 秒轮询一次 state。请回答：',
      questions: [
        'token 和次数为什么对不上？监控应该在哪一层采集？',
        '流式与重试场景下，面板数据怎么才能尽量准确？',
        '要让平台实时显示耗时、工具日志和审批入口，中间件到 UI 的数据怎么走？'
      ],
      hints: [
        'wrap_model_call / wrap_tool_call 的 finally、重试中间件顺序；用量字段在最终响应。',
        '重试也要计数；标明统计口径，必要时以服务端账单为准。',
        '日志 / 数据库 → API / SSE → UI；HITL 用 thread_id + resume。'
      ],
      keyPoints: [
        'after_model 只看到模型返回后的部分信息，流式时用量可能不完整；模型用量应在 wrap_model_call 收集最终响应，工具在 wrap_tool_call 收集',
        '重试中间件包在监控外层会导致漏计；应把监控放外层并在 finally 记录每次尝试与失败',
        '面板应标注统计口径（是否含重试、是否含缓存命中），并用服务端账单做对账',
        '数据通路：中间件写日志 / 数据库 / State，后端用 API 或 SSE 推送，UI 刷新；审批用 thread_id 与 resume 对接'
      ]
    },
    {
      id: 'C6-2',
      stageId: '6',
      title: '只有一次实验的结论',
      minutes: 12,
      level: 2,
      hooks: '6.4–6.6',
      scenario: '你要验证「可靠性增强版比基础版更好」。目前只在一个任务上各跑了 1 次：基础版成功 0 次，可靠版成功 1 次；可靠版耗时多 40%、token 多 55%；同时你把模型也从便宜模型换成了旗舰模型，实验报告写「可靠性中间件让完成率提升 100%」。请回答：',
      questions: [
        '这个实验有哪些控制变量问题？结论该怎么改？',
        '三档 Harness 怎么分？你会怎样安排任务集与重复次数？',
        '六项指标里至少选三项并给出可计算定义，说明还缺什么数据。'
      ],
      hints: [
        '模型是混杂变量；样本量 1 不够。',
        '固定模型与任务，随机化顺序，多任务多次重复，记录失败案例。',
        '异常恢复率 = 恢复成功次数 / 注入异常次数；安全控制有效性 = 正确拦截数 / 违规测试数。'
      ],
      keyPoints: [
        '模型不同是混杂变量，且每个配置只跑 1 次样本不足，不能把差异归因给中间件',
        '三档：基础 / 任务执行增强 / 可靠性增强；固定模型、工具、任务集、提示词与预算，多次重复并随机化顺序',
        '指标至少包含完成率、异常恢复率、安全控制有效性、执行时间、token 消耗；每个指标要有分子、分母与采集方式',
        '结论只写数据支持的：报告差异、波动与失败案例，说明样本量限制与下一步实验，保证可复现'
      ]
    }
  ];

  return {
    meta: {
      appName: '北辰',
    version: '0.6.0',
      delayMaxHours: 48,
      minGapHours: 48
    },
    stages,
    challenges
  };
});
