# Ws — WebSocket 连接结点

## 设计思路

### 定位

Ws 是 hujo 的长连接网络层，负责把「建连、收消息、断线重连、保活」从业务代码中剥离。它基于全局 `WebSocket` 构建（浏览器与微信小游戏真机均由运行时提供），业务侧只关心三件事：`send` 发消息、在 `onMessage` 里拿解码后的数据、需要时 `close`。服务器地址、端口、协议（ws/wss）、路径、消息编解码器（decoder/encoder）、连接回调、自动重连与心跳均可配置；重连采用指数退避，心跳可选超时检测。

### 核心抽象

```
Ws (Knot<WsOptions>, trait='ws')
  ├── __socket: WebSocket | undefined          当前连接（过期连接的事件被忽略）
  ├── __attempt: number                        当前连续重连序号（成功后清零）
  ├── __manual: boolean                        是否主动关闭（决定 onclose 是否重连）
  ├── __reconnectTimer                         重连定时器
  ├── __heartbeatTimer                         心跳定时器
  └── __heartbeatTimeoutTimer                  心跳超时检测定时器
```

- **Ws** — 结点入口，`connect/close/send` 三个 API；`connected` 反映当前连接是否可发送，`url` 给出拼接后的完整地址。
- **完整地址** — `${wss|ws}://${server}:${port}${path}`；`port` 缺省按协议取 443/80，`path` 缺省 `/`。
- **连接守卫** — 每个 socket 的事件处理器先比对 `this.__socket === socket`，旧连接的迟到事件（手动关闭后重连、心跳超时断开等场景）不会污染当前状态。
- **回调隔离** — 所有回调经 `RunSync`（`skill/might`）受控执行，回调自身异常只打日志，绝不影响连接与重连主流程。

### 生命周期与数据流

结点生命周期沿用 Knot 基类：`ioc.register` → `attach`（自动建连，不等待连接成功）→ 使用 → `detach`（主动关闭并清理定时器）。连接级状态流转：

```mermaid
stateDiagram-v2
    [*] --> 连接中: attach / connect / 重连定时器到点
    连接中 --> 已连接: onopen → 重置 attempt、启动心跳、onOpen
    连接中 --> 已关闭: onclose（创建失败或建连失败）
    已连接 --> 已连接: onmessage → 清心跳超时 → decoder → onMessage
    已连接 --> 已连接: 心跳定时器 → __rawSend(payload)
    已连接 --> 已关闭: onclose / 心跳超时 close / 手动 close
    已关闭 --> 重连等待: 非主动关闭且 reconnect
    重连等待 --> 连接中: 延迟到点（指数退避）
    已关闭 --> [*]: 主动关闭或达到 reconnectMax
```

单次消息的完整数据流：

```mermaid
flowchart TD
    M["onmessage(ev)"] --> G{"this.__socket === socket?"}
    G -- 否 --> X["忽略（过期连接）"]
    G -- 是 --> T["__clearHeartbeatTimeout（收到消息即存活）"]
    T --> P["decoder ?? 默认解码器（JSON 失败回退原文）"]
    P -- 解码异常 --> E["logger.error，丢弃该消息"]
    P -- 成功 --> C["RunSync 隔离执行 onMessage(data)"]
    S["send(data)"] --> EN["encoder ?? 默认编码器（文本/二进制原样，其余 JSON）"]
    EN -- 编码异常 --> EE["logger.error，返回 false"]
    EN -- 成功 --> RS["__rawSend(raw)"]
```

### 关键决策

- **attach 不等待连接建立** — 长连接不应阻塞启动流程；连接结果通过 `onOpen/onError/onClose` 回调通知，失败后由重连机制接管。
- **重连统一在 onclose 处理** — `onerror` 通知错误后，若 socket 尚未关闭则主动调用 `close()` 兜底（部分小游戏运行时错误后不触发 `onclose`）；重连只在 `onclose` 调度，避免重复计时。
- **主动关闭不重连** — `close()` 置 `__manual`，`onclose` 里据此跳过重连；`connect()`/`attach` 重置该标志、取消挂起的重连定时器并清零重连计数。心跳超时断开则视为非主动关闭，走自动重连。
- **指数退避** — 延迟为 `min(reconnectInterval × 2^(attempt-1), reconnectMaxInterval)`；连接成功后 `attempt` 清零，连续失败达到 `reconnectMax` 后停止重连并告警。
- **心跳超时以「收到任意消息」为存活依据** — 发出心跳时若尚无等待中的检测则启动 `heartbeatTimeout` 定时器（已有则不重设，避免永不超时），收到任意消息即清除；超时未收到任何消息判定断线，主动关闭连接并触发重连。`heartbeatTimeout <= 0` 时只发心跳不检测。
- **二进制统一 ArrayBuffer** — 建连后设置 `binaryType = 'arraybuffer'`，避免浏览器默认 Blob 无法被默认解码器处理。
- **默认编解码器** — 解码：文本尝试 `JSON.parse`，失败返回原文，二进制原样返回；编码：文本/二进制原样发送，其余 `JSON.stringify`。业务可通过 `decoder`/`encoder` 覆盖。
- **心跳绕过 encoder** — 心跳内容属于协议层数据，由 `__rawSend` 原样发送，不受业务封包格式影响。

### 依赖关系

- **上游**：仅依赖 `core/knot`（`Knot` 基类）与 `skill/might`（`RunSync` 回调隔离）；`logger` 由基类经 `journal` 提供。`deps: []`。
- **下游**：由 `kernel/index.ts` 导出（`ws.ts` + `ws.typings.ts`），在 `bootloader.ts` 注册后被业务层使用。

## 使用手册

### 注册

```ts
// bootloader.ts
import { Ws } from '@hujo/index';

ioc.register(Ws, {
  server: '10.0.0.8',          // 缺省 '127.0.0.1'
  port: 7001,                  // 缺省按协议 80 / 443
  secure: false,               // true 使用 wss
  path: '/ws',                 // 缺省 '/'
  decoder: (raw) => JSON.parse(String(raw)),
  encoder: (data) => JSON.stringify(data),
  reconnect: true,             // 自动重连，缺省 false
  reconnectInterval: 3000,     // 基础间隔（毫秒），指数退避
  reconnectMaxInterval: 30000, // 退避上限（毫秒）
  reconnectMax: 10,            // 最大重连次数，缺省不限制
  heartbeatInterval: 10000,    // 心跳间隔（毫秒），<= 0 关闭
  heartbeatPayload: 'ping',    // 心跳内容（文本或 ArrayBuffer），缺省 'ping'
  heartbeatTimeout: 5000,      // 发出心跳后未收到消息的超时（毫秒），<= 0 不检测
  onOpen: () => {},
  onMessage: (data) => {},
  onClose: (info) => {},
  onError: (err) => {},
  onReconnect: (info) => {}
});

await ioc.attach(app);
// 此后 app.ws 可用，attach 时自动发起连接
```

### 核心 API

| API | 说明 |
| --- | --- |
| `connected` | 是否已连接（可发送） |
| `url` | 拼接后的完整连接地址 |
| `connect()` | 主动连接（已连接或连接中忽略） |
| `close()` | 主动关闭，不触发自动重连 |
| `send(data)` | 经 `encoder` 封包后发送，未连接或编码失败返回 `false` |

### 回调参数

| 回调 | 参数 |
| --- | --- |
| `onOpen` | `{ url }` |
| `onMessage` | 解码后的数据 |
| `onClose` | `{ url, code, reason, manual }`，主动关闭亦触发 |
| `onError` | `Error` |
| `onReconnect` | `{ url, attempt, delay }`，调度重连时触发 |

## 注意事项

- **发送前判连接** — `send` 未连接时直接返回 `false`，不做离线缓冲；需要排队发送请由业务层在 `onOpen` 后发起。
- **心跳内容不经 encoder** — `heartbeatPayload` 为原始文本或二进制（`ArrayBuffer`），直接写入 socket，业务无需关心其封包格式。
- **心跳内容由业务定义** — 结点只负责定时发送 `heartbeatPayload` 与超时检测；服务端需对该内容返回任意消息（如 `pong`）才能维持连接存活判定。
- **小游戏事件字段差异** — `onclose` 事件的 `code/reason` 在个别运行时可能缺失，缺省回退为 `0 / ''`。
- **主动关闭后立即重连** — `close()` 后立刻 `connect()` 会丢弃 CLOSING 的旧连接并新建，旧连接迟到的 `onclose` 被守卫忽略，不会再触发 `onClose`。
- **自检脚本** — `node scripts/check-ws.mjs`（或 `npm run check:ws`）用 mock `WebSocket` 覆盖重连、心跳、重入场景。
- **重连成功重置计数** — `reconnectMax` 约束的是连续失败次数；连接成功后计数清零。
- **调用时机** — `connect()`/`close()`/`send()` 应在 `attach` 之后调用（`link` 前访问 `options` 会抛错）。
- **日志脱敏** — 创建失败、连接错误等日志与错误信息会去掉 `path` 中的查询串与锚点，避免 token 进入日志；回调中的 `url` 仍为完整地址。
