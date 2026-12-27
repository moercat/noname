# Noname 项目分析

分析基线：`main`，提交 `8bacf20aa4be118c50b573678a53b12bf7e34280`。
游戏核心版本：`1.11.8`，以 `apps/core/package.json` 为准；根包的 `1.0.0` 是工作区版本。
本地目录：`/Users/linhongyi/Developer/noname`。

## 项目定位与规模

《无名杀》是以浏览器技术实现的卡牌策略游戏，仓库同时包含规则引擎、游戏内容、资源、桌面和移动容器，以及辅助服务。

- 使用 pnpm workspace 管理，工作区覆盖 `apps/*`、`packages/*`、`packages/extension/*`。
- 主要技术为 JavaScript、TypeScript、Vite 7 和 Vue 3；桌面容器为 Electron，移动容器为 Capacitor。
- 当前 Git 树包含 15,862 个文件；其中 `.js` 532 个、`.ts` 96 个、`.vue` 4 个，另有 Kotlin、Swift 等原生代码。这是文件数量统计，不是代码行数。
- 当前树的文件内容总计约 1.34 GB，其中 `apps/core/audio`、`image`、`font` 约 1.26 GB。该统计依据 Git 树，不等于实际磁盘占用或传输大小。
- 核对时，`moercat/noname:main` 与 `libnoname/noname:main` 在上述提交完全一致，ahead/behind 均为 0。
- `origin` 的 fetch 和 push 地址均为 `https://github.com/moercat/noname.git`。
- 克隆采用 `--filter=blob:none`，用于按需获取历史文件，并保留当前版本的完整工作树。

## 目录与职责

| 目录                  | 主要职责                                             | 建议入口                                        |
| --------------------- | ---------------------------------------------------- | ----------------------------------------------- |
| `apps/core`           | 游戏引擎、武将、卡牌、模式、UI、图片和音频           | `noname/entry.ts`、`noname.js`                  |
| `apps/core/noname`    | 游戏行为、事件系统、注册表、查询、AI 和 UI           | `game/index.js`、`library/element/gameEvent.ts` |
| `apps/core/character` | 武将包，包含技能、角色数据、翻译、配音映射等         | `standard/index.js`、`standard/skill.js`        |
| `apps/core/card`      | 卡牌属性、选取限制、结算效果与相关技能               | `standard.js`                                   |
| `apps/core/mode`      | 各玩法的选将、开局、胜负与模式规则                   | `identity.js`、`guozhan/index.js`               |
| `apps/electron`       | 桌面窗口、预加载、文件访问和安装包                   | `app/main.ts`                                   |
| `apps/mobile`         | Android / iOS 容器、平台文件接口、资源同步           | `src/preload.ts`、`scripts/sync.ts`             |
| `packages/fs`         | Fastify 本地文件读写与静态资源服务                   | `src/index.ts`、`src/entry.ts`                  |
| `packages/server`     | WebSocket 大厅、房间、消息转发与连接生命周期         | `src/server/createServer.ts`、`src/cli.ts`      |
| `packages/jit`        | Vite 插件、Service Worker 与 TS / Vue 运行时编译支持 | `src/index.ts`、`src/service-worker`            |
| `packages/extension`  | 独立扩展工作区，当前仅有占位文件                     | `scripts/initExtension.ts` 为脚手架入口         |
| `scripts`             | 开发编排、构建聚合、扩展初始化和测试包生成           | `dev.ts`、`build.ts`                            |
| `docs`                | 启动流程、事件模型和技能 API 文档                    | `game-startup-flow.md`、`game-event/index.md`   |

## 启动与对局主线

```text
apps/core/index.html
  -> noname/entry.ts
  -> 平台 preload
  -> boot()
  -> 读取配置，导入模式、武将、卡牌和扩展
  -> 将模式能力混入核心对象，注册游戏内容
  -> 创建 UI arena
  -> 创建根 GameEvent("game")，绑定模式 start
  -> game.loop() / GameEvent.start()
  -> 选将、gameStart、初始发牌
  -> phaseLoop
  -> 各玩家 phase
  -> 准备 / 判定 / 摸牌 / 出牌 / 弃牌 / 结束
  -> 子事件与技能触发不断插入结算
```

`apps/core/noname.js` 集中导出六组核心对象：

| 对象      | 作用                                     |
| --------- | ---------------------------------------- |
| `lib`     | 技能、卡牌、角色、模式、配置和内容注册表 |
| `game`    | 游戏行为 API、导入、联机广播和事件创建   |
| `ui`      | DOM 创建、交互与界面展示                 |
| `get`     | 查询、转换、条件和评估辅助函数           |
| `ai`      | 选择与行为评估                           |
| `_status` | 当前事件、回合、暂停等运行时状态         |

`GameEvent` 是理解引擎的关键。事件具有父子关系以及 `next`、`after` 队列；`waitNext()` 推进子事件。事件实现 PromiseLike，因此 `await player.draw(2)` 等写法会参与引擎调度，不能仅按普通异步函数理解。

事件在执行过程中触发 Before / Begin / End / After 等时机；技能通过角色、来源、目标或全局触发条件匹配，并按座次与优先级安排结算。

`ContentCompiler` 同时保留 Array、Async、Step 三类内容编译器，用于兼容既有内容。新增或重写技能应按仓库规范使用 Async Content；复杂的分段队列等待按文档采用 Array Content。

## 界面、联机与平台边界

主体 UI 仍大量使用 DOM、类实例和传统样式文件。仓库中的四个 Vue 单文件组件主要用于局部界面；界面改动通常还需要检查 `noname/ui`、`layout` 和 `theme`。

`packages/server` 不导入游戏规则引擎。它维护内存中的客户端与房间，通过房主连接转发消息，并处理心跳与断线。联机规则修改应同时检查核心中的状态同步、广播、选择事件和序列化行为，不能只修改大厅服务。

Electron 和 Capacitor 共用游戏核心，通过 preload 或原生桥接补齐文件系统等能力。业务规则应留在核心或扩展内，平台代码负责宿主适配。

正式构建保留引擎模块结构与文件名，并分别构建武将、卡牌、模式；它依赖动态导入、import map 和 JIT 支持。修改构建布局时需要同时考虑扩展加载与离线运行。

## 运行与构建

以下命令均应在本项目根目录执行：

```sh
cd /Users/linhongyi/Developer/noname
pnpm install --frozen-lockfile
pnpm dev
```

- Web 开发入口：`http://127.0.0.1:8081`，依据 `apps/core/vite.config.ts`。
- 文件服务：8089，由根开发脚本启动。
- 独立联机服务：`pnpm -F @noname/server dev`，默认 8082；根 `pnpm dev` 不自动启动它。
- 全量构建：`pnpm build`，先构建核心及前置工作区依赖，再构建扩展，最后将资源合并到根 `dist/`。
- 构建后启动：`pnpm serve`；`pnpm start` 会先构建再启动。
- 核心类型检查与声明生成：`pnpm -F noname build:types`。
- 桌面打包：先完成根构建，再执行 `pnpm -F @noname/electron build:mac` 等平台命令。
- 移动同步：先完成根构建，再执行 `pnpm -F @noname/mobile sync`。

README 声明核心环境为 Node.js `^20.19.0 || >=22.12.0`、pnpm `>=9`；仓库 AGENTS 要求桌面与移动开发使用 Node.js `>=22.12.0`。现有 CI 使用 Node.js 24、pnpm 10。本机读取到 Node.js `v26.15.0`、pnpm `11.25.0`，仅完成版本检查，尚未验证该组合的安装与构建。

## 已发现的问题与维护重点

1. **桌面开发端口不一致。** `apps/electron/app/main.ts` 在开发模式加载 `http://localhost:8080`，而核心 Vite 配置为 8081。桌面 dev 脚本没有覆盖核心端口；该不一致需要在后续运行桌面端时处理。这里只确认了静态配置差异，未进行运行复现。
2. **启动文档端口滞后。** `docs/how-to-start.md` 仍写 8080 和 8089，当前核心配置对应 8081 和 8089。
3. **默认检查范围有限。** 核心包 `lint` 与 `lint:prettier` 仅检查 `noname/**`；武将、卡牌与模式改动需要显式检查对应业务路径。根目录未提供 `test` 脚本；仓库规范要求以真实对局场景进行运行时验证，禁止新增单元测试项目或用例。
4. **事件时序和兼容性是主要维护成本。** 修改技能时需要确认子事件是否已结算、父事件与触发时机是否正确、联机是否同步，以及旧 Step 内容的兼容行为。
5. **静态检查有兼容性放宽。** 根配置开启 `strict`，但关闭 `noImplicitAny`；ESLint 也关闭了 `no-undef` 等检查。不能将 lint 通过等同于所有运行时引用与联机行为正确。

## 后续开发切入点

- 新增或调整武将：先读对应包的 `character`、`skill`、`translate` 文件，以及 `docs/lib-skill-format.md`。
- 新增卡牌：在 `apps/core/card` 定义牌和结算逻辑，检查牌堆与模式兼容。
- 修改玩法：从对应 `mode` 的 start、选将与胜负逻辑进入。
- 定位结算问题：先读 `docs/game-startup-flow.md`、`docs/game-event/index.md`，再追踪 `gameEvent.ts` 和 `content.ts`。
- 开发独立扩展：使用 `pnpm init:extension`，通过公开引擎 API 接入 `packages/extension` 工作区。
- 新写技能使用 `async content(event, trigger, player)`，按实际依赖等待子事件；支持对象参数的 Player 方法优先传具名参数。
- 联机需要序列化的业务回调应遵守仓库的模块作用域限制，避免依赖传输后丢失的模块闭包变量。

## 本次海克斯肉鸽原型

已在本地分支 `feat/hexrogue-mode` 加入独立模式 `hexrogue`，入口为 `apps/core/mode/hexrogue.js`。当前闭环包括：

- 选一名武将作为试炼英雄；
- 与随机武将进行连续单挑；
- 击败对手后从技能和符文中选择永久强化；
- 每次胜利后固定出现三个奖励选项，使用文本卡片进行三选一；
- 符文支持重复获得并叠加层数；
- 每三关提高敌方体力上限；
- 在本地存档保存当前关数、英雄和强化列表，可在重新进入时继续；
- 主角死亡时结束本轮，重新开始时清除未完成的本轮存档。

关卡之间直接进入下一场战斗，不使用地图节点或路线选择。

该原型复用了现有的 `GameEvent`、`phaseLoop`、Player 技能、标记、选项对话和 `game.save` 接口。

第二个独立模式 `tavern` 已加入，入口为 `apps/core/mode/tavern.js`。当前版本提供完整的单机酒馆战棋原型：

- 开局从曹操、诸葛亮、吕布中选择一名英雄，并应用额外金币、免费刷新或战斗攻击力被动；
- 回合金币、刷新酒馆、锁定酒馆、招募随从、出售随从、升级酒馆和购买装备，玩家最多保留 5 个上阵位；
- 20 名基础随从，包含魏、蜀、吴、群四种种族，按酒馆等级解锁；
- 同名随从收集三张后自动合成金色随从，攻击和生命翻倍并提升酒馆等级标签；
- 种族羁绊按 2/4 名同族随从提供全阵容攻击与生命加成；
- 装备以三选一方式购买，并为指定随从叠加攻击和生命属性；
- 双方阵容自动战斗、英雄生命值结算以及回合间保留玩家阵容；
- 使用固定酒馆和直接进入战斗的流程，不包含地图节点、路线选择或联网。

## 验证范围

Git 克隆已成功完成（退出码 0）；已核对全部 15,862 个跟踪文件均存在。当前工作树包含本次新增的海克斯肉鸽与酒馆战棋模式、模式注册配置和分析文档。项目连同 `.git` 实际占用约 2.5 GB。

本次分析基于仓库说明、工作区配置、开发与构建脚本、启动装配、事件编译与调度、标准武将包、UI、联机服务以及平台入口等代表性源码。

未逐个审计全部技能、卡牌与原生平台实现。酒馆战棋模式已完成浏览器冒烟测试，覆盖英雄选择、商店展示、招募随从、锁定酒馆、装备选择、自动战斗、武将立绘卡片，以及移动端弹窗居中和对称布局；海克斯试炼模式已完成构建和菜单注册检查，尚未完成完整通关回归。新增模式已通过 `node --check`、ESLint、Prettier 和 `git diff --check`；仓库全量 TypeScript 检查仍会报告大量既有类型错误，新增模式已加到静态检查范围并不再产生该文件的类型报错。

分析文档和两个模式是本次新增的本地文件；未执行远端写入。
