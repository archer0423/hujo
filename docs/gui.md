# Gui — 图形界面系统结点

## 设计思路

### 定位

Gui 是 hujo 的界面层，负责视图的注册、加载、打开、关闭、缓存与焦点管理。它把界面拆成「层级（Layer/Aspect）→ 视图（View）→ 呈现器（Presenter）」三层：层级决定叠放与互斥规则，视图持有节点与结构引用，Presenter 承接全部业务逻辑（MVP 模式）。Gui 自身不实现任何具体界面，只提供调度框架。

### 核心抽象

```
Gui (Knot)
  ├── __registry: Map<uri, CargoGuiItem>   视图注册表
  ├── __requests: Map<uri, Promise>        打开请求去重
  ├── __lru: LRU<uri, GuiViewApi>          视图缓存
  └── 层级切片 (GuiLayerAspect 子类，每个 GuiLayer 一个)
        ├── world / menu / screen / popup / dialog
        └── toast / trumpet / lead / load / transition / alert / top

GuiView (MVP:V)
  ├── root: Node                预制体实例根节点
  ├── _schema: S                按 GuiStructSchema 构建的节点/组件引用表
  └── _presenter                持有的 Presenter

GuiPresenter (MVP:P)
  └── view                      反向持有 View，业务回调入口
```

- **Gui** — 调度中枢：注册校验、请求去重、资产加载/实例化、LRU 缓存、遮罩刷新与焦点切换。
- **GuiLayerAspect**（`aspect.ts`）— 层级抽象基类：维护该层的视图栈（`Map<id, view>`）、根节点、开/关前置校验与开/关动画钩子。`GuiWorld` 等十二个子类各自实现 `layer`、`preOpen`、`preClose`。
- **GuiView** — 视图：构建 schema、绑定按钮事件并转发给 Presenter、提供进入/退出回调。
- **GuiPresenter** — 呈现器：`init`/`deinit` 管理生命周期，`_onClick`/`_onPress`/`_onHold`/`_onHover` 承接交互，`_doEnter`/`_didEnter`/`_doExit`/`_didExit` 承接转场。

### 视图层级

`GuiLayer` 枚举定义渲染叠放顺序（值小的在下层）：

| 层级 | 用途 | 特性 |
|------|------|------|
| `World` | 地图等世界内容 | 全屏，可叠加 |
| `Menu` | 一级界面（主城） | 全屏，同时只允许一个，打开时清空 Screen/Popup/Dialog |
| `Screen` | 二级界面（角色） | 全屏，栈式，打开时清空 Popup/Dialog |
| `Popup` | 三级小窗（购买物品） | 非模态，栈式，缩放进出场动画 |
| `Dialog` | 模态弹窗（支付确认） | 模态，栈式 |
| `Lead` | 新手引导 | 引导层 |
| `Toast` | 轻量提示 | 自动消失 |
| `Trumpet` | 全服通告（小喇叭） | 通告层 |
| `Load` | 加载中 | 打开时清空 Screen/Popup/Dialog |
| `Transition` | 场景转场 | 转场层 |
| `Alert` | 紧急弹窗（断线、维护） | 最高优先级模态 |
| `Top` | 顶层 | 恒在最上 |

### 生命周期

结点本身遵循 `Knot` 的 `link` → `attach` → `detach`（attach 时按 `deps` 顺序连接依赖，options 定型为不可变对象）。视图的完整一次开关：

```mermaid
flowchart TD
    A["gui.open(uri, args)"] --> B{同 uri 请求进行中?}
    B -- 是 --> R["复用同一 Promise"]
    B -- 否 --> C["校验 uri / 注册项 / layer / alias / view / presenter / schema"]
    C -- 失败 --> F["warn + return false"]
    C --> D["层切片 preOpen(uri)"]
    D -- false --> F
    D --> E{LRU 缓存命中?}
    E -- 是 --> H["didOpen(cached, args)"]
    E -- 否 --> G["cargo.load(uri) → instantiate → new View(root, schema, presenter)"]
    G --> I["blur() 上一个顶层视图失焦"]
    I --> H
    subgraph didOpen
      H --> J["分配 id、注入 args、入栈、root 挂到层根"]
      J --> K["gui.refreshMask()"]
      K --> L["view.setup()：BuildSchema + presenter.init（仅首次）"]
      L --> M["层 _onDidOpenBegan → view.onEnterBegan → onEnterEnded → 层 _onDidOpenEnded"]
      M --> N["view.open()"]
    end
    N --> OK["return true"]

    O["gui.close(view)"] --> P["层切片 preClose(view)"]
    P -- false --> X["return false"]
    P --> Q["didClose：出栈 → _onDidCloseBegan → onExitBegan → onExitEnded → _onDidCloseEnded → 移出父节点 → refreshMask"]
    Q --> T{lru?}
    T -- 是 --> U["__lru.set(uri, view)"]
    T -- 否 --> V["cargo.deinstantiate(root)"]
    U --> W["focus() 聚焦新顶层"]
    V --> W
```

Presenter 生命周期：`init` > `_doEnter` > `_didEnter` > `_doExit` > `_didExit` > `deinit`。其中 `deinit` 只在视图被释放（非 LRU）或下次 `setup` 前的清理路径上由 `_deinit` 触发。

### 数据流

```mermaid
flowchart LR
    U[用户输入] -->|bindClick/Press/Hold/Hover| V[GuiView]
    V -->|_onClick 等回调| P[GuiPresenter]
    P -->|业务请求| M[Model / Service]
    P -->|_schema 引用| N[Node / Component]
    P -->|view.close() / gui.open()| G[Gui 调度]
    G -->|args 注入 _args| V
```

- 交互事件由 View 统一绑定，回调一律落在 Presenter；View 不写业务。
- 打开参数 `args` 由 Gui 注入 `view._args`，Presenter 经 `this.view` 读取。
- 视图关闭自身统一走 `view.close()`（内部转 `Gui.close`），保证走完层级校验、动画与缓存/释放分支。

### 关键决策

- **打开请求去重**：`__requests` 保证同一 uri 并发 `open` 只触发一次加载，所有调用者共享结果。
- **LRU 视图缓存**：注册项 `lru: true` 的视图关闭后进缓存而非销毁，再次打开跳过加载与 `presenter.init`；容量由 `GuiOptions.lru`（默认 3）控制。
- **全栈 back**：`Gui.stack` 只聚合 Screen + Popup + Dialog 三层，`back()` 关闭栈顶——World/Menu 等常驻层不参与返回逻辑。
- **焦点与遮罩单一来源**：`focus`/`blur`/`refreshMask` 均按 Alert > Dialog > Popup > Screen > Menu 的优先级取各层栈顶，遮罩显示与焦点始终指向同一视图。
- **层级互斥下沉到切片**：Menu 打开时关闭 Screen/Popup/Dialog、Screen 打开时关闭 Popup/Dialog 等规则写在各 Aspect 的 `preOpen`/`_onDidOpenBegan`，Gui 不硬编码层级规则。
- **Property 注入**：`uri`/`root`/`layer`/`id`/`alias` 通过 `SetProperty` 在实例化后注入，View 构造函数只收节点、结构与 Presenter 工厂，便于资产驱动。

### 依赖关系

```mermaid
flowchart TD
    GUI[Gui] --> CARGO[Cargo 资产加载/实例化]
    GUI --> REG[Registry 资产登记]
    GUI --> MASK[Mask 遮罩]
    GUI --> A12[十二个层切片]
    A12 --> GUI2[Gui 接口 refreshMask/close]
    A12 --> LAUNCHER[Launcher]
    VIEW[GuiView] --> HOVERING[Hovering 悬停]
    VIEW --> SKILL[skill: click/hold/press/nood]
```

## 使用手册

### 注册视图

```ts
import { GuiLayer } from '@hujo/index';
import { LoginView } from './login.view';
import { LoginPresenter } from './login.presenter';

const LOGIN_URI = 'resources@prefabs/login#prefab';

// 1. 在 Cargo/Registry 登记预制体资产
app.registry.register({ uri: LOGIN_URI, ttl: 60_000 });

// 2. 在 Gui 登记视图信息
app.gui.register({
  uri: LOGIN_URI,          // 资产标识，格式 `${bundle}@${path}#prefab`
  alias: 'screen:login',   // 视图别名（日志用）
  layer: GuiLayer.Screen,  // 所属层级
  lru: true,               // true: 关闭进 LRU 缓存；false: 关闭即释放
  view: LoginView,         // View 工厂
  presenter: LoginPresenter, // Presenter 工厂
  schema: LOGIN_SCHEMA,    // 节点/组件结构表 { key: [path, ctor] }
});

// 批量登记（数组或以别名为键的 Record 均可）
app.gui.registerBatch(VIEW_TABLE);
```

### 打开 / 关闭

```ts
// 打开，args 传入后可在视图内通过 _args 读取；重复点击自动去重
const ok = await app.gui.open(LOGIN_URI, { from: 'home' });

// 关闭指定视图（视图自身可调 this.close()）
await app.gui.close(view);

// 关闭整层
await app.gui.closeLayer(GuiLayer.Popup);

// 返回（关闭 Screen/Popup/Dialog 聚合栈的栈顶）
await app.gui.back();

// 查询
app.gui.stack;                 // Screen+Popup+Dialog 当前视图
app.screen.top; app.screen.depth; app.screen.isOpen(uri); // 层级栈信息
```

### 编写 View / Presenter

```ts
// login.view.ts
import { GuiView } from '@hujo/index';

const LOGIN_SCHEMA = {
  submit: ['layout/btn_submit', 'cc.Button'],
  input: ['layout/edit_name', 'cc.EditBox'],
} as const;

export class LoginView extends GuiView<typeof LOGIN_SCHEMA> {
  setup(): void {
    this.bindClick(
      [this._schema.submit, 'submit'],
      // 可选第三参：{ onResponse, validate, onValidationFail }
    );
  }

  _prepare(): void {}   // 每次 setup 后都会调用（含缓存复用）
  async open(): Promise<void> {}   // 进入动画/首帧逻辑
}
```

```ts
// login.presenter.ts
import { GuiPresenter } from '@hujo/index';

export class LoginPresenter extends GuiPresenter<LoginView> {
  init(): void {}       // 视图首次构建时调用
  deinit(): void {}     // 视图释放时调用

  // 转场钩子（可选覆写）
  protected override _doEnter(): void {}
  protected override _didEnter(): void {}
  protected override _doExit(): void {}
  protected override _didExit(): void {}

  // 交互回调（可选覆写）
  protected override _onClick(code: string): void {
    super._onClick(code);                       // 保留框架日志
    if (code === 'submit') this.view.close();
  }
  protected override _onPress(code: string): void {}
  protected override _onHold(count: number, code: string): void {}
  protected override _onHover(hoverIn: boolean, code: string): void {}

  // 焦点钩子（可选覆写）
  focus(): void {}
  blur(): void {}
}
```

### 配置项

`GuiOptions`（经 `app.link('gui', options)` 传入，attach 后冻结）：

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `lru` | `number` | `3` | LRU 视图缓存上限 |

`CargoGuiItem`（注册项）：

| 字段 | 类型 | 说明 |
|------|------|------|
| `uri` | `` `${string}@${string}#prefab` `` | 预制体资产标识 |
| `alias` | `string` | 视图别名 |
| `layer` | `GuiLayer` | 所属层级 |
| `lru` | `boolean` | 关闭后是否进 LRU 缓存 |
| `view` | `Constructor<GuiView>` | View 工厂 |
| `presenter` | `Constructor<GuiPresenter<...>>` | Presenter 工厂 |
| `schema` | `GuiStructSchema` | `{ key: [节点路径, Node/Component 构造] }` |

### 典型场景

**主界面切换**（Menu 层自动互斥）：

```ts
await app.gui.open(HOME_URI);           // 关闭旧 Menu，连带清掉 Screen/Popup/Dialog
```

**弹窗确认后关闭自身**：

```ts
export class PayPresenter extends GuiPresenter<PayView> {
  protected override _onClick(code: string): void {
    if (code === 'confirm') {
      this.view.close();                // 走完整 close 流程（含 Dialog 模态遮罩刷新）
    }
  }
}
```

**带参打开并回传**：

```ts
await app.gui.open(ITEM_DETAIL_URI, { itemId: 1001 });
// Presenter 内：
const { itemId } = this.view._args;
```

**紧急弹窗（Alert）**：直接 `app.gui.open(ALERT_URI)`，Alert 层栈顶自动获得焦点与遮罩，优先于 Dialog/Popup。

## 注意事项

- **必须先在 Registry 登记预制体、再在 Gui 登记视图**，二者缺一都会在 `open` 时被拒（warn + `false`），不会抛异常——调用方应检查返回值。
- **`open` 并发去重**：同一 uri 的并发打开共享同一 Promise；但去重表在加载失败路径上也已删除键，失败后可直接重试。
- **`preOpen` 返回 `false` 静默拦截打开**：例如 Popup/Menu 层对「同 uri 已打开」直接拒绝；自定义切片要谨慎设计。
- **打开 Menu/Screen/Load 会级联关闭下层级**（Menu → Screen/Popup/Dialog；Screen → Popup/Dialog），打开前不要假设弹窗还活着。
- **View 的 `setup` 只在首次构建时执行 `BuildSchema` + `presenter.init`**；LRU 缓存复用不会重新 `init`，需要每次进入都执行的逻辑放 `_prepare` 或 `open`，而非 `init`。
- **LRU 缓存的视图被挤出后直接销毁，不会补走 `deinit` 通知**；在 `deinit` 里释放的全局订阅要注意缓存期仍在生效。
- **`back()` 只覆盖 Screen/Popup/Dialog**，对 Menu/Alert/Toast 等层无效。
- **`GuiLayerAspect.top` 是纯只读 peek**——遍历 `_openList` 取最后一个视图，不修改内部状态，不分配数组。返回值是当前打开的最新视图，如需遍历全部视图用 `stack`。
- **事件回调都落在 Presenter，View 只做绑定**；`bindHover` 依赖 IoC 容器中的 `Hovering` 结点，需保证其已注册。
- **`onHitOutside` 是空默认实现**，需要点击外部关闭的弹窗（如 Popup）必须自行覆写。
- **args 通过 `SetProperty` 注入 `_args`，类型为 `any`**，无编译期校验；建议在项目侧用常量表收敛入参结构。
- **注册重复 uri 只 warn 不覆盖**，后注册的同 uri 视图不会生效。
- **`close` 时若 `view.uri` 未注册会解引用 `undefined` 抛错**——只关闭通过 `gui.open` 打开（或 `gui.stack`/层栈中取得）的视图，不要构造伪造视图调用 `gui.close`。
