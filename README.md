# 北辰 · Polaris

把想做的事拆成一条走得完的任务路线：一次只完成一个任务，用自己的话通过小验证，再用阶段试炼和限时挑战检验自己是不是真的会了。进步不看花了多久，看完成了什么、能讲清什么。

自用桌面应用（Electron + 原生 JavaScript，本地数据，手绘线稿大肥鱼图标），也是可写进简历的个人项目。

仓库地址：<https://github.com/YiLeina-yamingyu/polaris>

![任务路线](docs/screenshots/03-learn-fresh.png)

| 任务小验证 | 已解锁的限时挑战（手动开始） |
| --- | --- |
| ![任务小验证](docs/screenshots/04-verify-modal.png) | ![限时挑战](docs/screenshots/08-challenge-ready.png) |
| **能力边界 · 星图** | **设置** |
| ![能力边界星图](docs/screenshots/12b-star-hover.png) | ![设置](docs/screenshots/14-settings.png) |

## 它现在能做什么（v0.6）

- **完整任务路线**：7 个阶段、40 个任务、7 场阶段试炼、16 道限时挑战全部就位——`开机（3）→ 最小 Agent（7）→ Harness 骨架（6）→ 上下文与执行环境（6）→ 规划与子 Agent（6）→ 可靠性与人工干预（6）→ 平台与实验（6）`。每个任务一行「做完能……」，也都有对应的小验证题库。
- **任务小验证**：点任务方框后，先用自己的话回答一道验证问题（不看材料）；AI 按验证要点判定通过 / 不通过，并给分数、答到的点和漏掉的点。通过才写入完成记录与验证证据（页面显示「验证 N 分」），没通过可以重答。
- **撤回**：已完成的任务旁边有「撤回」按钮：清除完成时间与证据，进度退回；因它产生的挑战门槛解锁回滚（如果这个门槛的挑战已经开过，门槛保留）。重新完成要再过一次小验证。**试炼进行中也可以撤回**；撤回后要先把任务重新验证完成，试炼才能通过。
- **首次引导**：第一次启动会出现 4 步动画引导（路线 → 小验证 → 可见与撤回 → 挑战手动开始），可跳过；设置页有「再看一遍新手引导」。
- **阶段试炼**：完成本阶段全部任务后解锁。AI 考官三轮追问（复述 → 追问 → 迁移），通过后写入能力边界，并解锁下一阶段；没过可以重约。进行中的试炼可以点「放下这次试炼」清空后重新开始。
- **限时挑战**：任务进度到阶段的 1/3 和 2/3 时只「解锁」一场，不会自动开始、不弹通知、不计时；到挑战页点「开始挑战」才开始倒计时。每个门槛按顺序对应题库中的题目；可用 3 条提示（每条少一颗星），交卷后由 AI 按评分要点判 `pass / partial / fail`，并给分与反馈；同一时间只允许一场进行中。
- **能力边界**：每条已通过试炼 = 一条「我能做什么」的证据，不从时长或打卡数换算。顶部是**能力星图**：40 个任务对应 40 颗星，按 7 个阶段分成 7 簇星群；完成并通过验证就点亮；鼠标悬停时星星放大，显示能力成就名、任务标题与点亮时间。
- **界面**：冷蓝玻璃主题（深色侧栏 + 深色卡片 + 蓝色主按钮），深色环境下比暖橙更耐看；保留流程里的即时反馈与轻动画。
- **设置**：模型 / Base URL / API Key（系统安全存储加密，不写明文）、怎么用北辰（重看引导）、检查更新、数据目录 / 退出应用。
- **数据**：全部保存在本机 `%APPDATA%\polaris\state.json`，`TQ_DATA_DIR` 可覆盖。旧版本 state 会自动迁移：旧通知设置移除、任务补上证据字段、旧的 `scheduled/notified` 挑战记录丢弃（已解锁的门槛保留为可手动开始）。首次启动仍会从旧目录 `%APPDATA%\thesis-quest\state.json` 复制一次旧数据；损坏的 state 文件不会静默丢弃，会先备份。
- **独立桌面版**：已安装到 `%LOCALAPPDATA%\Programs\Polaris\Polaris.exe`，桌面和开始菜单都有「北辰」快捷方式，图标是那条手绘线稿大肥鱼；可从 Windows「应用」里卸载。
- **自动更新**：启动 2.5 秒后以及之后每 60 秒检查更新源；发现新版本会下载、校验并显示右上角更新条，点「更新并重启」后自动替换文件并重新打开。设置页也能手动检查。

规则细节见 [阶段 0–6 任务与试炼题库](docs/阶段0-6-任务与试炼题库.md)。

## 启动

依赖已经装好（Electron 43.3.0）。在本目录：

```powershell
pnpm start
# 或者：用任意 Node 24 运行
node scripts/launch.js
```

也可以双击根目录的 `start.cmd`，或桌面上的「北辰」快捷方式。

### API Key 与演示模式

- 默认是**真实模式**：调用 `https://api.deepseek.com` 的 `deepseek-chat`。
- API Key 来源优先级：流程环境变量 `DEEPSEEK_API_KEY`（也兼容 `OPENAI_API_KEY`）→ 设置在「设置 → 模型」里保存的加密 Key。
- 在 Windows 上，`scripts/launch.js` 会从当前用户的注册表环境变量里补读 `DEEPSEEK_API_KEY`（不打印、不写日志），所以从开始菜单/快捷方式启动也能直接用。
- 没有 Key 时也可以起 UI，但发不出 AI 请求；想在无 Key 下体验完整流程，用演示模式：

```powershell
$env:TQ_LLM = 'mock'
pnpm start
```

演示模式的任务验证与考官评分是固定规则，只用于开发和测试，不代表真实模型水平。

### 两个本机坑（launcher 已处理）

1. 某些启动器（包括本机的 DeepSeek Harness 桌面壳）会设置 `ELECTRON_RUN_AS_NODE=1`，导致 Electron 退化成 Node，窗口不打开。launcher 会删除这个变量。
2. 本机 Electron 位于含中文的目录时 Chromium 启动崩溃。launcher 优先用 ASCII 路径下的 Electron（`~/.dsh/electron/electron.exe`），否则把本地运行时复制到 `%LOCALAPPDATA%\polaris\electron-<version>`，再启动。

## 独立版、安装与自动更新

已安装位置：`%LOCALAPPDATA%\Programs\Polaris\Polaris.exe`。`release\Polaris\` 是同一份免安装独立版。

日常更新流程：

1. 改完代码，把 `package.json` 的 `version` 调高（例如 `0.2.2` → `0.2.3`）。
2. 生成新版本与更新包：`pnpm run build -- --notes "这次改了什么"`。它会写好 `updates\polaris-<version>-app.zip` 和 `updates\manifest.json`，默认构建还会把最新更新源同步到 `%APPDATA%\polaris\feed\`。
3. 已安装的旧版本在启动后自动检查；设置页也能点「检查更新」。准备好后右上角会出现更新条，点「更新并重启」即可。

![发现新版本](docs/screenshots/15-update-ready.png)

- 更新源默认是 `%APPDATA%\polaris\feed\manifest.json`（可用 `TQ_UPDATE_FEED` 覆盖）。这份清单由 `pnpm run build` / `pnpm run ship` 自动同步；`--update-only --feed-dir <目录>` 只写指定目录，方便测试更新流程。
- 更新包只含 `package.json`、`src\`、`assets\`，在 ASCII 临时目录里用 tar 打包（bsdtar 不认中文路径），下载后校验 sha256；应用退出后由更新助手 robocopy 覆盖 `resources\app` 并重新启动。
- 更新助手通过 Explorer 启动：直接挂成 Electron 子进程的话，应用退出时它会被 Job Object 一起杀掉，更新就停在一半。
- 开发模式（`pnpm start`）不参与自动更新，只有安装版/独立版会检查。
- 图标来源是 `assets/icon-source.svg`（一条手绘线稿大肥鱼）。`scripts/make-icon.py` 用 Edge 无头模式把它渲染成透明位图，再用 Pillow 合成米白圆角方块，导出 `assets/icon.png`、`icon.ico`、`tray.ico`：快捷方式、窗口、托盘都用这套图标；exe 本身保持 Electron 原样不改写——本机 Windows Smart App Control 会拦截哈希被改过的未签名 Electron（报 `An Application Control policy has blocked this file`），所以 exe 属性里的图标/版本会显示 Electron 自己的。

## 测试

```powershell
# 单元测试：store 规则 + AI mock / 请求格式 / 错误映射 + 自动更新（24 个）
node --test test/*.test.js

# 端到端（mock，CDP 驱动真实窗口）
Remove-Item -Recurse -Force .e2e-data -ErrorAction SilentlyContinue
$env:TQ_LLM = 'mock'
$env:TQ_DATA_DIR = (Join-Path (Get-Location) '.e2e-data')
node scripts/launch.js --remote-debugging-port=9333    # 保持运行
# 另开一个终端：
node scripts/e2e.mjs
```

E2E 覆盖：首次 4 步引导 → 任务路线初始状态 → 任务验证失败/通过/撤回/重做 → 三个任务完成（门槛只解锁、不自动开始）→ 手动开始挑战/倒计时/提示/作答/交卷 → 评分结果与历史 → 试炼中撤回/重做任务 → 放下试炼并重新开始 → mock 试炼 5 轮通过 → 能力边界 40 星 / 7 簇星图与悬停成就 tooltip → 阶段 1 解锁 → 设置页与重看引导 → `state.json` 持久化。截图输出在 `.e2e-artifacts/shots/`。

## 目录

```
src/
  main/
    main.js      主进程：窗口、托盘、IPC、后台定时器
    update.js    自动更新：检查源、下载校验、暂存、替换助手
    store.js     状态机：任务/验证证据/撤回/试炼/挑战/能力边界/迁移与持久化
    ai.js        AI 任务验证、考官与评分（真实请求 + 演示模式）
    preload.js   contextBridge：白名单 IPC
  renderer/
    app.js       视图与交互（任务路线 / 限时挑战 / 能力边界 / 设置 / 引导与验证弹窗）
    index.html, styles.css
  shared/
    content.js   阶段、任务、验证题库、试炼、挑战题库
docs/            任务与试炼题库（可读版）
docs/screenshots/ 界面截图（README 引用）
scripts/
  launch.js      启动器（处理环境变量与 Electron 路径问题）
  launch-hidden.vbs  桌面快捷方式用的无控制台启动脚本
  e2e.mjs        CDP 端到端测试
  build-app.mjs  打包独立版、安装到本机、生成更新包与清单
  make-icon.py   生成图标（从 assets/icon-source.svg）
test/            node:test 单元测试（store / ai / update）
release/         打包产物（Polaris 独立版，已 gitignore）
updates/         自动更新包与 manifest.json（构建产物，已 gitignore）
```

## 状态机要点

- **任务**：本阶段未通过试炼时可以完成（包括试炼进行中）；完成前必须通过小验证（写入证据），否则不写入。
- **撤回**：清除 `doneAt` 与证据；回滚该任务贡献且尚未开过挑战的门槛；重新完成要再验证一次。试炼进行中也可撤回，但试炼要看全部任务是否完成，撤回后需先补完才能通过。
- **解锁**：到阶段阈值（0 阶段是第 1、2 个任务；1 阶段是第 3、5 个任务；2–6 阶段是第 2、4 个任务）只写入 `thresholdFired`，不生成挑战记录；同一时间只允许一场进行中的挑战（`accepted` / `grading`）。
- **试炼**：全部任务完成才能开始；最多 6 次回答；每轮 AI 返回 `ask` 或 `verdict`，第 6 次强制要求 verdict；通过只写一次账本；可随时「放下这次试炼」清空本轮会话（任务状态不受影响）；通过前会再次确认全部任务已完成。
- **挑战**：`accepted → grading → submitted / expired`。每个门槛按顺序对应题库中同序号的题目（该题用过则取第一道未用过的）；点开始后 `expiresAt = 开始时间 + 题目限时`；交卷时若已超时直接判过期。通过且未用提示得 3 星，每用一条提示少 1 星。
- **崩溃恢复**：`grading` 状态回到 `accepted`；试炼最后一条未获回复的用户消息会被回滚；加载时过期的 `accepted` 挑战直接记为 `expired`。

## 已知边界 / 下一步

- 首次引导是手绘图标 + CSS 动画，没有语音/视频；以后可以换成视频或更丰富的动画。
- 任务验证与评分依赖模型输出的 JSON；演示模式只是关键词规则，不代表真实模型水平。
- 没有账号、云同步、移动端；单机单用户。
- 自动更新目前只面向 Windows：更新源是本地文件或静态 HTTP 清单，没做差量更新；更新后需要重启应用。
- 下一步候选：让任务验证支持多轮追问；导出/导入学习数据；挑战结果与能力边界的时间线；做正式的图形安装器（目前是复制独立版 + 快捷方式 + 卸载脚本）。
