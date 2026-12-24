# Sentry — 哨兵结点

## 设计思路

### 定位

Sentry 是 hujo 的全局错误捕获层，负责兜住应用中所有未被业务代码处理的异常：JavaScript 运行时错误、未处理的 Promise 拒绝、原生平台的崩溃回调。它不决定错误如何处理，只负责「看见错误 → 归一化 → 去重 → 交给上报钩子」这一条链路；具体上报到哪（日志系统、HTTP 接口、SaaS 平台）由使用者在 `report` 钩子里自行实现。

### 核心抽象

```
Sentry (Knot)
  ├── __stats: SentryStats                错误统计（total / javascript / promise / native）
  ├── __signatures: Set<string>           去重签名表（FNV-1a 哈希）
  ├── __jsErrorHandler                    window 'error' 监听器
  ├── __promiseErrorHandler               window 'unhandledrejection' 监听器
  └── __nativeErrorHandler               原生 '__errorHandler' 的前一个实现（链式调用）
```

- **Sentry** — 结点入口，`deps` 声明依赖 `access`（原生平台通过 `access.global` 读写 `__errorHandler`）
- **SentryErrorType** — 三类错误的枚举：`JavaScript`（JS 运行时错误）、`Promise`（未处理拒绝）、`Native`（原生崩溃）
- **SentryStats** — 按类型计数的统计快照，只读暴露

### 数据流

```mermaid
flowchart LR
    subgraph 捕获
        E["window 'error'"] --> J["__handleJavascriptError"]
        P["window 'unhandledrejection'"] --> PR["__handlePromiseError"]
        N["native __errorHandler"] --> NA["__handleNativeError"]
    end

    J --> R["__report(type, payload)"]
    PR --> R
    NA --> H["先回调旧的原生处理器\n（保持链式）"] --> R

    R --> N1["归一化 message/stack\n（跨 realm / 非 Error 值）"]
    N1 --> T["timestamp = Now()\ndevice = { os, ...options.device }"]
    T --> S["FNV-1a 签名\ntype|message|stack"]
    S --> D{"签名已存在?"}
    D -- 是 --> X["丢弃（去重）"]
    D -- 否 --> G["登记签名"]
    G --> G2{"对应 report 开关开启\n且 options.report 存在?"}
    G2 -- 是 --> U["options.report(JSON)"]
    G2 -- 否 --> X
```

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\n补全 report* 默认值为 true\n注册 error / unhandledrejection 监听\n（原生平台接管 __errorHandler）
    Attached --> Capturing: 任意错误触发\n计数 → 归一化 → 去重 → 上报
    Attached --> Detached: detach()\n移除监听器\n（原生平台还原 __errorHandler）\n清空签名表
    Detached --> [*]
```

继承自 `Knot` 基类的语义：`attach()` / `detach()` 幂等，`attach()` 完成后 `options` 被冻结，之后不可再修改配置。

### 关键决策

- **三层回退的消息归一化**：Promise 拒绝原因可以是任意值（`throw 'str'`、`reject({code: 1})`、跨 realm 的 Error）。`__normalizeReason` 逐级回退：`message` 属性 → `String()` → `JSON.stringify` → `Object.prototype.toString`，每一级都包 try/catch，保证「序列化拒绝原因」这个动作本身永远不抛错。
- **去重而非节流**：同一个错误（type + message + stack 的 FNV-1a 签名）只上报一次，避免雪崩式错误刷爆上报通道；签名表在 `detach()` 时清空，重连后重新计数。
- **原生处理器链式保留**：接管 `__errorHandler` 时把旧实现存起来，每次原生错误先调用旧处理器再走自己的上报——与宿主（Cocos 原生层）已注册的错误处理共存而不是覆盖。
- **统计与上报解耦**：`__stats` 无论是否开启上报、是否去重都照常累加；去重发生在上报之前。因此 `stats` 反映真实错误量，`report` 收到的条数可能少于它。
- **依赖 access 仅用于原生**：Web/小程序路径只依赖 `globalThis.addEventListener`；`access` 依赖是为了在 `sys.isNative` 时通过 `access.global` 读写 `__errorHandler` 全局槽位。

### 依赖关系

| 依赖 | 类型 | 用途 |
|------|------|------|
| `Knot` | 基类 | 生命周期（attach/detach）、options 冻结、journal 日志 |
| `access` 结点 | 声明依赖 | 原生平台的 `access.global`（读写 `__errorHandler`） |
| `Now` / `OS` | skill 工具 | 上报负载的时间戳与操作系统标识 |
| `HashFNV1a` | skill 工具 | 错误签名去重 |

## 使用手册

### 注册方式

```ts
import { ioc, Sentry } from '@hujo/index';

class App {
  declare sentry: Sentry;
}

ioc.register(Sentry, {
  device: { channel: 'official', uid: 'u-1001' },
  report: (error) => {
    // 上报到任意后端 / SDK
    fetch('https://telemetry.example.com/v1/error', {
      method: 'POST',
      body: error,
    });
  },
});

await ioc.attach(app as unknown as Record<string, Knot>);
// 挂载后 app.sentry 即为实例，全局错误开始被捕获
```

`Sentry` 声明依赖 `access`，请确保 `Access` 已注册（`ioc` 会按 `deps` 自动排序挂载）。

### 核心 API

| API | 说明 |
|-----|------|
| `stats: SentryStats` | 统计快照（只读副本）：`total` / `javascript` / `promise` / `native` |
| `trait` | 结点标识，固定为 `'sentry'` |
| `logger` | 专属 journal 日志器 |
| `attach()` / `detach()` | 挂载 / 卸载（幂等），继承自 `Knot` |

```ts
// 查看统计
const { total, promise } = app.sentry.stats;
if (promise > 10) console.warn('未处理拒绝过多');

// 卸载（停止捕获）
await app.sentry.detach();
```

### 配置项

| 配置项 | 类型 | 默认 | 说明 |
|--------|------|------|------|
| `report` | `(error: string) => void` | 无 | 上报回调，参数为错误负载的 JSON 字符串；不配置则只计数不上报 |
| `reportJavascript` | `boolean` | `true` | 是否上报 JS 运行时错误（计数不受影响） |
| `reportPromise` | `boolean` | `true` | 是否上报未处理的 Promise 拒绝 |
| `reportNative` | `boolean` | `true` | 是否上报原生错误 |
| `device` | `Record<string, unknown>` | 无 | 附加设备信息，与 `{ os }` 合并后进入每条上报负载 |

上报负载结构（`report` 收到的 JSON 字符串反序列化后）：

```jsonc
{
  "type": "promise",            // javascript | promise | native
  "message": "Cannot read ...",
  "stack": "Error: ...\n  at ...",
  "filename": "main.js",        // 仅 JS 错误
  "lineno": 42,                 // 仅 JS 错误
  "colno": 17,                  // 仅 JS 错误
  "timestamp": "2026-12-25T10:00:00Z",
  "device": { "os": "windows", "channel": "official", "uid": "u-1001" }
}
```

### 典型场景

**只捕获不上报**（开发期观察统计）：

```ts
ioc.register(Sentry, {});
// 之后用 app.sentry.stats 读取错误量
```

**按类型过滤上报**：

```ts
ioc.register(Sentry, {
  reportJavascript: false,       // JS 错误太吵，不上报
  reportPromise: true,
  reportNative: true,
  report: (error) => logService.error('sentry', error),
});
```

**区分环境的设备信息**：

```ts
ioc.register(Sentry, {
  device: {
    version: '1.2.3',
    channel: 'wechat',
    model: sys.platform, // 任意自定义键
  },
  report: (error) => http.post('/telemetry', error),
});
```

## 注意事项

- **去重是全局单向的**：同一签名（type + message + stack）整个会话只上报一次；若错误会随上下文变化（如携带不同 ID 的堆栈），签名自然不同，可以重复上报；但同签名的新实例静默丢弃，`stats` 仍会累加——不要用 `stats.total` 推断上报条数。
- **`options` 挂载后冻结**：`attach()` 完成后 `Object.freeze(options)`，`report` 等配置必须在 `ioc.register` 时一次给定；想换上报目标只能 `detach()` 后重新 link + attach。
- **去重签名表只在 `detach()` 清空**：长期运行的应用中签名表只增不减，理论上随错误种类线性增长；错误种类有界（代码路径有限），一般无需担心。
- **未配置 `report` 则完全不上报**：三个 `report*` 开关默认 `true`，但 `report` 缺省时 `__report` 直接跳过调用——只统计、不上报，不是「默认打到 console」。
- **原生接管依赖既有 `__errorHandler`**：原生平台仅当 `access.global` 中已存在 `__errorHandler` 函数时才会接管（保留旧处理器链式调用）；若宿主从未注册，则原生错误捕获不生效，且写入失败会打 `logger.warn`。
- **统计在去重与开关之前累加**：关闭 `reportPromise` 不会减少 `stats.promise`，所有错误都计入统计，开关只控制 `report` 是否被调用。
- **Web 路径依赖 `globalThis.addEventListener`**：运行环境缺少 `addEventListener`（部分小游戏沙箱）时静默跳过注册，Web 错误捕获不生效，无警告。
- **拒绝原因序列化有多级回退**：跨 realm Error 不是 `instanceof Error`，但 `message`/`stack` 属性仍可原样提取；无法序列化的值（循环引用、抛错的 `toJSON`）最终回退为 `Object.prototype.toString` 结果，不会导致捕获链路本身抛错。
