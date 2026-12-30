# Action — 动作封装

## 设计思路

### 定位

`Action` 是一个轻量的异步动作包装器，用于把一个返回 `Promise<boolean>` 的异步操作包装成具有明确状态（空闲 / 播放中 / 成功 / 失败）和统一结果格式的对象。它不依赖 `Knot`、IoC 或任何引擎 API，适合在业务层管理一次性异步动作（加载、播放、请求等）的重复调用与状态查询。

### 核心抽象

```
Action
  ├── __input: () => Promise<boolean>   实际执行的异步动作
  ├── __state: ActionState              当前状态
  ├── __executor?: ActionResult         播放中的 Promise（缓存后保证只执行一次）
  └── __result?: ActionResult           最终结果 Promise
```

- **Action**：动作对象。构造时接收一个无参异步函数；`play()` 负责启动并缓存执行结果，同时维护状态机。
- **ActionState**：状态枚举，`Idle`、`Playing`、`Success`、`Failure`。
- **ActionResult**：统一结果类型 `Promise<[boolean, Error?]>`，成功为 `[true]`，失败为 `[false, error]`。

### 状态流转

```mermaid
stateDiagram-v2
    [*] --> Idle: new Action(input)
    Idle --> Playing: play()
    Playing --> Success: input Promise resolve
    Playing --> Failure: input Promise reject
    Success --> Success: 再次 play() 返回缓存的 Promise
    Failure --> Failure: 再次 play() 返回缓存的 Promise
```

`play()` 在已有执行器时直接返回同一个 Promise，不会重复执行输入函数；因此一个 `Action` 实例本质上是一次性动作，完成后状态固定为成功或失败，没有内置重置。

### 关键决策

- **幂等播放**：`__executor` 缓存了首次 `play()` 的 Promise，重复调用 `play()` 返回同一 Promise，避免异步动作被意外重复触发。
- **统一结果**：输入函数 resolve 即视为成功，结果固定为 `[true]`；reject 转为 `[false, e]`，调用方通过 `await action.play()` 或 `action.result` 获取结果，不需要额外处理 Promise 拒绝。
- **状态可查询**：除结果外还暴露 `idle` / `playing` / `success` / `failure` 布尔 getter，便于 UI 或流程代码直接判断当前阶段。
- **无外部依赖**：不依赖引擎与框架基础设施，可以直接在任意 TypeScript 环境中使用。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `Action`、`ActionState`、`ActionResult`。

## 使用手册

### 导入

```ts
import { Action, ActionState } from '@hujo/index';
```

### 基本用法

```ts
const action = new Action(async () => {
  await someAsyncWork();
  return true;
});

const [ok, error] = await action.play();
if (ok) {
  // 动作成功
} else {
  // 动作失败，error 为捕获到的异常
}
```

### 状态查询与重复播放

```ts
const action = new Action(async () => {
  await loadSomething();
  return true;
});

action.idle;    // true
const p1 = action.play();
action.playing; // true
const p2 = action.play(); // 返回同一个 Promise，不会再次执行输入函数
p1 === p2;      // true

await p1;
action.success; // true（失败时为 false，action.failure 为 true）
action.state;   // ActionState.Success
action.result;  // Promise<[true]>
```

### 核心 API

| API | 说明 |
| --- | --- |
| `new Action(input)` | 传入 `() => Promise<boolean>` 创建动作 |
| `play(): ActionResult` | 开始执行；已执行过则返回缓存的 Promise |
| `promise` | 当前执行 Promise；未播放时为 `undefined` |
| `result` | 最终结果 Promise；未完成前可能为 `undefined` |
| `state` | 当前 `ActionState` |
| `idle` | 是否处于 `Idle` |
| `playing` | 是否处于 `Playing` |
| `success` | 是否处于 `Success` |
| `failure` | 是否处于 `Failure` |

### 类型

| 类型 | 说明 |
| --- | --- |
| `ActionResult` | `Promise<[boolean, Error?]>` |
| `ActionState` | `Idle` / `Playing` / `Success` / `Failure` |

## 注意事项

- **一次性执行**：`play()` 只执行一次输入函数；成功或失败后再次调用仍返回旧 Promise，不会重试。需要重新执行时请创建新的 `Action`。
- **输入返回值被忽略**：输入函数 resolve 时无论返回 `true` 还是 `false`，结果都会是 `[true]`；只有 Promise reject 才会得到 `[false, error]`。如需表达业务失败，应抛出异常或使用 `Promise.reject`。
- **同步抛错**：`play()` 先设置状态再调用 `this.__input()`。如果传入的函数不是 `async` 函数且在调用时同步抛错，异常会直接抛出 `play()`，状态停留在 `Playing` 且不会生成执行器。建议始终传入 `async` 函数，确保异常转为 rejected Promise。
- **错误处理**：输入 Promise 的 reject 已被 `Action` 捕获并转换为 `[false, error]`，不会产生未处理的 Promise rejection；但仍应检查返回的 `ok` 与 `error`。
- **未播放时的 getter**：未调用 `play()` 时 `promise` 与 `result` 均为 `undefined`，使用前需判断。
- **非 Knot**：`Action` 不参与 IoC 注册与生命周期管理，直接 `new` 使用即可。
