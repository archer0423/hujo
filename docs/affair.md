# Affair — 事件总线结点

## 设计思路

### 定位

Affair 是 hujo 的事件总线层，负责跨模块的解耦通信。它不关心事件的业务含义，只提供「渠道 → 事件 → 监听器」的三级路由：模块向某个渠道通报一条消息，Affair 将其分发给该渠道内监听该事件的所有处理器。结点本身无配置、无副作用，`_attach` 直接成功，是一个纯内存设施。

### 核心抽象

```
Affair (Knot)
  └── AffairChannel × N（Map<channel, AffairChannel>）
        └── __listeners: Map<event, Map<process, Map<ambient, AffairListener>>>
              AffairListener = [process, ambient, once]
```

- **AffairMessage** — 不可变消息体，实现 `AffairPacket<T>`（`event` + `payload`）。构造私有，只能通过 `AffairMessage.NoPayload(event)` / `AffairMessage.WithPayload(event, payload)` 两个静态工厂创建，构造签名保证无数据包与有数据包在类型层面区分。
- **AffairChannel** — 单一命名渠道，持有 `Map<event, Map<process, Map<ambient, listener>>>` 三层映射；`ambient` 是监听器的环境标识（通常是 `this`），用于按宿主批量撤销。
- **Affair** — 结点入口，管理多个命名渠道。预置五个便捷渠道访问器：`sys`（系统）、`gui`（界面）、`http`、`net`（socket）、`red`；访问即通过 `acquire` 惰性创建。

监听器按 `(event, process, ambient)` 三元组唯一：同一组合重复布置以首次注册为准，`once` 不能通过重复布置更新。去重靠最内层 Map 的键检查，O(1)。

### 数据流

```mermaid
flowchart LR
    subgraph 注册
        A["add(event, process, ambient, once)"] --> B{"ambient 非空?"}
        B -- 否 --> E["logger.error, 忽略"]
        B -- 是 --> C["processMap → ambientMap"]
        C --> D{"已存在?"}
        D -- 是 --> F["忽略（首次为准）"]
        D -- 否 --> G["存入 AffairListener"]
    end

    subgraph 通报
        N["notify(msg 或 event, payload)"] --> H["包装为 AffairMessage"]
        H --> I["取 event 的 processMap"]
        I --> J["快照 Array.from 遍历"]
        J --> K{"once?"}
        K -- 是 --> L["执行后立即移除"]
        K -- 否 --> M["执行"]
        L --> J
        M --> J
    end
```

通报的遍历顺序：先对 `processMap.entries()` 做快照（`Array.from`），逐个 process 再检查该 process 当前的 ambientMap 并遍历其 ambient。`notify` 同时接受 `AffairPacket` 对象或 `event` 字符串（可带 `payload`），统一包装为消息体后路由。

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\n_options 冻结
    Attached --> Routing: acquire / sys / gui …\nadd / notify
    Attached --> Detached: detach()\nclear 所有渠道
    Detached --> [*]
```

- `link(options)` 只保存配置；`attach()` 之后 `options` 被 `Object.freeze` 定型（`AffairOptions` 当前为空）。
- `detach()` 调用 `clear()`：清空所有渠道的监听器并删除渠道容器。渠道是惰性重建的，下次 `acquire` 会拿到全新实例。
- `attach`/`detach` 由基类 `Knot` 的 `Action` 保护，幂等；重复调用返回同一结果。

### 关键决策

- **ambient 强制非空**：每个监听器必须归属一个环境（通常是组件或模块实例），使 `removeAmbient` 可以一次性撤销某宿主在整条渠道（或指定事件）上的全部监听，避免遗忘清理导致的泄漏与重复触发。
- **三层 Map 而非数组**：`remove` 全程 O(1)；去重天然由键完成；代价是遍历需快照拷贝，但事件数量级下可接受。
- **once 在迭代中即时移除**：once 监听器执行后立即从映射中删除，嵌套通报（回调内再 notify 同一事件）不会让它重复执行。
- **非快照的 process 层**：process 列表是快照，但执行期间新增的同事件监听器（挂在不同 process 上）会在本轮即被迭代到——接口注释明示了这一语义，消费方不应依赖「本轮注册本轮不触发」。

### 依赖关系

- 继承 `core/knot.ts` 的 `Knot<AffairOptions>`，仅用其 `attach`/`detach`/`link`/`logger`/`options` 基础设施。
- `logger` 来自 `core/journal`，仅在 ambient 为空、消息非法时输出错误。
- 被 `Launcher`、`I18n` 等结点声明为依赖，用于广播 `EVENT.ENTER_BACKGROUND` / `LANGUAGE_CHANGED` 等内核事件（走 `sys` 渠道）。
- 由 IoC 容器注册后挂载到 App，`app.affair` 即实例。

## 使用手册

### 注册方式

```ts
import { ioc } from '@hujo/index';
import { Affair } from '@hujo/index';

ioc.register(Affair, {});
```

`AffairOptions` 目前无字段，传空对象即可。挂载后通过 `app.affair` 访问；框架内部（Launcher、I18n）通过各自的 `affair` 依赖声明自动注入。

### 核心 API

**监听与撤销**

```ts
import { AffairPacket } from '@hujo/index';

const onLevelUp = (msg: AffairPacket<{ level: number }>) => {
  console.log(msg.event, msg.payload);
};

// 布置（ambient 传宿主，如组件 this）
app.affair.sys.add('player-level-up', onLevelUp, this);

// 一次性监听
app.affair.sys.add('game-over', () => restart(), this, true);

// 撤销单个
app.affair.sys.remove('player-level-up', onLevelUp, this);

// 撤销该宿主在本渠道的所有监听（组件 onDestroy 里最常用）
app.affair.sys.removeAmbient(this);

// 撤销该宿主在某事件上的所有监听
app.affair.sys.removeAmbient(this, 'player-level-up');

// 撤销整个事件 / 清空渠道
app.affair.sys.removeEvent('player-level-up');
app.affair.sys.clear();
```

**通报**

```ts
// 字符串事件，无数据
app.affair.sys.notify('game-start');

// 字符串事件 + 数据
app.affair.sys.notify('player-level-up', { level: 5 });

// 直接传消息包
app.affair.sys.notify(AffairMessage.WithPayload('purchase', { sku: 'gem-10' }));
```

**渠道管理**

```ts
// 预置渠道（访问即创建）
app.affair.sys;   // 系统事件
app.affair.gui;   // 界面事件
app.affair.http;  // HTTP 事件
app.affair.net;   // socket 事件
app.affair.red;   // Red 事件

// 自建渠道，惰性创建，幂等
const shop = app.affair.acquire('shop');

app.affair.has('shop');  // true
app.affair.size;         // 渠道数量
app.affair.remove('shop'); // 清空并删除该渠道
app.affair.clear();        // 清空所有渠道
```

**统计**

```ts
// 渠道级：每个事件的监听器数量
app.affair.sys.stats; // [{ channel: 'sys', event: 'player-level-up', count: 2 }]

// 结点级：所有渠道汇总
app.affair.stats;
app.affair.sys.size;  // 渠道内监听器总数
```

### 配置项

| 配置 | 类型 | 必填 | 说明 |
|------|------|------|------|
| （无） | - | - | `AffairOptions` 当前为空，继承 `KnotOptions` |

### 典型场景

- **内核事件广播**：Launcher 在前后台切换、退出、低内存时向 `sys` 渠道通报；I18n 在语言切换时通报 `LANGUAGE_CHANGED`，业务侧监听即可响应，无需直接引用源模块。
- **界面事件**：按钮点击、弹窗关闭等 UI 行为走 `gui` 渠道，视图层与逻辑层互不引用。
- **网络回包分发**：`net`/`http` 渠道按协议号（事件名）分发回包，收发双方解耦。
- **组件级生命周期清理**：组件在 `onLoad` 里 `add(..., this)`，`onDestroy` 里一句 `removeAmbient(this)` 即完成全部清理。

## 注意事项

- `ambient` 不允许为 `undefined`/`null`，否则 `add` 静默失败并打错误日志，不会抛异常——传了空宿主却不报错，监听根本没挂上。
- 同一 `(event, process, ambient)` 重复 `add` 以首次为准；想改 `once` 只能先 `remove` 再 `add`，重复布置不会更新。
- 监听器是强引用：宿主销毁前必须 `removeAmbient(宿主)` 或逐个 `remove`，否则渠道会持有宿主导致无法回收，且事件仍会派发到已销毁对象上。
- 监听回调的异常由 `RunSync` 捕获并打日志，不会中断后续派发、也不会抛给通报方；但异常即静默，调试期要留意 `<AffairChannel> 监听器执行报错` 日志。
- 非快照语义：notify 执行期间新增的同事件监听器（挂在其 ambientMap 尚未被快照的 process 上）会在本轮即被触发；不要在监听器里布置同渠道监听并假设「下一轮才生效」。
- `once` 监听器先删后执行：回调内嵌套 notify 同一事件不会让它重复执行；回调抛错也不会影响已完成的移除。
- 派发中检查每个监听器是否仍存在：回调内 `remove`/`removeAmbient` 同渠道的其他监听器会立即生效，被移除者本轮不再执行。
- `notify` 的消息必须带非空字符串 `event`，传空消息或非法 event 只打日志不抛错。
- 渠道名与事件名都是自由字符串，无命名空间校验：跨模块同名事件会互相串扰，建议以模块前缀命名（如 `shop:item-bought`）。
- `acquire` 访问即创建：拼错渠道名不会报错，只会多出一条空渠道；统计排查时留意 `stats` 里的意外渠道。
- `Affair` 的 `detach` 会清空所有渠道，且渠道重建后监听器不会恢复——重新挂载后需要重新布置全部监听。
- `AffairMessage` 构造私有，只能通过 `NoPayload`/`WithPayload` 创建；自行拼 `AffairPacket` 普通对象也可通过 `notify` 通报，但没有类型层面的 payload 约束。
