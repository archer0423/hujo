# FSM — 状态机模块

## 设计思路

### 定位

FSM 是 hujo `kernel/cord/` 下的通用有限状态机模块，提供同步与异步两套实现，用于管理具有明确状态、事件、守卫和动作的业务流程。它不依赖 `Knot`、IoC 或引擎 API，既可用于每帧驱动的 AI / 输入 / UI 交互，也可用于加载流程、断线重连等需要 `await` 的异步编排。

模块按执行模型拆成两套同形 API：

- **`SyncStateMachine`**：一次 `send` 在一条调用栈内完成转移并同步返回新状态，适合需要立即得到结果的场景。
- **`AsyncStateMachine`**：`guard` / `action` 可以返回 Promise，同一台机器的多次 `send` 自动按调用顺序串行排队。

两者的配置结构相同，区别只在于动作/守卫是否允许返回 Promise，因此同一张状态图可以先同步实现，后续需要异步时平滑替换为异步机。

### 核心抽象

```
kernel/cord/fsm/
  ├── fsm.typings.ts   类型与配置定义
  ├── fsm.sync.ts      SyncStateMachine
  ├── fsm.async.ts     AsyncStateMachine
  └── fsm.util.ts      内部工具（不对外导出）
        ├── candidates()        挑选候选转移
        ├── runSyncAction()     执行同步动作并拦截 Promise
        ├── emitTransition()    广播转移
        ├── isThenable()        thenable 探测
        ├── toList()            单值/数组归一化
        └── noop()
```

- **状态与事件**：通过泛型 `S extends string`、`E extends string`、`C extends object` 描述状态名、事件名与业务上下文类型；`states` 使用 `Record<S, ...>` 要求覆盖每个状态，漏写在编译期报错。
- **StateDef**：每个状态可配置 `entry`、`exit`、`on` 事件表与 `final` 终态标记。
- **Transition**：每条转移可配置 `target`、`guard`、`action`；`target` 省略或等于当前状态时为**内部转移**。
- **OnMap**：事件到转移（单条或候选数组）的映射，并支持 `'*'` 通配事件兜底。
- **Context**：业务状态载体，状态机不复制、不重置它，guard 与 action 拿到的是同一个引用。
- **TransitionInfo / Listener**：转移完成后广播 `{ from, to, event }` 快照，支持多个订阅者。

### 转移流程

```mermaid
flowchart TD
    A["send(event)"] --> B{"当前状态是终态?"}
    B -- 是 --> R["返回当前状态<br/>不广播"]
    B -- 否 --> C["按候选顺序求值 guard<br/>具名事件在前，'*' 在后"]
    C --> D{"找到第一个通过的转移?"}
    D -- 否 --> R
    D -- 是 --> E["exit(from)<br/>仅跨状态转移"]
    E --> F["切换 state = to"]
    F --> G["action"]
    G --> H["entry(to)<br/>仅跨状态转移"]
    H --> I["广播 TransitionInfo"]
    I --> O["返回 to"]
    E -. "任意步骤抛错" .-> X["state 回滚为 from<br/>不广播并抛出错误"]
    F -.-> X
    G -.-> X
    H -.-> X
```

- **候选优先级**：当前状态 `on[event]` 的候选在前，`on['*']` 的候选在后；数组按顺序求值，第一个 guard 通过（无 guard 视为恒真）的转移生效，后续候选不再评估。
- **内部转移**：`target` 省略或 `target === from` 时不执行 `exit` / `entry`，只执行 `action`，但仍会广播（`to === from`）。
- **终态**：`final: true` 的状态不响应任何事件，`send` 静默返回当前状态、`can` 返回 `false`，其事件表被忽略；终态只能进入、不能离开。
- **失败回滚**：任意 `exit` / `action` / `entry` 抛错时，状态指针回滚到转移前的 `from`，不广播，错误向上抛出；已经执行过的业务副作用不会撤销。
- **初始状态**：构造时直接处于 `initial`，不会执行其 `entry`。

### 同步与异步的差异

| 维度 | `SyncStateMachine` | `AsyncStateMachine` |
| --- | --- | --- |
| `send` 返回 | 新状态 `S` | `Promise<S>` |
| guard | 同步布尔 | 可为 Promise，逐个 `await` |
| action / entry / exit | 必须同步 | 可为 Promise，逐步 `await` |
| 并发 `send` | 同步完成，无队列 | 串行排队，落点顺序与调用顺序一致 |
| 延时事件 | 不支持，传入 `delay` 抛错 | 支持，到点后才入队 |
| 失败处理 | 同步抛错 | 返回 rejected Promise |
| `can` | 同步返回布尔 | 异步返回 `Promise<boolean>` |

**异步队列**：`send()` 会立即把转移任务接到内部队列尾部，前一个转移完成后才开始下一个；每个调用拿到的是自己那次转移的 Promise。队列自身吞掉拒绝，因此某次转移失败不会卡死后续排队任务。

### 关键决策

- **双实现而非全异步**：每帧 AI、输入、UI 等同步场景不需要 Promise 与队列开销，保留同步实现可以让 `send` 直接返回状态，也更容易在调试时追踪调用栈。
- **转移顺序固定**：`exit → 切换状态 → action → entry → 广播`，保证动作看到的状态与转移阶段一致；内部转移只跑 action，适合“状态不变但触发副作用”的事件。
- **守卫可配置候选数组**：同一事件可以按优先级排列多条候选转移，适合“条件 A 走 A，否则走 B”的配置式写法。
- **同步动作运行时拦截 Promise**：TypeScript 允许返回 Promise 的函数赋给返回 `void` 的类型，因此同步机在运行时探测 thenable，发现异步动作立即抛错并回滚，避免副作用在转移完成后才异步落地。
- **订阅错误隔离**：单个 listener 抛错会被捕获并 `console.error('[fsm] listener 抛出异常：', err)`，不影响其它订阅者，也不回滚已经完成的转移。
- **配置只读约定**：配置对象与状态表在构造后视为只读，运行期改写 `states` 不受支持。

### 依赖关系

- **内部依赖**：`fsm.sync.ts` 与 `fsm.async.ts` 依赖 `fsm.typings.ts` 的类型和 `fsm.util.ts` 的候选挑选、同步动作执行、广播工具；`fsm.util.ts` 标注 `@internal`，不对外导出。
- **外部依赖**：无。
- **对外导出**：`kernel/index.ts` 导出 `fsm.async`、`fsm.sync`、`fsm.typings`，业务代码从 `@hujo/index` 导入 `SyncStateMachine`、`AsyncStateMachine` 及相关类型。

## 使用手册

### 导入

```ts
import {
  SyncStateMachine,
  AsyncStateMachine,
  type SyncMachineConfig,
  type AsyncMachineConfig,
  type TransitionInfo,
  type SendOptions,
} from '@hujo/index';
```

### 同步状态机

```ts
type St = 'idle' | 'walk';
type Ev = 'start' | 'stop';

const fsm = new SyncStateMachine<St, Ev, { speed: number }>({
  initial: 'idle',
  context: { speed: 0 },
  states: {
    idle: {
      entry: (c) => (c.speed = 0),
      on: {
        start: { target: 'walk' },
      },
    },
    walk: {
      entry: (c) => (c.speed = 2),
      on: {
        stop: { target: 'idle' },
      },
    },
  },
});

fsm.state;           // 'idle'
fsm.matches('idle'); // true
fsm.can('start');    // true
fsm.send('start');   // 'walk'
fsm.context.speed;   // 2
```

### 守卫、候选与通配事件

```ts
type St = 'idle' | 'run' | 'walk';
type Ev = 'move' | 'reset';

const fsm = new SyncStateMachine<St, Ev, { stamina: number }>({
  initial: 'idle',
  context: { stamina: 10 },
  states: {
    idle: {
      on: {
        move: [
          { target: 'run', guard: (c) => c.stamina > 5 },
          { target: 'walk' },
        ],
        '*': { target: 'idle' }, // 具名事件全部未命中时兜底
      },
    },
    run: {
      on: {
        reset: { target: 'idle' },
      },
    },
    walk: {
      on: {
        reset: { target: 'idle' },
      },
    },
  },
});

fsm.send('move'); // 'run'
```

### 内部转移与终态

```ts
type St = 'playing' | 'finished';
type Ev = 'tick' | 'done';

const fsm = new SyncStateMachine<St, Ev, { score: number }>({
  initial: 'playing',
  context: { score: 0 },
  states: {
    playing: {
      on: {
        tick: {
          // 省略 target：内部转移，只执行 action，不触发 exit/entry
          action: (c) => (c.score += 1),
        },
        done: { target: 'finished' },
      },
    },
    finished: {
      final: true, // 终态：不再响应任何事件
    },
  },
});

fsm.send('tick'); // 'playing'，score 变为 1
fsm.send('done'); // 'finished'
fsm.can('tick');  // false
fsm.send('tick'); // 'finished'（静默返回当前状态）
```

### 订阅转移

```ts
const unsubscribe = fsm.subscribe((info) => {
  console.log(`${info.from} --${info.event}--> ${info.to}`);
});

// 不再需要时取消订阅（重复调用无副作用）
unsubscribe();
```

### 异步状态机

```ts
type St = 'idle' | 'loading' | 'ready';
type Ev = 'load' | 'done';

const fsm = new AsyncStateMachine<St, Ev, { data: unknown }>({
  initial: 'idle',
  context: { data: null },
  states: {
    idle: {
      on: {
        load: { target: 'loading' },
      },
    },
    loading: {
      entry: async (c) => {
        c.data = await fetch('/cfg').then((r) => r.json());
      },
      on: {
        done: {
          target: 'ready',
          guard: async (c) => c.data !== null,
        },
      },
    },
    ready: {},
  },
});

await fsm.send('load'); // 等 loading.entry 中的 fetch 完成
await fsm.send('done'); // 'ready'
```

### 异步延时事件

```ts
const options: SendOptions = { delay: 1000 };
const state = await fsm.send('done', options);
```

`delay` 仅 `AsyncStateMachine` 支持；到点后才把事件加入队列，与其他 `send` 一样串行执行。状态机不提供取消接口，调用方需自行管理生命周期（例如在场景切换时避免已排队的延时事件继续生效）。

### 核心 API

**SyncStateMachine**

| API | 说明 |
| --- | --- |
| `new SyncStateMachine(config)` | 使用 `SyncMachineConfig` 构造，初始化为 `initial`（不执行 entry） |
| `state` | 当前状态 |
| `context` | 业务状态载体（与配置同一引用） |
| `matches(state)` | 是否处于指定状态 |
| `subscribe(listener)` | 订阅转移，返回取消订阅函数 |
| `send(event, options?)` | 同步执行一次转移并返回新状态；无可用转移返回当前状态；不支持 `delay` |
| `can(event)` | 判断当前能否触发转移；会真正执行 guard |

**AsyncStateMachine**

| API | 说明 |
| --- | --- |
| `new AsyncStateMachine(config)` | 使用 `AsyncMachineConfig` 构造 |
| `state` / `context` / `matches(state)` | 同同步机 |
| `subscribe(listener)` | 同同步机 |
| `send(event, options?)` | 入队并返回 `Promise<S>`，转移完成后结算；支持 `delay` |
| `can(event)` | 异步判断当前能否触发转移；会 `await` guard |

**类型**

| 类型 | 说明 |
| --- | --- |
| `MaybePromise<T>` | `T \| Promise<T>` |
| `TransitionInfo<S, E>` | 转移快照 `{ from, to, event }` |
| `Listener<S, E>` | `(info: TransitionInfo<S, E>) => void` |
| `SendOptions` | `{ delay?: number }`，延时仅异步机支持 |
| `OnMap<E, T>` | 事件到 `T \| T[]` 的映射，含 `'*'` 通配事件 |
| `SyncGuard` / `AsyncGuard` | 守卫函数 `(context, event, from) => boolean / MaybePromise<boolean>` |
| `SyncAction` / `AsyncAction` | 动作函数 `(context, event, from, to) => void / MaybePromise<void>` |
| `SyncTransition` / `AsyncTransition` | `{ target?, guard?, action? }` |
| `SyncStateDef` / `AsyncStateDef` | `{ entry?, exit?, on?, final? }` |
| `SyncMachineConfig` / `AsyncMachineConfig` | `{ initial, context, states }` |

## 注意事项

- **初始 entry 不执行**：构造后直接处于 `initial`，不会运行初始状态的 `entry`；需要初始化副作用时，显式 `send` 一个事件或自行调用初始化逻辑。
- **无可用转移静默返回**：事件在当前状态没有匹配候选时，`send` 返回当前状态且不广播、不抛错；需要判断时使用 `can()`。
- **`can()` 会执行 guard**：同步机与异步机的 `can` 都会真正求值 guard（可能有副作用），且不预留转移；从 `can` 到 `send` 之间 context 可能变化，异步队列中更可能已经过期，不要用 `can` 的结果推断后续 `send` 的落点。
- **失败只回滚状态指针**：动作/守卫/entry/exit 抛错时，`state` 回滚到 `from`、不广播，但已执行过的副作用不会撤销；状态机只保证状态一致，不负责业务补偿。
- **同步机不支持延时**：向 `SyncStateMachine.send` 传入非零 `delay` 会抛出 `'同步状态机不支持延时事件，请改用 AsyncStateMachine'`。
- **同步机禁止异步动作**：`SyncAction` 返回 `void`，但 `async` 函数在类型上仍可通过；运行时若探测到动作返回 Promise，会抛错并回滚状态，提示改用 `AsyncStateMachine`。请保持同步机中的 action / entry / exit 完全同步。
- **不要在同步动作中重入 `send`**：外层转移不会因内层改了状态而中止，可能导致 `exit` / `entry` 顺序错乱并返回错误的状态。需要级联转移时，在外层 `send` 返回后由调用方继续发送。
- **异步机死锁风险**：在异步动作、`entry` 或 `exit` 中 `await` 同一台机器的 `send` 会永久挂起——该 `send` 排在当前转移之后，而当前转移正等待它。需要级联转移时，应在动作完成后返回，再由调用方继续发送。
- **异步机无抢占**：长耗时动作会把后续事件一直压在队列里；需要可打断的等待时，应在动作内部自行做 race，状态机不提供取消或抢占。
- **异步延时事件的顺序**：`delay` 到点后才入队，因此多次延时 `send` 的实际执行顺序取决于各自到点时间，而非调用顺序；没有取消接口，需调用方管理生命周期。
- **监听器错误隔离**：listener 抛错会被捕获并 `console.error`，不会影响其它 listener，也不会回滚状态或中断转移。
- **配置视为只读**：构造后修改 `states` 不被支持；`context` 是共享引用，动作中修改会直接影响后续 guard 与业务侧读取。
- **终态不可离开**：`final: true` 的状态忽略其事件表，只能进入不能离开；如需重新开始，请创建新的状态机实例。
- **非 Knot**：FSM 是纯状态管理工具，不参与 IoC 注册与生命周期管理。
