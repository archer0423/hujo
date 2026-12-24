# Access — 可访问环境结点

## 设计思路

### 定位

Access 是 hujo 的**运行时环境访问层**：它把一组"命名环境"（workspace）以 `Map` 的形式统一管理，每个环境经过代理包装后暴露出受控的 `has / get / set / delete / clear / each` 接口。它既是对 `globalThis` 等宿主全局对象的安全封装（屏蔽直接触碰全局变量带来的原型链污染与属性写入抛错），也是给其他结点注入自定义命名空间的通用容器。

Access 本身无依赖、无配置，是框架中最轻量的结点之一，常被作为其他结点（如 `sentry`）的底层依赖。

### 核心抽象

```
Access (Knot)
  └── __workspaces: Map<trait, AccessDelegate>
        ├── 'global' → globalThis 的代理
        ├── 'user'   → 空环境（业务自定义）
        ├── 'dev'    → 空环境（开发调试用）
        └── <自定义> → put() 注入的环境
```

- **AccessEntry** — 环境本体，`Record<string | symbol, unknown>` 的普通字典
- **AccessDelegate** — 环境代理，对字典操作的一层封装；所有读写都经过它，业务代码永远不直接持有原始字典
- **AccessKey** — `string | symbol`，与 JS 属性模型对齐，symbol 键同样支持

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\nput('global', globalThis)\nput('user')\nput('dev')
    Attached --> Attached: put(trait, env)\n注入自定义环境
    Attached --> Detached: detach()\n清空全部环境
    Detached --> [*]
```

- `_attach()` 时自动注入三个默认环境：`global` 指向 `globalThis`（兜底 `window / self / frames / {}`），`user` 与 `dev` 为空环境。
- `_detach()` 时 `__workspaces.clear()`，所有代理随之失效——代理内部捕获的字典仍被引用，但结点已不再管理它。
- 继承自 `Knot`：`attach()/detach()` 幂等（`Action` 去重），挂载成功后 `options` 被冻结。

### 数据流

```mermaid
flowchart LR
    subgraph 注入
        P["put(trait, env)"] --> D["__delegate(env)\n包装为 AccessDelegate"]
        D --> M["__workspaces.set"]
    end

    subgraph 读写
        B["业务代码"] --> DG["AccessDelegate"]
        DG -->|"has / get\nObject.hasOwn"| E["原始字典"]
        DG -->|"set / delete\nclear / each"| E
        E -->|"set 失败\n捕获并 warn"| L["logger"]
    end
```

### 关键决策

- **代理而非直接暴露字典**：`__delegate` 返回的对象持有闭包内的 `env`，`set` 失败（如对冻结对象、不可写属性写入）会被捕获并降级为 `logger.warn` + 返回 `false`，调用方无需 try/catch。
- **`Object.hasOwn` 判存**：`has` / `get` / `delete` 只认自有属性，原型链上的键（如 `'toString'`）不会被误判为存在。
- **`Object.create(null)` 作空环境**：`put('user')` 未传环境时创建无原型字典，彻底隔绝原型链污染。
- **each 遍历做存在性复核**：`EachProperties` 先快照全部自有键再回调，回调中删除的键会被跳过，保证 `visit` 收到的键值在回调时刻仍然存在。
- **重复 `put` 只警告不覆盖**：同名环境已存在时输出警告并直接返回，避免无意中替换掉已被其他结点引用的环境。

### 依赖关系

- `EachProperties`（`kernel/skill/dict.ts`）— 遍历自有属性（含 symbol 键）
- `Knot`（`kernel/core/knot.ts`）— 基类，提供 `attach / detach / logger`
- 无其他结点依赖；`sentry` 结点依赖 `access`（通过 `deps: ['access']` 注入）

---

## 使用手册

### 注册

```ts
import { Access, ioc } from '@hujo/index';

ioc.register(Access, {});
```

Access 无配置项，`link` 后 `options` 为空对象。挂载由 `ioc.attach(app)` 统一完成：

```ts
class App {
  declare access: Access;
}

await ioc.attach(new App() as any);
```

注册顺序：Access 无依赖，建议放在最前（与其他无依赖结点一起）。

### 访问默认环境

```ts
// global：宿主全局对象
app.access.global.set('__errorHandler', fn);   // 在 globalThis 上注册
app.access.global.has('__errorHandler');       // true
app.access.global.get('__errorHandler');       // fn
app.access.global.delete('__errorHandler');    // true

// user / dev：业务自定义命名空间
app.access.user.set('sessionId', 'abc-123');
app.access.dev.set('debugFlags', { skipLogin: true });
```

### 注入自定义环境

```ts
// attach 之后、任意时刻可注入
app.access.put('sandbox', { quota: 100 });
const env = app.access.get('sandbox')!;
env.set('quota', 80);
env.each((v, k) => console.log(k, v));

// 支持环境变量对象预填
app.access.put('feature', { newBattle: true, newShop: false });
```

重复注入同名环境会被拒绝并输出警告：

```ts
app.access.put('sandbox', {}); // warn: 环境已存在，请勿重复添加 >>> sandbox
```

### 代理 API（AccessDelegate）

| 方法 | 签名 | 说明 |
|------|------|------|
| `has` | `(k: AccessKey) => boolean` | 是否存在自有键值对 |
| `get` | `(k: AccessKey) => unknown` | 取值，不存在返回 `undefined` |
| `set` | `(k: AccessKey, v: unknown) => boolean` | 写入；失败（不可写/冻结）返回 `false` 并警告 |
| `delete` | `(k: AccessKey) => boolean` | 删除自有键值对；不存在返回 `false` |
| `clear` | `() => void` | 清空全部自有键值对 |
| `each` | `(visit: (v, k) => void) => void` | 遍历全部自有键值对（含 symbol 键） |

### 结点级 API（AccessApi）

| 成员 | 类型 | 说明 |
|------|------|------|
| `trait` | `string` | 固定为 `'access'` |
| `global` | `AccessDelegate` | 全局环境（`globalThis`） |
| `user` | `AccessDelegate` | 用户环境 |
| `dev` | `AccessDelegate` | 开发环境 |
| `has(trait)` | `(trait: string) => boolean` | 是否存在指定环境 |
| `get(trait)` | `(trait: string) => AccessDelegate \| undefined` | 获取指定环境 |
| `put(trait, env?)` | `(trait: string, env?: AccessEntry) => void` | 注入环境，`env` 缺省为无原型空字典 |

### 典型场景：隔离第三方脚本的全局写入

```ts
// 原生/广告 SDK 常往 window 上挂变量，集中收口到独立环境便于审计与清理
app.access.put('sdk', {});
const sdk = app.access.get('sdk')!;
sdk.set('bridge', window.SomeAdBridge);

// 退出时统一清理，不污染 globalThis
sdk.clear();
```

### 典型场景：哨兵结点接管全局错误处理

`Sentry` 依赖 `access`，通过 `global` 环境在 `globalThis` 上替换/恢复 `__errorHandler`，是"环境代理 + 受控写回"的标准用法。

---

## 注意事项

- `global` / `user` / `dev` getter 使用非空断言（`!`）：**必须在 `attach()` 成功之后访问**，在挂载前访问会得到 `undefined` 并在后续调用上抛错。
- `set` 对不可写属性（如 `globalThis` 上的 `undefined`、冻结对象）静默失败并返回 `false`——**务必检查返回值**，不要假设写入成功。
- `has` / `get` 只看自有属性：原型链上的键（如 `'toString'`、`'constructor'`）查不到；反过来对 `global` 环境用 `'__proto__'` 等 unsafe 键 `set` 也可能触碰原型链，避免使用。
- 重复 `put` 同名环境不会覆盖，只会警告；需要替换时应先 `detach` 重新挂载或换用其他 trait。
- `detach()` 后 `__workspaces` 被清空，`global/user/dev` 全部失效；但若业务代码已持有某个 `AccessDelegate` 的引用，闭包内的原始字典仍然可写，结点不再保证其生命周期。
- `each` 的 `visit` 中**不要对当前环境做结构性修改以外的依赖**：遍历前已对键做快照，回调中新增的键不会出现在本次遍历，被删除的键会被跳过。
- Access 不做任何持久化——环境数据全部在内存中，进程/页面销毁即丢失；需要持久化请配合 `archive` 结点。
- `global` 环境直接读写宿主全局对象，写入前确认目标属性可写且不会与宿主/第三方脚本冲突；优先使用 `user` / `dev` / 自定义环境隔离业务数据。
