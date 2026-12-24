# GUI 导航层族 — screen / menu / top / lead / trumpet / transition

## 设计思路

### 定位

这六个结点都是 `GuiLayerApsect` 的具体化，各自对应 `GuiLayer` 枚举中的一个层级，挂在 `launcher.stage` 下作为独立结点，由核心结点 `gui` 统一调度：

| 结点 | trait | GuiLayer | 角色 |
|---|---|---|---|
| `GuiMenu` | `menu` | `GuiLayer.Menu` | 主菜单层，一级全屏界面（主城、大厅）；同时只能存在一个主菜单 |
| `GuiScreen` | `screen` | `GuiLayer.Screen` | 全屏窗口层，二级全屏界面（角色、背包）；同时只能存在一个全屏窗口，自带缩放+淡入淡出转场动画 |
| `GuiTop` | `top` | `GuiLayer.Top` | 视图顶层，不接受任何视图（`preOpen` 恒返回 `false`），专职全局触摸拦截（防连点/防多指） |
| `GuiLead` | `lead` | `GuiLayer.Lead` | 引导层，新手指引步骤，全屏铺满，同时只能存在一个引导步骤 |
| `GuiTrumpet` | `trumpet` | `GuiLayer.Trumpet` | 全服通告层（小喇叭），全服重要信息展示，可叠加，无独占约束 |
| `GuiTransition` | `transition` | `GuiLayer.Transition` | 场景过渡层，转场遮罩，同时只能存在一个过渡视图 |

### 核心抽象

```
Knot (core/knot.ts)                       link / attach / detach 生命周期
  └── GuiLayerApsect (aspect.ts)          层通用能力：视图栈 _openList、didOpen/didClose 编排
        ├── GuiMenu                       一级全屏
        ├── GuiScreen                     二级全屏 + 转场动画
        ├── GuiLead                       引导全屏
        ├── GuiTrumpet                    通告（可叠加）
        ├── GuiTransition                 转场遮罩
        └── GuiTop                        无视图、触摸拦截
```

- **`GuiLayerApsect`** 提供：`stack`（已打开视图快照）、`top`（栈顶视图）、`depth`（视图数）、`isOpen(uri)`；抽象方法 `preOpen`/`preClose` 由子类实现层级策略。
- **打开流程**：`preOpen`（校验/排他）→ `didOpen`（入栈、挂结点、刷新遮罩、`view.setup()`）→ `_onDidOpenBegan` → `view.onEnterBegan/Ended` → `_onDidOpenEnded`。
- **关闭流程**：`preClose` → `didClose`（出栈、退场动画、清理）。
- 六个结点均无自有配置项，`GuiXxxOptions` 全部为空的 `KnotOptions` 扩展；可配的只有 `GuiTop.quickTouchInterval`。

### 生命周期

```mermaid
flowchart TD
    A["gui.open(uri)"] --> B{"uri 未注册 /\n参数非法?"}
    B -- 是 --> F["warn 并返回 false"]
    B -- 否 --> C["layer.preOpen(uri)"]
    C --> D{"isOpen(uri)?"}
    D -- 是 --> F2["返回 false（去重）"]
    D -- 否 --> E{"该层有排他视图?"}
    E -- 排他层 --> G["await 该层 top.close()\n（menu/screen/lead/transition 独占）"]
    E -- 非排他层 --> H
    G --> H["didOpen：分配 id、入栈\nroot.addChild、refreshMask、view.setup()"]
    H --> I["_onDidOpenBegan\n（menu: 关闭 Dialog/Popup/Screen\nscreen: 关闭 Dialog/Popup）"]
    I --> J["view.onEnterBegan/Ended\n（screen: 0.25s 缩放 0.8→1 + 淡入）"]
    J --> K["_onDidOpenEnded"]
```

关闭时 `gui.close(view)` 走 `preClose → didClose →`（LRU 缓存或 `cargo.deinstantiate` 释放）`→ focus()`。

### 导航关系

```mermaid
flowchart BT
    MENU[Menu 一级] --> SCREEN[Screen 二级] --> POPUP[Popup/Dialog 三级] --> ALERT[Alert 紧急]
    LEAD[Lead 引导] -.全屏覆盖.-> MENU
    TRUMPET[Trumpet 通告] -.叠加在一切之上.-> TOPNODE
    TRANSITION[Transition 转场] -.瞬时遮罩.-> TOPNODE[Top 触摸拦截]
```

- `gui.focus()` / `refreshMask()` 按优先级 `alert > dialog > popup > screen > menu` 决定焦点与遮罩归属。
- `gui.back()` 的返回栈由 `screen.stack + popup.stack + dialog.stack` 拼接，取栈顶关闭。
- `menu` 打开时关闭 Dialog/Popup/Screen，`screen` 打开时关闭 Dialog/Popup——层级切换自带"清场"语义。

### 关键决策

- **互斥靠 `top.close()`**：独占层（menu/screen/lead/transition）在 `preOpen` 中关闭本层栈顶视图再放行，保证同层同时只有一个视图。
- **去重靠 `isOpen(uri)`**：同 uri 重复打开直接返回 `false`，`gui.open` 另有 `__requests` Promise 合并，避免并发重复加载。
- **`GuiTop` 只拦截不承载**：`preOpen` 恒 `false`，视图永远进不了 Top 层；`quickTouchInterception` 开启后在捕获阶段拦截 `TOUCH_START/MOVE/CANCEL/END`，冷却期（`quickTouchInterval` 默认 300ms）内的点击及多指同时点击被吞掉。
- **动画内聚在 `GuiScreen.onEnter/onExit`**：进入 0.25s `backOut` 缩放 0.8→1 + `smooth` 淡入；退出对称（`backIn` 缩放 1→0.8 + 淡出），Promise 在 tween `.call` 中 resolve，`didOpen` 会等待动画完成。
- **全屏层统一 Widget 铺满**：menu/screen/lead/transition 在 `_onDidAttach` 给根结点加四边对齐、`ON_WINDOW_RESIZE` 模式的 Widget，随窗口缩放自适应。
- **`gui.closeLayer(layer)` 是清场入口**：menu 的 `_onDidOpenBegan` 用它逐层关闭 Dialog/Popup/Screen。

## 使用手册

### 声明与接线

这些层由 `gui` 结点作为依赖（`deps` 中包含 `menu`/`screen`/`lead`/`trumpet`/`transition`/`top`）自动连接，业务代码一般通过 `gui` API 间接使用：

```typescript
import { GuiLayer, GuiScreen, GuiTop } from '@hujo/index';

// 依赖声明
Deps: ['gui'];   // gui 自身依赖各层，无需单独声明

// Top 层配置（唯一有配置的层）
top.link({ quickTouchInterval: 300 });
```

### 打开 / 关闭视图（推荐走 gui）

```typescript
import { gui, GuiLayer } from '@hujo/index';

// 打开二级全屏窗口（screen 层，会自动关闭已有全屏窗口）
await gui.open('ui/role@ui#prefab' as CargoGuiURI, { roleId: 42 });

// 回到主菜单（会级联关闭 Screen/Popup/Dialog）
await gui.open('ui/main@ui#prefab' as CargoGuiURI);

// 返回：关闭 screen/popup/dialog 拼接栈的栈顶
const closed = await gui.back();

// 按层清场
await gui.closeLayer(GuiLayer.Dialog);
```

`open` 传给视图的 `args` 会经 `didOpen` 写入 `view._args`，`CargoGuiItem` 中注册的 `layer` 决定视图落在哪个层结点。

### 直接操作层实例

```typescript
import { gui } from '@hujo/index';

// 查询层状态
gui.screen.depth;            // 当前全屏窗口数
gui.screen.stack;            // 打开中的视图列表（快照）
gui.screen.isOpen(uri);      // 是否已打开
gui.screen.top?.focus();     // 栈顶视图聚焦

// 引导层与通告层直接经由 gui.open 即可：
// 注册时 layer: GuiLayer.Lead / GuiLayer.Trumpet / GuiLayer.Transition
```

### 防连点（GuiTop）

```typescript
import { gui } from '@hujo/index';

const top = gui.top;                       // GuiTop 实例
top.quickTouchInterval = 200;              // 冷却间隔 ms（默认 300，0 关闭）
top.quickTouchInterception = true;         // 开启捕获阶段拦截（请求发出后、转场期间）
// ...请求结束
top.quickTouchInterception = false;        // 关闭拦截
```

### 各层配置项

| 层 | 配置项 | 类型 | 默认 | 说明 |
|---|---|---|---|---|
| top | `quickTouchInterval` | `number` | 300 | 两次触摸的最小间隔（ms），0 表示不冷却 |
| top | `quickTouchInterception` | `boolean` | `false` | 运行时属性，开启后捕获阶段吞掉冷却期/多指触摸 |
| menu / screen / lead / trumpet / transition | — | — | — | 无配置项（空 `KnotOptions`） |

### 典型场景

- **主城 → 角色页 → 关闭**：`gui.open(main)`（menu）→ `gui.open(role)`（screen，自动收起 popup/dialog）→ `gui.back()`。
- **切场景**：`gui.open(loading, ..., layer: Transition)`——独占过渡遮罩，完成后关闭。
- **新手引导每步一个全屏视图**：注册到 Lead 层，逐步 `gui.open`，前一步被自动关闭。
- **跑马灯公告**：注册到 Trumpet 层，多条通告可叠加展示，互不干扰。

## 注意事项

- `GuiTop.preOpen` 恒返回 `false`：任何注册到 `GuiLayer.Top` 的视图都打不开，这是设计约束不是 bug。
- `GuiLayerApsect.top` 是纯只读 peek——遍历 `_openList` 取最后一个视图，不修改内部状态，不分配数组。
- `screen.onEnter/onExit` 用 `AttachComp` 动态挂 `UIOpacity` 并改根结点 `scale`：视图 prefab 不要在根结点自带 UIOpacity 或依赖初始 scale，否则会被覆盖。
- menu/screen 打开会级联关闭下级弹窗（Dialog/Popup/Screen），在弹窗回调里再 `open` 菜单/全屏窗口会意外吞掉正在展示的弹窗。
- `preOpen` 中的独占关闭只关**本层栈顶**（`this.top?.close()`），若本层因异常积累多个视图需先用 `closeAll()` 清理。
- Trumpet 不做去重与排他：同一 uri 可叠加打开多次，需要业务侧自行控制通告频率。
- `quickTouchInterval` 设 0 会完全绕过冷却逻辑（`__onTouchCapture` 直接放行）；拦截开启期间连 `TOUCH_MOVE` 也被捕获，拖拽操作会被阻断。
- 各层根结点 Widget 绑定的是 `root.parent`（即 `launcher.stage`），把这些层结点移出 stage 会失去自适应。
- 层的 `didOpen` 是 async 且会等待视图入场动画；`gui.open` 已按 uri 做 Promise 合并，无需外层再加防重锁。
- 所有层的 options 在 `attach()` 后被 `Object.freeze`，运行时改 `quickTouchInterval` 应使用 setter，直接改 `options` 无效。
