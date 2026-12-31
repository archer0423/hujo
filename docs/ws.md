# Ws — WebSocket 连接结点

## 设计思路

### 定位

Ws 是 hujo 的长连接网络层，负责把「建连、收消息、断线重连、保活」从业务代码中剥离。它基于全局 `WebSocket` 构建（浏览器与微信小游戏真机均由运行时提供），业务侧只关心四件事：`connect` 建连、`send` 发消息、在 `onMessage` 里拿解码后的数据、需要时 `close`。服务器地址、端口、协议（ws/wss）、路径、消息编解码器（decoder/encoder）、连接回调、自动重连与心跳均可配置；重连采用指数退避，心跳可选超时检测。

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

结点生命周期沿用 Knot 基类：`ioc.register` → `attach`（只初始化，不自动建连；建连时机由业务调用 `connect()` 决定，例如先完成 http 鉴权）→ 使用 → `detach`（主动关闭并清理定时器）。连接级状态流转：

```mermaid
stateDiagram-v2
    [*] --> 连接中: connect / 重连定时器到点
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

- **attach 不自动建连** — 建连时机交给业务（如先完成 http 鉴权再 `connect()`），`attach` 不阻塞启动流程；连接结果通过 `onOpen/onError/onClose` 回调通知，失败后由重连机制接管。
- **重连统一在 onclose 处理** — `onerror` 通知错误后，若 socket 尚未关闭则主动调用 `close()` 兜底（部分小游戏运行时错误后不触发 `onclose`）；重连只在 `onclose` 调度，避免重复计时。
- **主动关闭不重连** — `close()` 置 `__manual`，`onclose` 里据此跳过重连；`connect()` 重置该标志、取消挂起的重连定时器并清零重连计数。心跳超时断开则视为非主动关闭，走自动重连。
- **指数退避** — 延迟为 `min(reconnectInterval × 2^(attempt-1), reconnectMaxInterval)`；连接成功后 `attempt` 清零，连续失败达到 `reconnectMax` 后停止重连并告警。
- **心跳超时以「收到任意消息」为存活依据** — 发出心跳时若尚无等待中的检测则启动 `heartbeatTimeout` 定时器（已有则不重设，避免永不超时），收到任意消息即清除；超时未收到任何消息判定断线，主动关闭连接并触发重连。`heartbeatTimeout <= 0` 时只发心跳不检测。
- **二进制统一 ArrayBuffer** — 建连后设置 `binaryType = 'arraybuffer'`，避免浏览器默认 Blob 无法被默认解码器处理。
- **默认编解码器** — 解码：文本尝试 `JSON.parse`，失败返回原文，二进制原样返回；编码：文本/二进制原样发送，其余 `JSON.stringify`。业务可通过 `decoder`/`encoder` 覆盖。
- **心跳绕过 encoder** — 心跳内容属于协议层数据，由 `__rawSend` 原样发送，不受业务封包格式影响。
- **Protobuf 编解码器可选外置** — `codec/` 下的 `pb.codec.ts` 提供独立的 protobuf wire-format 编解码器 `PbCodec`，零依赖，业务按 schema 描述接入 `encoder`/`decoder`；不使用时不产生开销。

### 依赖关系

- **上游**：仅依赖 `core/knot`（`Knot` 基类）与 `skill/might`（`RunSync` 回调隔离）；`logger` 由基类经 `journal` 提供。`deps: []`。
- **下游**：由 `kernel/index.ts` 导出（`ws.ts` + `ws.typings.ts` + `codec/pb.codec.ts` + `codec/pb.typings.ts`），在 `bootloader.ts` 注册后被业务层使用。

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
// attach 不自动建连：完成鉴权等准备后由业务调用 connect()
app.ws.connect();
```

### 核心 API

| API | 说明 |
| --- | --- |
| `connected` | 是否已连接（可发送） |
| `url` | 拼接后的完整连接地址 |
| `connect()` | 主动连接（已连接或连接中忽略） |
| `close()` | 主动关闭，不触发自动重连 |
| `send(data)` | 经 `encoder` 封包后发送，未连接或编码失败返回 `false` |

### Protobuf 编解码器

`codec/pb.codec.ts` 提供可选的 Protobuf（wire format）编解码器 `PbCodec`，零依赖、不解析 `.proto` 文件，用字段数组描述 schema。`codec/pb.io.ts`（wire 读写器）与 `codec/pb.ts`（消息体编解码）是内部实现，不对外导出，业务只通过 `PbCodec` 使用：

```ts
import { type PbSchema } from '@hujo/index';

const ChatSchema: PbSchema = [
  { id: 1, name: 'uid', type: 'int64' },
  { id: 2, name: 'text', type: 'string' },
  { id: 3, name: 'tags', type: 'string', repeated: true },
  { id: 4, name: 'pos', type: 'message', message: [
    { id: 1, name: 'x', type: 'float' },
    { id: 2, name: 'y', type: 'float' }
  ] }
];
```

| 类型 | 编码 |
| --- | --- |
| `int32` / `int64` / `uint32` / `uint64` | varint（`int32/int64` 负数按 64 位补码） |
| `sint32` / `sint64` | zigzag varint |
| `bool` / `enum` | varint（`enum` 为整数） |
| `fixed32` / `sfixed32` / `float` | 4 字节小端 |
| `fixed64` / `sfixed64` / `double` | 8 字节小端 |
| `string` | UTF-8，length-delimited |
| `bytes` | length-delimited；编码接受 `ArrayBuffer | Uint8Array`，解码返回 `ArrayBuffer` |
| `message` | 嵌套消息（需提供 `message` schema） |

- **repeated** — 标量类型按 packed 编码，解码兼容 packed 与非 packed；`string/bytes/message` 逐条编码。
- **字段规则** — 编码时值为 `undefined/null` 的字段与空 repeated 数组跳过；解码时未出现的字段不填充默认值，未知字段按 wire 类型跳过。
- **wire 校验** — 解码时字段 wire 类型与 schema 不匹配会抛错，由 Ws 的 `onMessage` 解码异常路径记录日志并丢弃该消息。

**多消息类型（PbCodec 统一编解码器）**

一条连接上收发多种消息时，使用 `PbCodec` 类按消息号注册/注销 schema，统一处理编解码。协议包由 6 字节自定义消息头 + 消息体构成（头部字段均为 uint16，默认大端，可在构造时传入 `'little'` 指定小端）：

| 偏移 | 长度 | 字段 | 说明 |
| --- | --- | --- | --- |
| 0 | 2 | 消息号 | uint16（0..65535），用于映射 schema |
| 2 | 2 | 请求号 | uint16（1..65535），编码时自动分配，从 1 开始，65535 后回到 1 循环 |
| 4 | 2 | 消息体长度 | uint16，消息体字节数（上限 65535） |
| 6 | 长度 | 消息体 | 按消息号对应 schema 编码的 protobuf 数据 |

```ts
import { PbCodec } from '@hujo/index';

const codec = new PbCodec(); // 默认大端；小端：new PbCodec('little')
codec.register(1001, [{ id: 1, name: 'uid', type: 'int64' }]);
codec.register(1002, ChatSchema);

ioc.register(Ws, {
  // ...
  encoder: codec.encoder,
  decoder: codec.decoder,
  onMessage: (packet) => { /* { msgId, seq, data } */ }
});

// 业务发送：{ msgId, data, seq? }，seq 省略时自动分配
ws.send({ msgId: 1002, data: { uid: 1, text: 'hi' } });

// 直接编解码协议包
const bytes = codec.encoder({ msgId: 1002, data: { uid: 1, text: 'hi' } }); // 6 字节头 + 消息体
const packet = codec.decoder(bytes); // { msgId: 1002, seq: 1, data: { uid: 1, text: 'hi' } }

// 注销（注销后该消息号编解码抛错）
codec.unregister(1001);
```

| API | 说明 |
| --- | --- |
| `new PbCodec(endian?)` | 创建编解码器；`endian` 为 `'big'`（默认）或 `'little'`，决定消息头字节序 |
| `register(msgId, schema)` | 注册消息号的 schema（重复注册覆盖；消息号 0..65535） |
| `unregister(msgId)` | 注销消息号 |
| `encoder` / `decoder` | 协议包编解码函数，可直接配给 `WsOptions.encoder/decoder`：收发 `{ msgId, data, seq? }` / 返回 `{ msgId, seq, data }` |

- 未注册消息号、头部长度不足 6 字节、头部长度字段与实际消息体不符、消息体超过 65535 字节、请求号不在 1..65535 时都会抛错；由 Ws 解码异常路径记录日志并丢弃该消息。
- 编码失败（未注册、参数非法、编码出错）不会消耗请求号。

**从 .proto 生成 PbSchema**

`scripts/proto-to-schema.mjs` 可离线把 `.proto` 解析为 `PbSchema` 映射并生成 TS 模块，供 `PbCodec` 注册：

```bash
# 单个文件 → 指定输出文件（不传 -o 输出到标准输出）
node scripts/proto-to-schema.mjs proto/chat.proto -o src/chat.schemas.ts
# 目录递归扫描 → 每个 .proto 生成同名 .schemas.ts（-o 缺省为输入目录）
node scripts/proto-to-schema.mjs proto/ -o src/schemas/
# 查看完整参数与示例
node scripts/proto-to-schema.mjs --help
```

生成的模块导出 `Schemas: Record<string, PbSchema>`（键为顶层 message 名）：

```ts
import { PbCodec } from '@hujo/index';
import { Schemas } from './chat.schemas';

const codec = new PbCodec();
codec.register(1001, Schemas.Chat);
```

支持 proto3 常用语法子集：`message`（含嵌套，内联到引用处）、`enum`（字段映射为 `enum` 整数）、`oneof`（展开为普通字段）、`repeated/optional/required`、`map`（转为 repeated 的 `{ key, value }` 消息，字段值为 `[{ key, value }]` 数组）、字段选项、跨文件 `import`（相对当前文件解析，只输出入口文件定义的顶层 message，被 import 的类型内联展开）；忽略 `syntax/package/import` 声明/`option`（支持嵌套花括号的值）/`reserved/service/rpc/extend`。不支持循环引用 message（解析时报错）。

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
- **Protobuf 64 位字段用 number 表示** — 编解码内部使用 `BigInt` 处理 64 位整数，返回值统一为 `number`（超过 2^53 会丢精度）；需要精确大整数时不要用 64 位字段。
- **schema 来源** — 运行时编解码器不解析 `.proto` 文件，字段号/类型需与对端保持一致；可用 `scripts/proto-to-schema.mjs` 离线把 `.proto`（单文件或目录）转成 `PbSchema`（见上文）；同一非 repeated 字段重复出现时后者覆盖（不合并嵌套消息）。
- **小游戏事件字段差异** — `onclose` 事件的 `code/reason` 在个别运行时可能缺失，缺省回退为 `0 / ''`。
- **主动关闭后立即重连** — `close()` 后立刻 `connect()` 会丢弃 CLOSING 的旧连接并新建，旧连接迟到的 `onclose` 被守卫忽略，不会再触发 `onClose`。
- **自检脚本** — `node scripts/check-ws.mjs`（或 `npm run check:ws`）用 mock `WebSocket` 覆盖重连、心跳、重入场景。
- **重连成功重置计数** — `reconnectMax` 约束的是连续失败次数；连接成功后计数清零。
- **调用时机** — `attach` 只做初始化、不会自动建连，`connect()`/`close()`/`send()` 应在 `attach` 之后调用（`link` 前访问 `options` 会抛错）。
- **日志脱敏** — 创建失败、连接错误等日志与错误信息会去掉 `path` 中的查询串与锚点，避免 token 进入日志；回调中的 `url` 仍为完整地址。
