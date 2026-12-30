# Http — HTTP 请求结点

## 设计思路

### 定位

Http 是 hujo 的统一网络请求层，负责把「发请求、等响应」这件事从业务代码中剥离。它基于 `XMLHttpRequest` 构建——而不是 `fetch`：微信小游戏真机环境没有 `fetch` / `AbortController`，XHR 由 Cocos 引擎适配层提供（底层支撑为 `wx.request`），是唯一全平台可用的传输层。业务侧只关心三件事：`get/post` 拿 `HttpResponse`，超时自动重试，需要时主动中断。可配置请求头、响应解析器、超时、重试次数、服务器地址与端口；并发同键请求自动复用同一底层请求；可选响应缓存让重复 GET 先回缓存再静默更新。

### 核心抽象

```
Http (Knot<HttpOptions>, trait='http')
  ├── __inflight: Map<string, InflightItem>    进行中请求（请求复用 + 中断定位）
  │     └── InflightItem
  │           ├── promise: Promise<HttpResponse>   共享的响应 Promise
  │           ├── cacheWanted: boolean             写入缓存意图（发起方与复用方合并）
  │           └── cancel(): void                   中断入口（写 ctl → xhr.abort）
  └── __cache: Map<string, HttpResponse>       已完成响应缓存（插入序淘汰）
```

- **Http** — 结点入口，`get/post/request` 三个 API 最终都汇聚到 `request`；`abort/abortAll` 按请求键定位进行中请求。
- **请求键** — `${method} ${完整地址} ${body ?? ''}`，同时是复用去重键与缓存键：同键并发调用共享同一 Promise，同键缓存命中先回缓存。
- **ctl（中断控制器）** — 闭包内 `{ aborted, xhr }`；`cancel` 置位并 `xhr.abort()`，重试间隙同样检查 `aborted`，保证中断指令在任意时刻生效。

### 生命周期与数据流

结点生命周期沿用 Knot 基类：`ioc.register` → `attach` → 使用 → `detach`（自动中断全部进行中请求并清空缓存）。请求级状态流转：

```mermaid
stateDiagram-v2
    [*] --> 进行中: __send（注册 __inflight）
    进行中 --> 进行中: TimeoutError → onTimeout（逐次）\nattempt < attempts 时重试
    进行中 --> 已完成: onload → resolve（含非 2xx）
    进行中 --> 已中断: abort/abortAll → onAbort → AbortError（不重试）
    已完成 --> 已缓存: cacheWanted → __cache.set\n超出 cacheLimit 淘汰最旧
    已完成 --> [*]: __inflight.delete
    已中断 --> [*]: __inflight.delete
    重试耗尽 --> [*]: 上抛最后的 TimeoutError
```

单次调用的完整数据流：

```mermaid
flowchart TD
    U["get / post / request"] --> R["__resolve 拼接完整地址\n相对地址 → http://server:port/path\n绝对地址（http(s):// 开头）直用"]
    R --> K["请求键 = method + full + body"]
    K --> C{"__cacheOn 且命中?"}
    C -- 是 --> D1["__done 同步先行触发 onDone\n（缓存内容）"]
    D1 --> I
    C -- 否 --> I{"__inflight 存在同键?"}
    I -- 是 --> J["并入进行中请求\ncacheWanted 合并\n__notify 挂载 onDone/onFail\n共享同一 Promise"]
    I -- 否 --> S["创建 InflightItem\n触发 onStart（仅发起方、仅一次）\n__send 循环 attempts = retry + 1"]
    S --> O["__once 单次 XHR\nsetTimeout(timeout) → xhr.abort"]
    O --> OK{"onload?"}
    OK -- 是 --> P["解析响应\n自定义 parser(text, headers)\n或缺省 JSON 回退原始文本\nresolve HttpResponse（含非 2xx）"]
    OK -- 超时 --> T["TimeoutError\nonTimeout({ url, attempt, attempts })\n记录日志"]
    OK -- 主动中断 --> A["onAbort({ url, attempt, attempts })\nAbortError（不重试）"]
    OK -- 网络错误 --> E["Error（不重试）"]
    T --> R2{"attempt < attempts?"}
    R2 -- 是 --> O
    R2 -- 否 --> X["上抛最后的 TimeoutError"]
    P --> W["__store 写缓存（cacheWanted）\n超出上限淘汰插入序最旧"]
    W --> N["__notify：onDone / onFail"]
    X --> NF["onFail（经 RunSync 隔离）"]
    A --> NF
    E --> NF
```

### 关键决策

- **XHR 而非 fetch** — 小游戏真机兼容性是硬约束；XHR 同时天然支持 `onabort`，超时与中断共用一条通路。
- **超时不用 `xhr.timeout`** — 统一由 `setTimeout → xhr.abort()` 驱动，超时与主动中断都走 abort 分支，再以 `timedOut` 标志区分；`xhr.ontimeout` 仅兜底防止原生实现自行触发时双重报错。
- **错误契约靠 `err.name`** — `TimeoutError` 唯一触发重试；`AbortError`（主动中断）不重试且与 `onTimeout` 互斥；网络错误不重试。业务侧 `catch` 后按 `err.name` 区分处理。
- **回调与主流程隔离** — 所有回调经 `RunSync`（`skill/might`）受控执行，回调自身异常只打日志，绝不影响请求结果；`onDone` 对非 2xx 也触发（拿到响应即算完成，业务自行判 `ok`）。
- **Promise 只 settle 一次，缓存双响** — 缓存命中时 `onDone` 同步先行触发（零延迟拿到旧值），真实响应回来后更新缓存并再次触发 `onDone`；但 Promise 始终只 resolve 真实响应，避免调用方拿到过期数据后误以为请求已结束。
- **缓存意图合并** — 复用请求时，任一方要求缓存（`cache: true`）即写入，避免「发起方 `cache:false` + 复用方 `cache:true`」时复用方的意图被吞掉。仅 reject（网络错误、超时耗尽、中断）不入缓存。
- **options 冻结 + 单次覆盖** — 结点级配置经 `link` 注入、`attach` 后定型；`HttpRequestOptions` 提供字段级覆盖（未提供回退结点级），回调同理。

### 依赖关系

- **上游**：仅依赖 `core/knot`（`Knot` 基类）与 `skill/might`（`RunSync` 回调隔离）；`logger` 由基类经 `journal` 提供。`deps: []`，不依赖任何其他结点。
- **下游**：由 `kernel/index.ts` 导出（`http.ts` + `http.typings.ts`），在 `bootloader.ts` 注册后被业务层直接使用。

## 使用手册

### 注册

```ts
// bootloader.ts
import { Http } from '@hujo/index';

ioc.register(Http, {
  server: '10.0.0.8',        // 相对地址拼接基准，缺省 '127.0.0.1'
  port: 7001,                // 缺省 80
  headers: { authorization: 'Bearer xxx' },
  timeout: 5000,             // 毫秒，缺省 8000
  retry: 1,                  // 超时重试次数，缺省 0（不重试）
  cache: false,              // 响应缓存开关，缺省 false
  cacheLimit: 100            // 缓存上限，缺省 100；<= 0 等效关闭缓存
});

await ioc.attach(app);
// 此后 app.http 可用
```

### 核心 API

| API | 说明 |
| --- | --- |
| `get<T>(url, options?)` | GET 请求，返回 `Promise<HttpResponse<T>>` |
| `post<T>(url, body?, options?)` | POST 请求，`body` 为文本 |
| `request<T>(method, url, body?, options?)` | 通用入口（复用入口：同键并发共享同一请求） |
| `abort(method, url, body?)` | 按请求键中断进行中请求，返回是否命中 |
| `abortAll()` | 中断全部进行中请求 |
| `server` / `port` | 当前拼接基准（只读 getter，含缺省值） |
| `trait = 'http'` / `logger` | 结点标识 / 专属日志（基类） |
| `link / attach / detach` | 基类生命周期；`detach` 自动 `abortAll` 并清空缓存 |

**HttpOptions（结点级，均可被单次覆盖）**

| 字段 | 说明 |
| --- | --- |
| `server` / `port` | 相对地址拼接基准，缺省 `127.0.0.1:80` |
| `headers` | 全局请求头（单次覆盖时与全局浅合并，单次优先） |
| `parser` | 响应解析器 `(text, headers) => T`，缺省 JSON 回退原始文本 |
| `timeout` | 超时毫秒，缺省 8000 |
| `retry` | 超时重试次数，缺省 0（总尝试次数 = retry + 1） |
| `cache` / `cacheLimit` | 缓存开关（缺省 false）/ 上限（缺省 100） |
| `onStart` / `onDone` / `onFail` / `onTimeout` / `onAbort` | 全局回调，见下表 |

**回调语义**

| 回调 | 触发时机 | 备注 |
| --- | --- | --- |
| `onStart({ method, url, body })` | 请求真正发起时 | 仅发起方触发；重试与复用方不触发 |
| `onDone(res)` | 获得响应（含非 2xx）；缓存命中时同步先行触发，真实响应后再触发一次 | `res.ok` 判别 2xx |
| `onFail(err)` | 网络错误、解析异常、超时重试耗尽、主动中断 | `err.name` 区分类型 || `onTimeout({ url, attempt, attempts })` | 每次尝试超时（逐次触发） | 复用请求时仅发起方生效 |
| `onAbort({ url, attempt, attempts })` | `abort/abortAll` 触发 | 与 `onTimeout` 互斥 |

**HttpResponse**

| 字段 | 说明 |
| --- | --- |
| `ok` | 是否 2xx |
| `status` | 状态码 |
| `headers` | 响应头映射（键小写） |
| `data` | 解析结果（`parser` 产出，或缺省 JSON 回退原始文本） |
| `text` | 原始响应文本 |

### 典型场景

```ts
import { Http, HttpParser } from '@hujo/index';

const http = app.http;

// 1. 基础 GET（缺省解析：JSON 成功得对象，失败得原始文本）
const res = await http.get<{ id: number }>('/player/info');
if (res.ok) {
  console.log(res.data.id);
}

// 2. POST + 单次覆盖请求头
const saved = await http.post('/player/save', JSON.stringify({ gold: 100 }), {
  headers: { 'content-type': 'application/json' }
});

// 3. 超时逐次提示 + 重试耗尽兜底（仅超时重试）
try {
  await http.get('/heavy', {
    timeout: 2000,
    retry: 2,
    onTimeout: ({ attempt, attempts }) => ui.toast(`网络缓慢，重试中（${attempt}/${attempts}）`),
    onFail: (err) => ui.toast('请求失败，请稍后再试')
  });
} catch (err) {
  if (err.name === 'TimeoutError') { /* 重试耗尽 */ }
}

// 4. 缓存：命中先同步回旧值，真实响应回来再更新一次
const cfg = await http.get('/config', {
  cache: true,
  onDone: (res) => applyConfig(res.data)   // 可能触发两次（旧值 + 新值），applyConfig 需幂等
});

// 5. 并发复用：三处同时请求同一接口，底层只发一次
const [a, b, c] = await Promise.all([
  http.get('/bag'),
  http.get('/bag'),
  http.get('/bag')
]);

// 6. 中断：页面关闭时撤销未完成请求
const p = http.get('/big-report', {
  onAbort: () => console.log('已撤销'),
  onFail: (err) => { if (err.name === 'AbortError') return; /* 其余照常处理 */ }
});
http.abortAll();

// 7. 自定义解析器（如文本协议）
const parser: HttpParser<string[]> = (text) => text.split('\n').filter(Boolean);
const lines = await http.get('/ranking', { parser });
```

## 注意事项

- **仅超时重试** — 网络错误（`onerror`）、主动中断一律不重试；总尝试次数 = `retry + 1`。非 2xx 是「成功拿到响应」，同样不重试。
- **错误按 `err.name` 区分** — `TimeoutError`（超时，可重试）与 `AbortError`（主动中断，不重试、触发 `onAbort`）互斥；两者最终都会触发 `onFail`。`abort` 返回 `false` 表示没有匹配的进行中请求。
- **复用请求的回调归属** — 并入已存在请求时，只有发起方的 `onStart` / `onTimeout` / `onAbort` 生效；复用方的 `onDone` / `onFail` 独立挂载、互不影响，且各自持有自己的单次覆盖项。
- **复用请求的传输选项以发起方为准** — 并入已存在请求时，复用方的 `headers` / `parser` / `timeout` / `retry` 不生效（底层共享同一请求）；若复用方传了不同的 `parser`，会在回调里拿到发起方形状的 `data`。仅 `cache`（并入写入意图）与 `onDone` / `onFail` 生效。
- **缓存双响是特性不是 bug** — 开启缓存后 `onDone` 可能对同一次调用触发两次（旧值 + 新值），消费方逻辑需幂等；Promise 始终只 resolve 真实响应。
- **缓存命中返回共享引用** — 命中的 `res` 是缓存对象本体，请勿修改 `res.data`（会污染后续命中）。
- **GET 无请求体** — `request('GET', url, body)` 传入的 `body` 会被统一丢弃（各平台 XHR 实现对 GET body 处理不一）；请求体仅 POST 有意义。
- **缓存只存 2xx** — 仅 `ok === true` 的响应写入缓存；非 2xx、网络错误、超时耗尽、中断均不入缓存。若服务端用 200 包裹业务错误码，请注意响应体仍是「成功态」，需业务自行判别。
- **相对地址只拼 `http://`** — `__resolve` 将相对地址拼为 `http://server:port/path`；HTTPS 接口请直接传完整的 `https://` 绝对地址（绝对地址不经拼接直接使用）。
- **自定义 parser 抛错即请求失败** — `parser` 抛出的异常会被捕获并 reject（触发 `onFail`，错误名保持原样），不重试、不入缓存；缺省解析器已内置 JSON 失败回退原始文本，永不抛错。
- **回调异常静默** — 所有回调经 `RunSync` 隔离，异常只产生 `回调 xx 执行失败` 日志，不影响请求主流程；调试期留意日志。
- **缓存上限与淘汰** — 超出 `cacheLimit` 按插入序淘汰最旧条目（命中不刷新顺序，非访问序 LRU）；`cacheLimit <= 0` 等效关闭缓存。`detach` 会清空全部缓存与进行中请求。
- **传输层依赖引擎适配** — 浏览器用原生 XHR，小游戏真机由适配层（`wx.request`）支撑；`status = 0`、响应头折叠等边缘行为取决于具体适配层实现。
