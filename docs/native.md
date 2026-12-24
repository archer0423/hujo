# Native — 原生信道结点

## 设计思路

### 定位

Native 是 hujo 的 JS ↔ 原生层（Android/iOS）双向通信信道，对 Cocos Creator 的 `native.jsbBridgeWrapper` 做了一层结点化封装。它解决两个问题：一是原生桥的裸 API 只接受字符串，需要在 JS 侧统一完成「数据类型标注 → JSON 编码 / 解码」；二是裸 API 允许同一事件挂多个监听，容易造成重复回调，Native 将其收紧为**单信道单监听**。业务侧不需要关心桥接协议与平台差异，只面对 `on / dispatch` 两个方向。

### 核心抽象

```
Native (Knot, trait = 'native', 无依赖)
  ├── __channel: Map<string, wrapper>   信道表：事件名 → 包装监听器
  └── wrapper(data?: string)            实际注册进 jsbBridgeWrapper 的闭包
      ├── once 时先自移除
      ├── 解析原生回调的 [type, payload] 元组
      └── 调用业务 listener(payload)
```

- **信道（channel）** — 一个事件名对应一条信道，`__channel` 是唯一事实源；`off / clear / size` 都围绕它运作
- **载荷元组** — 两个方向的报文统一为 `"[type, payload]"` 的 JSON 字符串，`type ∈ boolean | int | float | string | object`，原生层回调必须遵守同一约定
- **平台守卫** — `sys.isNative` 为 false 时所有公开方法直接返回，Web/预览环境下 Native 形同虚设但不报错

### 生命周期

`_attach` 是空操作（返回 `true`），信道表在构造时创建，连接阶段无需任何资源；`_detach` 调用 `clear()` 清空全部信道后返回 `true`。`attach / detach` 由基类 `Knot` 用 `Action` 保证幂等：重复调用返回同一个 Promise；`attach` 成功后 `options` 被冻结定型。

```mermaid
flowchart TD
    A["new Native()"] --> B["__channel = new Map()"]
    B --> C["ioc.register + link(options)"]
    C --> D["attach() → _attach()\n空操作，直接成功"]
    D --> E["options 冻结定型"]
    E --> F{运行期}
    F -->|"on / once"| G["注册 wrapper 进 jsbBridgeWrapper\n+ __channel.set"]
    F -->|"dispatch"| H["类型标注 + JSON 编码\n→ dispatchEventToNative"]
    F -->|"off / clear"| I["removeNativeEventListener\n+ __channel.delete"]
    F -->|"detach()"| J["_detach() → clear()\n清空全部信道"]
    J --> K["detached = true"]
```

### 数据流

```mermaid
flowchart LR
    subgraph JS → 原生
        A["dispatch(event, arg)"] --> B{"typeof arg"}
        B -->|string| C["['string', arg]"]
        B -->|"number (整数)"| D["['int', arg]"]
        B -->|"number (小数)"| E["['float', arg]"]
        B -->|boolean| F["['boolean', arg]"]
        B -->|"object / 数组"| G["['object', arg]"]
        B -->|undefined| H["无载荷直发"]
        C & D & E & F & G --> I["JSON.stringify"]
        I --> J["dispatchEventToNative(event, data)"]
        H --> J
    end

    subgraph 原生 → JS
        K["原生层 dispatchEventToJs\n(JSON 字符串)"] --> L["wrapper(data)"]
        L --> M{"data 存在?"}
        M -->|否| N["listener()"]
        M -->|是| O["JSON.parse → [type, payload]"]
        O -->|"type 合法"| P["listener(payload)"]
        O -->|"解析失败 / type 非法"| Q["logger.error"]
    end

    J -.->|原生侧处理| K
```

### 关键决策

| 决策 | 理由 |
| --- | --- |
| 单信道单监听，`on` 重复注册时静默顶替旧监听 | 避免多个模块在同一事件上重复回调引发混乱；开发者必须明确每条信道的唯一职责 |
| 全方法 `sys.isNative` 守卫 | Web / 预览环境无桥，静默降级而非抛错，业务代码无需平台分支 |
| `int / float` 细分标注 | 原生层（尤其 Java/OC）需要区分整型与浮点参数，JS 侧统一推断免除手工标注 |
| 载荷统一 `[type, payload]` 元组而非裸值 | 原生侧不依赖 JS 类型系统，靠显式 type 标签反序列化 |
| `dispatch(undefined)` 直发不编码 | 无参事件省一次 stringify 与解析 |
| `once` 先自移除再回调 | 保证回调执行时监听已注销，回调内再次触发不会重入 |

### 依赖关系

Native 不声明 `Deps`，不依赖任何其他结点，可以最先注册；其他需要与原生交互的能力（如 Sentry 的原生错误上报走自己的 `__errorHandler` 通道，不经 Native）按需 `resolve('native')` 使用。

## 使用手册

### 注册方式

```ts
import { ioc, Native } from '@hujo/index';

// 启动阶段注册（无配置项，传空对象即可）
ioc.register(Native, {});

// 任意业务处解析使用
const native = ioc.resolve('native');
// 或按构造解析：ioc.resolve(Native)
```

结点生命周期与全局一致：由启动流程统一 `attach()` / `detach()`，业务方不必手动调用。

### 核心 API

#### on / once — 监听原生层事件

```ts
import { ioc } from '@hujo/index';

const native = ioc.resolve('native');

// 原生层推送数据时，data 需为 ["string", "..."] 形式的 JSON 字符串
native.on('onNativeBattery', (data?: NativeRawData) => {
    console.log('电量变化', data);   // 原生发 ["int", 80] 时 data === 80
});

// 只关心下一次回调（如原生侧的授权结果）
native.once('onPermissionResult', (data) => {
    console.log('授权结果', data);
});
```

#### dispatch — 向原生层发送事件

```ts
// 无参事件
native.dispatch('requestVibrate');

// 各类型载荷：int / float / string / boolean / object 由 dispatch 自动推断
native.dispatch('setKeepScreenOn', true);
native.dispatch('logToNative', 'hello native');
native.dispatch('setVolume', 0.5);
native.dispatch('buy', { sku: 'coin_100', count: 2 });
```

#### off / clear / size — 信道管理

```ts
native.off('onNativeBattery');  // 移除单条信道
native.size;                    // 当前信道数
native.clear();                 // 清空全部信道（detach 时也会自动执行）
```

### API 一览

| 成员 | 签名 | 说明 |
| --- | --- | --- |
| `on` | `on(event: string, listener: NativeEventListener, once?: boolean)` | 注册监听；非 Native 平台为空操作；事件名长度必须 ≥ 3；重复注册会顶替旧监听 |
| `once` | `once(event: string, listener: NativeEventListener)` | 一次性监听，触发前先自移除 |
| `off` | `off(event: string)` | 移除指定信道 |
| `clear` | `clear()` | 清空全部信道 |
| `size` | `readonly size: number` | 当前信道数量 |
| `dispatch` | `dispatch(event: string, arg?: NativeRawData)` | 向原生层发送事件与数据，类型自动标注 |
| `trait` | `readonly trait: 'native'` | 结点标识 |
| `attached` / `detached` | `readonly` | 继承自 `Knot` 的连接状态 |

### 配置项

Native 继承基类空 `KnotOptions`，**没有任何自有配置项**；`ioc.register(Native, {})` 传空对象即可。

### 典型场景

#### 原生能力调用（振动、剪贴板、系统分享）

```ts
const native = ioc.resolve('native');

native.dispatch('copyToClipboard', '邀请码 XXXX');
native.dispatch('share', { title: '来玩吧', url: 'https://example.com' });
```

#### 原生事件上报（电量、网络切换、推送到达）

```ts
const native = ioc.resolve('native');

native.on('onNetChanged', (data) => {
    // 原生层发 ["string", "wifi"]，data === 'wifi'
    model.commit('net', data);
});
```

#### 一次性请求-响应

```ts
const native = ioc.resolve('native');

native.once('onIapPurchaseResult', (data) => {
    // 原生发 ["object", { order, success }]
    const { order, success } = data as { order: string; success: boolean };
});
native.dispatch('purchase', { sku: 'coin_100' });
```

## 注意事项

- **Web / 预览环境全部静默降级**：`sys.isNative` 为 false 时 `on / off / clear / dispatch` 直接返回，不会报错但也不会有回调；真机联调前不要用控制台有输出来判断功能生效。
- **单信道单监听**：同一事件再次 `on` 会**静默顶替**旧监听（旧 wrapper 从桥上移除），多模块争抢同一事件名时后注册者胜出，前者的回调从此失效。
- **事件名长度必须 ≥ 3**：空串或长度 ≤ 2 的事件名只产生一条 `logger.warn` 后被丢弃。
- **dispatch 不支持的值会整条丢弃**：`null`、`NaN`、`Infinity`、`function`、`symbol`、`bigint` 均无法标注（`null` 会落入 object 分支报错），只记录 `logger.error`，事件不会发出；无载荷场景请省略参数而非传 `null`。
- **对象载荷受 JSON 限制**：`dispatch` 会对 object 做 `JSON.stringify`，循环引用会编码失败报错不发；字段中的 `undefined` / 函数 / `Symbol` 会被静默丢弃；数组按 `object` 类型标注发送。
- **原生层回调必须遵守 `[type, payload]` 约定**：原生侧 `dispatchEventToJs` 的参数应为 `"['int', 80]"` 这类元组 JSON 字符串；直接发裸值会导致解析失败，只记录错误不回调。
- **type 校验以标注为准**：`dispatch('x', 1)` 与 `dispatch('x', '1')` 到原生层分别是 int 与 string；原生侧若按错误类型解析会得到异常值，两端需约定一致。
- **once 先自移除再回调**：回调执行时监听已注销，回调内部再次派发同名事件不会触发自己，但也意味着回调内 `off(event)` 是多余的。
- **`detach` 会清空全部信道**：任何时刻结点被 `detach()`（如引擎重启流程）后所有监听失效，需重新 `attach` 并重新注册。
- **`options` 在 `attach` 后冻结**：Native 无配置项，但若误传配置对象，`attach` 后不可再修改（基类统一 `Object.freeze`）。
- **错误仅记录不抛出**：桥接层抛出的异常（注册 / 移除 / 发送失败）都会被 try-catch 捕获并写入 `native` 专属日志，排查问题用 `journal` 查看 `native` 通道。
