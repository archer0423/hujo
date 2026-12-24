# GUI 弹层家族 — mask / load / toast / alert / dialog / popup

## 设计思路

### 定位

六个结点共同构成 Gui 系统的弹层体系，由 `Gui`（`trait='gui'`）统一编排：

| 结点 | trait | 角色 | 层级 |
| --- | --- | --- | --- |
| `GuiMask` | `mask` | 弹窗遮罩：半透明黑幕 + 挡触摸 + 外点回调，服务于一切模态视图 | 独立结点（非视图层） |
| `GuiLoad` | `load` | 加载层：加载/网络请求期间的全屏视图，**独占式**——打开前强制清空 Dialog/Popup/Screen | `GuiLayer.Load` |
| `GuiToast` | `toast` | 轻量提示层：短消息、自动消失，不挡操作、无遮罩 | `GuiLayer.Toast` |
| `GuiAlert` | `alert` | 紧急模态弹窗层：维护通知、断网提示等，遮罩优先级最高 | `GuiLayer.Alert` |
| `GuiDialog` | `dialog` | 普通模态弹窗层：支付确认、删除确认等，同 URI 不可重复打开 | `GuiLayer.Dialog` |
| `GuiPopup` | `popup` | 非模态弹窗层：小窗口（购买物品等），自带 backIn/backOut 缩放动画 | `GuiLayer.Popup` |

### 核心抽象

```
Knot (core/knot.ts)                    生命周期基类：link/attach/detach，options 冻结
  ├── GuiLayerApsect (gui/aspect.ts)   视图层切片：root 节点 + _openList 视图堆栈
  │     ├── GuiLoad / GuiToast / GuiAlert / GuiDialog / GuiPopup
  │     └── (GuiMenu / GuiScreen / GuiWorld ... 同一基类)
  └── GuiMask                          特殊：不承载视图堆栈，只画一块 Graphics 遮罩
Gui                                    编排者：open/close 走对应层，refreshMask/focus/blur 跨层调度
```

- **GuiLayerApsect** 持有一个全屏 `root` 节点和 `_openList: Map<number, GuiViewApi>`（插入序即堆栈序）。所有打开/关闭动作都由 `Gui.open/close` 驱动，层只提供 `preOpen`（门禁）与 `didOpen/didClose`（入栈 + 动画时序）。
- **GuiMask** 是唯一不继承 `GuiLayerApsect` 的成员：它不管理视图，只根据"当前哪层有视图"决定自己盖在哪个视图下面（`insertChild(siblingIndex - 1)`）。

### 生命周期

```mermaid
flowchart TD
    subgraph 结点生命周期
        L["link(options)"] --> A["attach()"]
        A --> A1["_attach(): 创建 root 节点\n挂全屏 Widget，冻结 options"]
        A1 --> RUN["运行期：open/close 视图"]
        RUN --> D["detach()"]
        D --> D1["_detach(): targetOff + removeFromParent"]
    end

    subgraph 视图打开 Gui.open(uri)
        O1["去重：__requests 同 URI 进行中直接复用 Promise"] --> O2["注册校验：uri/layer/alias/view/presenter/schema"]
        O2 --> O3["layer.preOpen(uri) 门禁"]
        O3 -- false --> OF["返回 false"]
        O3 -- true --> O4["LRU 缓存命中? 取出 : cargo.load + instantiate"]
        O4 --> O5["blur(): 上一个顶层视图失焦"]
        O5 --> O6["didOpen: 入栈 → addChild → refreshMask\n→ setup → onEnterBegan/Ended"]
    end

    subgraph 视图关闭 Gui.close(view)
        C1["layer.preClose(view)"] --> C2["didClose: onExitBegan/Ended\n→ 出栈 → removeFromParent → refreshMask"]
        C2 --> C3["lru ? 进缓存 : cargo.deinstantiate"]
        C3 --> C4["focus(): 新顶层视图聚焦"]
    end
```

### 层级与遮罩关系

```mermaid
flowchart TD
    GUI["Gui"] --> LAYERS["视图层（自下而上）"]
    LAYERS --> W["World 世界"]
    LAYERS --> M["Menu 主菜单"]
    LAYERS --> S["Screen 全屏窗口"]
    LAYERS --> P["Popup 非模态弹窗"]
    LAYERS --> DG["Dialog 普通模态"]
    LAYERS --> LD["Lead 引导"]
    LAYERS --> T["Toast 提示"]
    LAYERS --> TR["Trumpet 通告"]
    LAYERS --> LO["Load 加载"]
    LAYERS --> TS["Transition 转场"]
    LAYERS --> AL["Alert 紧急模态"]
    LAYERS --> TP["Top 顶层"]

    MASK["GuiMask 遮罩节点"] -. "show(view) 时插到 view.root 前\n（siblingIndex - 1）" .-> S
    GUI -. "refreshMask 优先级:\nAlert > Dialog > Popup > Screen" .-> MASK
```

`refreshMask()` 的优先级链决定了遮罩永远跟随**最高优先级模态层的栈顶**：Alert 有视图时遮 Alert，其次 Dialog，再次 Popup，最后 Screen；四层全空则 `mask.hide()`。每次视图入栈/出栈（`didOpen/didClose`）都会触发一次刷新，遮罩随之自动迁移。

### 关键决策

- **层不自管打开，Gui 统一编排**：层只做门禁（`preOpen`）与时序（`didOpen/didClose`）；去重、LRU、资产加载、focus/blur/refreshMask 全在 `Gui`。打开请求以 URI 为键存入 `__requests`，进行中重复调用复用同一 Promise。
- **遮罩共享单例 + 就近插入**：全游戏只有一个 mask 节点，`show(view)` 时把它插到目标视图的前一个兄弟位置——遮罩天然盖住下层视图、又被当前视图压住，无需逐层计算 z 序。
- **Load 层独占**：`GuiLoad.preOpen` 保证同时只有一个加载视图（已有则先 `top.close()`），且 `_onDidOpenBegan` 里主动 `closeLayer(Dialog/Popup/Screen)`——加载意味着场景状态将变，旧弹窗一律清场。
- **模态差异用门禁表达**：Dialog/Popup 用 `isOpen(uri)` 拒绝同 URI 重复打开；Toast/Alert 无门禁（可叠开）；Popup 额外提供进出缩放动画。
- **外点检测在遮罩上做**：遮罩拦截 `TOUCH_START`（停止传播），在 `TOUCH_END` 时若命中数为 0 且未点中当前视图，回调 `view.onHitOutside()`——弹窗"点外面关闭"由视图自己决定是否响应。
- **options 在 attach 后冻结**：`Knot.attach` 完成即 `Object.freeze(options)`，运行期只读。

---

## 使用手册

### 前置：登记视图

弹层视图与普通视图一样走 `register + open`，区别只在 `layer`：

```ts
import { app } from '@hujo/index';
import { GuiLayer } from '@hujo/index'; // GuiLayer 由 gui.typings 导出

// 确认弹窗 → Dialog 层
app.gui.register({
  uri: 'resources@prefabs/confirm#prefab',
  alias: 'dialog:confirm',
  layer: GuiLayer.Dialog,
  lru: true,
  view: ConfirmView,
  presenter: ConfirmPresenter,
  schema: CONFIRM_SCHEMA,
});

await app.gui.open('resources@prefabs/confirm#prefab', { text: '确认删除？' });
```

### GuiMask（通常不直接使用）

遮罩由 `Gui.refreshMask()` 自动调度，业务侧几乎不需要触碰；仅需自定义颜色时通过 options 配置：

```ts
import { GuiMask } from '@hujo/index';

const mask = ioc.resolve(GuiMask);
mask.link({ color: '#00000099' }); // 默认 '#00000088'
await mask.attach();

// 手动模式（脱离 Gui 单独用）
mask.show(someView);  // 在 someView 下方插入遮罩并激活
mask.hide();
```

**GuiMaskOptions**

| 选项 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `color` | `string` | `'#00000088'` | 遮罩颜色（含透明度），HEX 格式 |

**GuiMaskApi**

| 成员 | 说明 |
| --- | --- |
| `show(view)` | 为指定视图显示遮罩，插入到该视图前一兄弟位置；重复对同一视图调用无效 |
| `hide()` | 隐藏遮罩并解除与视图的绑定 |

### GuiLoad

```ts
// 打开加载视图（加载层独占，自动关闭 Dialog/Popup/Screen）
await app.gui.open('resources@prefabs/loading#prefab');
// ... 加载完成后
app.gui.closeLayer(GuiLayer.Load); // 或持有 view 引用后 gui.close(view)
```

无专属配置项（`GuiLoadOptions` 为空）；行为全部内建：

- `preOpen`：若加载视图已打开，先关闭当前 `top`，保证同时只有一个。
- `_onDidOpenBegan`：依次 `closeLayer(Dialog)`、`closeLayer(Popup)`、`closeLayer(Screen)`。

### GuiToast

```ts
// Toast 无遮罩、无门禁，可直接连续弹出
await app.gui.open('resources@prefabs/toast#prefab', { text: '购买成功' });
```

`GuiToastOptions` 为空；`preOpen/preClose` 全部放行，任何拦截/排队逻辑请在自己的 View/Presenter 中实现。

### GuiAlert（紧急模态）

```ts
// 断网、维护通知等；遮罩优先级最高，会盖住 Dialog/Popup 的遮罩
await app.gui.open('resources@prefabs/reconnect#prefab');
```

`GuiAlertOptions` 为空；`preOpen/preClose` 全部放行。因 `refreshMask` 中 Alert 优先，Alert 存在期间其它模态层的遮罩让位。

### GuiDialog（普通模态）

```ts
// 同 URI 未关闭时重复 open 返回 false（preOpen 拒绝），不会叠出两个
const ok = await app.gui.open('resources@prefabs/confirm#prefab', { text: '确认支付？' });
if (!ok) { /* 已在打开中 */ }
```

`GuiDialogOptions` 为空；`preOpen`：`isOpen(uri)` 为真即拒绝。

### GuiPopup（非模态 + 动画）

```ts
await app.gui.open('resources@prefabs/shop#prefab', { goodsId: 42 });
```

`GuiPopupOptions` 为空；除 `isOpen(uri)` 门禁外，自带进出动画：

| 成员 | 说明 |
| --- | --- |
| `onEnter(view)` | 0.8→1.0 缩放，`backOut` 缓动 0.25s，Promise 在动画结束后 resolve |
| `onExit(view)` | 1.0→0.8 缩放，`backIn` 缓动 0.25s |

自定义动画：继承 `GuiPopup` 覆写 `onEnter/onExit` 后替换 Gui 的 `popup` 依赖即可。

### 跨层操作

```ts
app.gui.back();                        // 关闭 Screen/Popup/Dialog 联合栈的栈顶
app.gui.closeLayer(GuiLayer.Popup);    // 清空整层
app.gui.refreshMask();                 // 手动重算遮罩归属（一般不需要）
```

### 典型场景

- **购买确认**：Shop 面板（Popup）→ 确认弹窗（Dialog）；确认框打开时遮罩自动从 Popup 顶迁到 Dialog 顶。
- **断线重连**：Alert 层弹提示，`refreshMask` 使 Alert 栈顶持遮罩，盖过一切既有弹窗；恢复后 `gui.close(view)` 自动回落。
- **进图加载**：`GuiLayer.Load` 视图一打开即清空 Dialog/Popup/Screen，加载期间不可能残留旧弹窗。
- **奖励飘字**：Toast 层连续 open，无遮罩无门禁，不影响下层操作。

---

## 注意事项

- **遮罩颜色只能配置一次**：`options.color` 的 `??=` 发生在 `_attach`；attach 后 options 冻结，改色需先 `detach` 再 `link` + `attach`。
- **`show` 同视图幂等，跨视图直接迁移**：`show` 不做栈管理，后一次调用直接覆盖 `__view`；不要对多个视图"同时"请求遮罩，归属由 `refreshMask` 的优先级链（Alert > Dialog > Popup > Screen）唯一决定。
- **Toast/Alert 可叠开**：二者 `preOpen` 无 `isOpen` 检查，重复 `open` 同一 URI 会弹出多个实例；需要去重在 View 层自己实现。
- **Dialog/Popup 的去重是"同 URI"粒度**：不同 URI 的 Dialog 可以并存；同 URI 在关闭前再 open 会返回 `false`（告警 `不允许打开该视图`），不是排队。
- **Load 层会清场**：打开任何 Load 视图都会无差别 `closeLayer(Dialog/Popup/Screen)`，这些层的 LRU 缓存视图也会随之入缓存/释放；不要把需要在加载后恢复的界面放在这三层。
- **`Gui.open` 同 URI 进行中去重**：请求 Promise 存于 `__requests`，成功/失败后删除；并发 open 同一视图只会执行一次加载与入栈。
- **外点回调依赖遮罩存在**：`onHitOutside` 只在遮罩激活时由 `TOUCH_END` 触发，且要求触摸既未命中任何视图（`__hits === 0`）也未命中当前视图；Popup 无遮罩场景下不会有外点事件。
- **遮罩挡触摸但 `preventSwallow = false`**：遮罩停止的是事件向下层节点的传播，触摸不会穿透到 Mask 之下的视图；但若视图自身不在遮罩后（层级错乱），拦截不生效——层级异常时应怀疑 `refreshMask` 未被触发。
- **`back()` 只覆盖 Screen/Popup/Dialog**：联合栈为这三层堆栈的拼接，Toast/Alert/Load 不参与返回逻辑，需显式 `close` 或 `closeLayer`。
- **Popup 动画期间视图已在栈内**：`didOpen` 先入栈再播 `onEnter`（经 `onEnterBegan/Ended` 时序），动画未结束时视图已可被 `close`；`onExit` 动画依赖 tween，`detach` 层节点前应保证动画完成，否则 Promise 悬挂。
- **层结点依赖 `gui` + `launcher`**：全部弹层结点 `deps = ['gui', 'launcher']`，不能脱离 Gui 容器单独 attach（Mask 除外，但也依赖 launcher.stage 提供挂载点）。
- **LRU 与层的解耦**：`lru: true` 的视图关闭后进 Gui 级 LRU（默认上限 3），再打开跳过加载直接 `didOpen`；同 URI 在缓存中时 `preOpen` 的 `isOpen` 检查仍生效，缓存命中不会绕过门禁。
