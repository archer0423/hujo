# Launcher — 启动器结点

## 设计思路

### 定位

Launcher 是 hujo 的启动编排层，负责三件事：① 持有并定型应用元信息（名称、版本、构建档位、支持语言、用户空间）；② 在首个场景启动时装配场景骨架（Scene/Mnt/Root/Canvas/Stage/UiCamera），并对外发布这些引用；③ 把引擎生命周期事件（前后台切换、退出、低内存）转译为 Affair 事件广播给全部结点。它是大多数结点的隐式依赖——GUI、悬停、声音等都要从它这里取舞台引用。

### 核心抽象

```
Launcher (Knot)
  ├── options: LauncherOptions          配置（attach 后冻结）
  ├── EVENT                             五个系统事件常量（app@* 前缀）
  ├── 元信息只读字段                     app / version / build / isDev…isRelease / workspace / supportedLanguages
  ├── 场景引用只读字段                   scene / root / mnt / canvas / cameraUi / stage
  └── 运行状态                           __runningLogic ∧ __runningInternal → running
```

- **元信息字段** — `_attach` 期间由配置与 URL 覆写共同决定，之后全程只读
- **场景引用字段** — 仅在首个场景启动时装配一次（`Director.EVENT_BEFORE_SCENE_LAUNCH`），单场景架构约束；场景启动前为 `null`，消费方需防护
- **运行状态** — 双开关设计：`__runningInternal` 由系统事件（HIDE/SHOW）驱动，`__runningLogic` 由业务 `pause()`/`resume()` 驱动，`running` 取两者与

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Registered: ioc.register(Launcher, options)
    Registered --> Attaching: ioc.attach(app)\n合并默认值\nURL 覆写（浏览器且 Dev/Alpha）
    Attaching --> Attached: 首个场景启动\n装配 scene/mnt/root/canvas/stage/cameraUi\n通知 STAGE_READY\n冻结 options
    Attached --> Background: Game.EVENT_HIDE\n通知 ENTER_BACKGROUND
    Background --> Attached: Game.EVENT_SHOW\n计算 elapsed\n通知 ENTER_FOREGROUND
    Attached --> Detached: detach()\n移除全部引擎监听
```

`attach()` 幂等：已在进行或已完成时直接返回既有 `Action` 的结果。场景已存在（`director.getScene()` 非空）则立即装配，否则挂 once 监听等首个场景。

### 数据流

```mermaid
flowchart LR
    O["link(options)"] --> D["Override 默认值\nApp/Version/Build/Language/Workspace"]
    D --> U{"浏览器且\nDev/Alpha?"}
    U -- 是 --> Q["GetQueryString()\n白名单 + 保留键过滤\ndecodeURIComponent 注入 options"]
    U -- 否 --> F
    Q --> F["定型: 暴露只读字段\nthis.options = options"]
    F --> S{"场景已启动?"}
    S -- 是 --> A["__onSceneLaunch"]
    S -- 否 --> W["director.once(BEFORE_SCENE_LAUNCH)"]
    W --> A
    A --> R["STAGE_READY"]
    F --> E["game.on(HIDE/SHOW/CLOSE/LOW_MEMORY)\n→ affair.sys 通知"]
```

### 关键决策

- **配置三来源叠加**：默认值（`Override` 原地合并，先复制避免变异调用方对象）→ `link` 传入的配置 → URL 查询串覆写。优先级从低到高，URL 覆写仅在浏览器且 `build` 为 Dev/Alpha 时生效，保证线上版本参数不可篡改。
- **URL 覆写双重防线**：`LAUNCHER_RESERVED_KEYS`（`app`/`version`/`build`/`language`）无论是否进白名单都拒绝注入；`__proto__`/`constructor`/`prototype` 危险键一律跳过，防原型污染。默认白名单只有 `workspace`，扩展必须显式声明 `allowedUrlKeys`。
- **装配一次**：场景引用仅在首个场景启动时装配并发出 `STAGE_READY`，此后不再重装——单场景架构下引用始终有效，避免了场景切换导致的引用失效问题。
- **缺失即抛错**：`Canvas` 节点、`Canvas` 组件、`Camera` 子节点任一缺失直接抛错中止装配，把配置错误暴露在启动期而非运行期；`Mnt`/`Stage` 则自动补建，降低接入成本。
- **elapsed 只计完整往返**：`__timingPause` 仅在 HIDE 时置位、SHOW 时结算，首次启动的 SHOW 不产生垃圾值；未经历完整 hide→show 往返时 `elapsed` 恒为 0。
- **事件转译而非直连**：业务只监听 `affair.sys` 上的 `app@*` 事件，不直接挂 `game`/`director`，由 Launcher 统一管理引擎监听的注册与注销（`detach` 时全部移除，QUIT 时额外 `targetOff` 兜底）。

### 依赖关系

- `affair`（`deps` 声明）：所有系统事件经 `affair.sys.notify` 广播
- Cocos 引擎：`director`（场景启动事件）、`game`（HIDE/SHOW/CLOSE/LOW_MEMORY）、`Scene`/`Node`/`Canvas`/`Camera`/`Widget`/`Layers`
- 上游消费者：`Hovering`（取 `launcher.root` 作监听根）、`Sound`、`GuiAspect`、`GuiMask` 均声明 `launcher` 依赖

---

## 使用手册

### 注册

```ts
import { Launcher, Build, ioc, type Knot } from '@hujo/index';
import { sys } from 'cc';

ioc.register(Launcher, {
  app: 'my-game',
  version: '1.0.0',
  build: Build.Dev,
  language: [sys.Language.CHINESE, sys.Language.ENGLISH],
  // workspace: 'default',        // 可选，默认 'default'
  // allowedUrlKeys: ['debug'],   // 可选，追加 URL 覆写白名单
});

const app = new App(); // 类内 declare launcher: Launcher
await ioc.attach(app as unknown as Record<string, Knot>);
```

`bootstrap` 应在首个场景启动前调用（如启动脚本的模块顶层）。若在场景已启动后才 `attach`，会立即对当前场景装配。

### 读取应用元信息

```ts
import { Build, ioc } from '@hujo/index';

const launcher = ioc.resolve(Launcher);

launcher.app;                       // 'my-game'
launcher.version;                   // '1.0.0'
launcher.build;                     // Build.Dev
launcher.isRelease;                 // false（另有 isDev/isAlpha/isBeta/isCandidate）
launcher.isBuildOf(Build.Release);  // 等价于 build === Build.Release
launcher.workspace;                 // 'default' 或 URL 覆写值
launcher.supportedLanguages;        // [CHINESE, ENGLISH]
launcher.isLanguageSupported(sys.Language.JAPANESE); // false
```

### 监听系统事件

所有事件走 `affair.sys` 渠道：

```ts
import { Launcher, ioc } from '@hujo/index';

const { affair, launcher } = app;

affair.sys.add(Launcher.EVENT.ENTER_BACKGROUND, () => {
  launcher.pause(); // 后台时暂停业务逻辑
}, this);

affair.sys.add(Launcher.EVENT.ENTER_FOREGROUND, () => {
  const away = launcher.elapsed; // 后台滞留时长（ms），断线重连等场景用
  launcher.resume();
}, this);

affair.sys.add(Launcher.EVENT.LOW_MEMORY, () => {
  // 立即释放缓存；此通知无节流，处理要快
}, this);

affair.sys.add(Launcher.EVENT.QUIT, () => {
  // 退出前落盘最后一次存档
}, this);
```

### 访问场景骨架

```ts
import { Launcher, ioc } from '@hujo/index';

const launcher = ioc.resolve(Launcher);

// 场景启动前这些字段为 null，需防护
if (!launcher.stage) return;

launcher.stage.addChild(uiNode);   // 全屏舞台（UI_2D 层，Widget 四边对齐）
launcher.mnt.addChild(markerNode); // 挂载节点（NONE 层，场景第 0 位）
launcher.cameraUi;                 // UI 相机（取自 Canvas 下名为 Camera 的节点）
```

或等场景就绪后再消费：

```ts
affair.sys.add(Launcher.EVENT.STAGE_READY, () => {
  // stage/mnt/root/canvas/cameraUi 此刻全部可用
}, this, true); // once
```

### 暂停 / 恢复

```ts
launcher.pause();    // __runningLogic = false → running 变 false
launcher.resume();   // __runningLogic = true
launcher.running;    // __runningInternal && __runningLogic
```

`running` 同时受系统前后台事件与业务调用影响，适合做「整体是否活跃」的判断入口。

### 开发期 URL 覆写

浏览器中 Dev/Alpha 构建可用查询串覆写白名单内的配置：

```
http://localhost:7456/?workspace=tester-01&debug=1
```

```ts
ioc.register(Launcher, {
  app: 'my-game',
  version: '1.0.0',
  build: Build.Dev,
  language: [sys.Language.CHINESE],
  allowedUrlKeys: ['debug'], // 把 debug 加入白名单
});

// attach 后
ioc.resolve(Launcher).workspace; // 'tester-01'
```

### 配置项

| 项 | 类型 | 必填 | 默认 | 说明 |
|----|------|:----:|------|------|
| `app` | `string` | ✅ | `'hujo'`（兜底） | 应用名称 |
| `version` | `string` | ✅ | `'1.0.0'`（兜底） | 应用版本号 |
| `build` | `Build` | ✅ | `Build.Dev`（兜底） | 构建档位：`dev`/`alpha`/`beta`/`candidate`/`release` |
| `language` | `LanguageType[]` | ✅ | `[CHINESE, ENGLISH]`（兜底） | 支持的语言列表 |
| `workspace` | `string` | — | `'default'` | 用户空间标识，区分独立数据的用户空间；Dev/Alpha 浏览器端可经 URL 覆写 |
| `allowedUrlKeys` | `string[]` | — | `[]` | 在默认白名单（`workspace`）基础上追加可经 URL 覆写的键 |

### 事件一览

| 事件常量 | 值 | 触发时机 |
|----------|----|----------|
| `Launcher.EVENT.ENTER_BACKGROUND` | `app@enter-background` | `Game.EVENT_HIDE`（退到后台） |
| `Launcher.EVENT.ENTER_FOREGROUND` | `app@enter-foreground` | `Game.EVENT_SHOW`（回到前台） |
| `Launcher.EVENT.QUIT` | `app@quit` | `Game.EVENT_CLOSE`（应用退出） |
| `Launcher.EVENT.LOW_MEMORY` | `app@low-memory` | `Game.EVENT_LOW_MEMORY`（低内存告警） |
| `Launcher.EVENT.STAGE_READY` | `app@stage-ready` | 首个场景装配完成 |

### 典型场景

多环境数据隔离——开发期给每个同事独立存档空间，无需改代码：

```ts
// 张三启动 http://localhost:7456/?workspace=zhangsan
// 李四启动 http://localhost:7456/?workspace=lisi
const launcher = ioc.resolve(Launcher);
const doc = ioc.resolve(Archive).create(`${launcher.workspace}-settings`, fields);
```

版本档位分支——调试工具只在开发/测试构建初始化：

```ts
if (launcher.isBuildOf(Build.Dev) || launcher.isBuildOf(Build.Alpha)) {
  initDevTools(launcher.stage);
}
```

---

## 注意事项

- `bootstrap`（`ioc.attach`）必须在首个场景启动前调用；Launcher 靠 `EVENT_BEFORE_SCENE_LAUNCH` 完成装配，且 `attach` 是等场景的异步操作，不要假设 `attach()` 返回后场景字段立即可用——应判空或监听 `STAGE_READY`。
- 场景必须包含名为 `Canvas` 的根节点（挂 `Canvas` 组件）且其下有名为 `Camera` 的子节点（挂 `Camera` 组件），缺一 `attach` 直接抛错；`Mnt` 与 `Stage` 缺失时会自动创建，无需手摆。
- `scene`/`root`/`mnt`/`canvas`/`cameraUi`/`stage` 仅在首个场景启动时装配一次（单场景架构约束），`STAGE_READY` 也只发一次；一旦切换场景这些引用不会更新，多场景项目需自行处理。
- URL 覆写只在浏览器环境且 `build` 为 Dev/Alpha 时生效，Beta/Candidate/Release 构建完全忽略查询串；`app`/`version`/`build`/`language` 是保留键，任何情况下不可经 URL 注入，扩展白名单（`allowedUrlKeys`）也绕不过。
- URL 覆写的值经 `decodeURIComponent` 后以字符串写入 `options`，只能覆盖白名单内的简单字符串语义配置，不要指望注入数值或对象。
- `options` 在 `attach` 成功后被 `Object.freeze`：运行期直接改 `launcher.options.xxx` 静默无效，动态配置应走其他结点的机制。
- `elapsed` 只在经历完整 HIDE→SHOW 往返后才有值（ms），其余时刻恒为 0；首次启动的 SHOW 不会产生垃圾值，但也不能用它判断「是否首次回前台」。
- `pause()` 只关 `__runningLogic`，系统层面的后台切换独立控制 `__runningInternal`；恢复时务必配对调用 `resume()`，否则 `running` 永远为 `false`。
- `LOW_MEMORY` 通知无节流，且触发时引擎帧驱动的巡检节流已不可靠——处理器内应立即释放内存，不要排队等下一帧。
- `QUIT` 事件触发后 Launcher 会对 `game`/`director` 做 `targetOff`，之后再挂引擎监听不会再收到 Launcher 转译的事件；退出落盘逻辑应挂在 `app@quit` 上而非引擎 `CLOSE`。
- Launcher 依赖 `affair`（`deps: ['affair']`），`ioc.register(Affair, {})` 必须先于 Launcher 注册，否则 `attach` 阶段解析依赖失败。
- 各结点引用 Launcher 应通过 `declare public readonly launcher: LauncherApi` 声明（由 IoC 注入），不要手动 `new Launcher()`——构造器之外的字段全部在装配期写入。
