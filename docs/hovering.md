# Hovering — 悬停结点

## 设计思路

### 定位

Hovering 是 hujo 的全局悬停（hover）探测层，统一接管画布上所有注册节点的鼠标悬停语义。它不依赖任何 GUI 结点自带的 `Mouse` 事件，而是自行在 `launcher.root` 上监听全局 `MOUSE_MOVE`，通过命中测试与遮挡判定，为每个注册节点派发「进入/离开」回调。这层抽象让，业务代码无需关心「命中哪个节点」「是否被上层节点挡住」，只需注册节点并声明 `alias` 与回调。

### 核心抽象

```
Hovering (Knot)
  ├── __items: Map<Node, HoveringHandler>   注册节点句柄
  ├── __currentTarget: Node | null          当前最上层命中节点
  ├── __pointer: Vec2                       最新鼠标位置
  ├── __root: Node                           监听根（launcher.root）
  └── __debouncer: TimeDebounced            注册变更后的防抖刷新
```

- **Hovering** — 结点入口，持有注册表、当前指针、当前命中节点；`deps` 声明依赖 `launcher`
- **HoveringHandler** — 单节点句柄：`alias`（别名）、`onHover(entered, alias, node)`（回调）、`thisPtr`（回调 `this`）
- **CONSUME_EVENTS** — 常量数组：带 `TOUCH_*` / `MOUSE_DOWN` / `MOUSE_UP` / `MOUSE_WHEEL` 监听的节点会「吃掉」输入，被视为遮挡者

### 数据流

```mermaid
flowchart LR
    subgraph 注册
        A["addTarget(node, handler)"] --> M["__items.set"]
        M --> D["__debouncer()\n100ms 后刷新"]
        R["removeTarget(node)"] --> L["__invokeHoverLeave"]
        L --> D2["__items.delete"]
    end

    subgraph 探测
        E["root.MOUSE_MOVE"] --> P["__pointer.set"]
        P --> H["__refresh"]
        H --> C["收集遮挡者 blockers"]
        C --> T["最上层命中目标 top"]
        T --> O["遮挡判定"]
        O --> S{"top 变了?"}
        S -- 否 --> X["不派发"]
        S -- 是 --> ENTER["__invokeHoverEnter\nonHover(true, alias, node)"]
        S -- 是 --> LEAVE["__invokeHoverLeave\nonHover(false, alias, node)"]
    end
```

`__refresh` 的四步：① 从根节点递归收集 `CONSUME_EVENTS` 监听者作为遮挡者；② 在注册表中找出「有效、激活、命中」且层级最高的目标；③ 若存在更上层的遮挡者（命中且高于目标且无祖先关系），则目标置空；④ 仅当「最上层目标」变化时才派发进入/离开，避免重复回调。

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\nroot.on(MOUSE_MOVE)
    Attached --> Tracking: addTarget(node)\n防抖 100ms 刷新
    Tracking --> Tracking: MOUSE_MOVE\n__onMoved → __refresh
    Tracking --> Tracking: removeTarget(node)\n立即派发 leave
    Attached --> Detached: detach()\nroot.off / 取消防抖 / 清空注册表
```

`enabled` 默认 `true`，由业务直接读写；`detach` 会同步取消未触发的防抖并清空注册表。

### 关键决策

- **全局单监听**：只在 `launcher.root` 上注册一次 `MOUSE_MOVE`，避免每个目标各自挂监听的开销与事件冒泡歧义。
- **手动遮挡判定**：不依赖 Cocos 的事件捕获顺序，而是用「带消费事件监听的节点 = 遮挡者」启发式，主动遍历注册表与遮挡者做命中与层级比较。
- **只在目标变化时派发**：`__currentTarget` 缓存上一次结果，鼠标在同一个节点内移动不会重复触发 `onHover`。
- **防抖刷新**：`addTarget`/`removeTarget` 触发 100ms 防抖，避免注册风暴；`MOUSE_MOVE` 则立即刷新，保证响应性。
- **移除即离开**：`removeTarget` 同步派发一次 `onHover(false, ...)`，保证业务能清理悬停态。

### 依赖关系

- `launcher`（取 `launcher.root` 作为监听根）
- Cocos 内置 `Node` / `UITransform` / `Vec2` / `EventMouse`
- `QuickInvoke`（同步派发回调，带异常捕获）、`Debounce`（注册防抖）

---

## 使用手册

### 注册

```ts
import { Hovering, ioc } from '@hujo/index';

ioc.register(Hovering, {});
```

`HoveringOptions` 继承 `KnotOptions` 且为空对象，无可配置项。结点通过 `deps` 自动解析 `launcher`，无需额外注入。

### 核心 API

#### addTarget

```ts
import { Hovering, ioc, type Node } from '@hujo/index';

const hovering = ioc.resolve(Hovering);

hovering.addTarget(buttonNode, {
  alias: 'play-btn',
  onHover: (entered, alias, node) => {
    if (entered) {
      node.getComponent(UITransform)!.setAnchorPoint(0.5, 0.5); // 示例：高亮
    }
  },
  thisPtr: this, // 回调 this 指向
});
```

#### removeTarget

```ts
hovering.removeTarget(buttonNode); // 同步派发 onHover(false, ...)
```

#### enabled

```ts
hovering.enabled = false;
```

仅写入状态位；当前探测链路（`__refresh`）并不读取该标志，设置为 `false` 不会暂停探测，仅供业务侧查询。

### 配置项

| 项 | 类型 | 默认 | 说明 |
|----|------|------|------|
| `alias` | `string` | 必填 | 传递给 `onHover` 的别名，用于区分来源 |
| `onHover` | `(entered, alias, node) => void` | 必填 | 悬停进入/离开回调 |
| `thisPtr` | `unknown` | 无 | 回调 `this` 指向，默认全局 |
| `enabled` | `boolean` | `true` | 结点级状态位（getter/setter），探测链路当前不读取 |

`HoveringOptions` 为空；注册时传 `{}` 即可。

### 典型场景

GUI 层已封装好快捷绑定，直接使用 `bindHover` / `unbindHover`：

```ts
import { Gui } from '@hujo/index';

app.gui.bindHover(
  [buttonNode, 'play'],   // [节点, 别名]
  [panelNode, 'settings'],
);
```

对应 presenter 实现 `_onHover(entered, alias)`。若需脱离 GUI 自定义逻辑，直接 `ioc.resolve(Hovering)` 并调用 `addTarget`/`removeTarget` 即可。

---

## 注意事项

- 回调只在「最上层命中目标」变化时派发：在同一节点内移动鼠标不会重复触发，需依赖 `entered` 布尔值而非重复进入事件。
- 节点必须 `isValid`、`activeInHierarchy`，且挂有 `UITransform` 组件（其 `enabledInHierarchy` 为真）才会被命中；隐藏或未激活的节点不会触发 `onHover(true)`。
- 遮挡判定基于 `CONSUME_EVENTS`：任何挂了 `TOUCH_*` / `MOUSE_DOWN` / `MOUSE_UP` / `MOUSE_WHEEL` 监听的节点都会挡住下层注册节点的悬停。纯展示层不要挂这些监听，否则会意外吞掉 hover。
- `MOUSE_MOVE` 立即刷新，`addTarget`/`removeTarget` 走 100ms 防抖：刚注册后 100ms 内不会立即探测，移除则同步派发 leave。
- `detach` 会清空注册表并取消未触发的防抖；不要在 `detach` 之后再依赖 `hovering` 的状态。
- `thisPtr` 决定回调 `this`，不传则为全局上下文；异步业务中务必显式指定，避免闭包捕获错误。
- `removeTarget` 对未注册节点是空操作，不会派发任何回调。
- 悬停探测基于根节点全局坐标，节点若在滚动容器/相机变换内，需保证其 `UITransform` 命中测试有效。
