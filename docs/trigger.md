# Trigger — 触发器与触发器容器

## 设计思路

### 定位

`Trigger` / `Triggers` 是 hujo `kernel/cord/` 下的事件回调封装，用于保存「回调函数 + 上下文 + 是否一次性 + 预设参数」并在需要时统一触发。它不依赖 `Knot`、IoC 或引擎 API，适合对象池钩子、按钮事件、生命周期回调、临时监听器等轻量场景。

### 核心抽象

```
Trigger
  ├── __handler: Handler       回调函数
  ├── __ctx: unknown           回调上下文（this）
  ├── __once: boolean          是否一次性
  └── __args: unknown[]        预设入参（构造时快照）

Triggers
  └── __container: Trigger[]   按添加顺序保存触发器
```

- **Trigger**：单个触发器。`run()` 执行预设入参；`runWith(...args)` 把额外入参加到预设入参之前执行；`equals` / `equalsWith` 用于按「回调函数 + 上下文」判断同一订阅；`isValid` 表示回调是否存在；`once` 表示是否一次性。
- **Triggers**：触发器容器，提供 `add`、`delete`、`deleteWith`、`has`、`hasWith`、`clear`、`each`、`toArray`、`run`、`runWith`、`size`、`isEmpty`。
- **匹配规则**：`equals` / `delete` / `has` 只比较 `handler` 与 `context`（`context` 用严格相等），不比较 `once` 与预设参数；因此同一 `handle + context` 只能被视为同一订阅，删除会移除全部匹配项。
- **异常处理**：`Trigger.run` / `runWith` 通过 `RunSync` 受控执行回调，回调抛出的异常会被捕获并通过 `journal.system.error` 记录日志，不会向上抛出，也不会中断同轮其它触发器。

### 触发流程

```mermaid
flowchart TD
    A["Triggers.run() / runWith(...args)"] --> B["开始时复制 __container 快照"]
    B --> C{"trigger.isValid?"}
    C -- 否 --> B
    C -- 是 --> D["执行 trigger.run() / runWith(...args)"]
    D --> E{"trigger.once?"}
    E -- 否 --> F["保留"]
    E -- 是 --> G["记录为本轮已执行的一次性项"]
    F --> B
    G --> B
    B --> H["结束后过滤当前容器：移除无效项与本轮已执行的一次性项，保留本轮新增项"]
    H --> R["返回本轮实际执行数量"]
```

- `add(handle, context, once?, ...args)` 创建触发器并追加到末尾，返回该 `Trigger`。
- `run()` / `runWith(...args)` 对触发时刻的容器快照依次执行有效触发器，并返回本轮实际执行数量；结束后移除无效项与本轮已执行的一次性项，回调中新增的触发器保留到后续轮次。
- 回调中 `delete` / `deleteWith` / `clear` 可以移除容器中的触发器，但不会改变本轮已确定的快照：尚未执行的快照项仍会继续执行。
- `runWith` 的额外参数插入到构造时预设参数之前。
- `each` / `toArray` 使用容器快照，遍历期间增删不影响本次结果。

### 关键决策

- **上下文与参数分离**：`context` 作为回调的 `this`（为 `null`/`undefined` 时 `RunSync` 回退到空对象），`args` 作为预设入参；触发时可在前面追加实时参数，兼顾固定配置与动态事件参数。
- **构造时参数快照**：`Trigger` 构造时对 `args` 执行 `slice()`，避免外部后续修改数组影响已注册的触发器。
- **回调错误隔离**：统一走 `RunSync` 捕获异常并写日志，保证单个回调失败不影响后续回调。
- **按 handle + context 去重**：同一函数 + 同一上下文重复注册会被视为同一订阅，`delete` / `deleteWith` 会移除全部匹配项；需要同函数同上下文多次注册时，可使用不同上下文或自行包装函数。
- **快照触发**：每轮开始时复制当前容器，保证本轮执行名单固定；一次性项按对象身份在轮末移除，不会误删回调中新增的同名订阅。
- **零分配批量删除**：`__removeIf` 原地压缩数组，保持剩余元素相对顺序。

### 依赖关系

- **内部依赖**：`journal`（`kernel/core/journal.ts`）用于错误日志；`RunSync`（`kernel/skill/might.ts`）用于安全执行回调与上下文回退。
- **对外导出**：由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `Trigger`、`Triggers` 与 `Handler` 类型。

## 使用手册

### 导入

```ts
import { Trigger, Triggers } from '@hujo/index';
```

### 创建并运行单个触发器

```ts
const context = { name: 'ctx' };
const handler = (a: unknown, b: unknown) => {
  console.log(context, a, b);
};
const trigger = new Trigger(handler, context, false, '预设参数');

trigger.isValid; // true
trigger.once;    // false
trigger.run();   // 回调收到 '预设参数'
trigger.runWith('实时参数'); // 回调收到 '实时参数', '预设参数'

trigger.equalsWith(handler, context); // 按函数与上下文比较
```

### 使用触发器容器

```ts
const triggers = new Triggers();
const ctx = { count: 0 };

const handle = (step: number) => {
  ctx.count += step;
};

triggers.add(handle, ctx, true, 1); // 一次性，预设参数 1
triggers.add(handle, ctx, false, 2); // 常驻，预设参数 2

triggers.size;    // 2
triggers.isEmpty; // false

triggers.run();   // 依次执行两个回调
triggers.size;    // 1（一次性触发器已被移除）

triggers.runWith(10); // 常驻回调收到 (10, 2)
```

### 删除与查询

```ts
triggers.hasWith(handle, ctx);     // 是否包含该 handle + ctx
triggers.deleteWith(handle, ctx);  // 移除全部匹配项，返回移除数量
triggers.delete(trigger);          // 按 Trigger 匹配移除全部
triggers.clear();                  // 清空容器
```

### 遍历

```ts
triggers.each((trigger, index) => {
  // 注册顺序；遍历开始时取快照，遍历中增删不影响本次遍历
});

const snapshot = triggers.toArray(); // 返回浅拷贝数组
```

### 核心 API

**Trigger**

| API | 说明 |
| --- | --- |
| `new Trigger(handler, ctx, once?, ...args)` | 创建触发器，预设参数会拷贝一份 |
| `isValid` | 回调是否存在（handler 为真值） |
| `once` | 是否一次性 |
| `equals(trigger)` | 比较 handler 与 context；传入 `null` 返回 `false` |
| `equalsWith(handle, context)` | 比较指定 handler 与 context |
| `run()` | 以预设参数执行回调；异常被捕获并记录日志 |
| `runWith(...args)` | 额外参数放在预设参数之前执行 |

**Triggers**

| API | 说明 |
| --- | --- |
| `add(handle, context, once?, ...args)` | 添加并返回新建的 `Trigger` |
| `delete(trigger)` | 按 `equals` 移除全部匹配项，返回数量 |
| `deleteWith(handle, context)` | 按 `equalsWith` 移除全部匹配项，返回数量 |
| `has(trigger)` | 是否包含匹配的触发器 |
| `hasWith(handle, context)` | 是否包含指定 handler + context |
| `clear()` | 清空容器 |
| `each(visit)` | 按快照顺序遍历 `(trigger, index)` |
| `toArray()` | 返回容器当前顺序的浅拷贝数组 |
| `run()` | 按快照执行全部有效触发器，移除本轮已执行的一次性和无效项，返回实际执行数量 |
| `runWith(...args)` | 带额外参数按快照执行；额外参数位于预设参数之前；返回实际执行数量 |
| `size` / `isEmpty` | 容器数量 / 是否为空 |

## 注意事项

- **匹配只看 handler + context**：`equals` / `delete` / `has` 不区分 `once` 与预设参数。用同一函数和同一上下文注册多次，它们会被视为同一订阅；`delete` / `deleteWith` 会一次性移除全部匹配项。
- **`once` 的移除时机**：一次性触发器在本轮遍历全部结束后统一移除；本轮内仍按顺序执行。回调中新增的一次性触发器不参与本轮，也不会被本轮误删，会留到后续轮次执行。
- **预设参数构造时快照**：外部修改传给构造函数的参数数组不会影响触发器；但参数对象本身仍是引用，修改对象字段会被回调看到。
- **`this` 上下文**：`context` 作为回调的 `this`；若传入 `null` / `undefined`，`RunSync` 会回退到空对象，而不是严格模式的 `undefined`。
- **回调异常不会中断**：`run` / `runWith` 捕获回调异常并记录到 `journal.system.error`，不会抛出；如果业务需要调用方感知失败，请在回调内部自行处理或上报。
- **触发期间修改容器的语义**：`run` / `runWith` 使用本轮开始时的快照。回调中 `add` 的新触发器不会在本轮执行，保留到下一轮；回调中 `delete` / `clear` 移除的触发器若已在快照中且尚未执行，本轮仍会执行（执行后按当前容器状态清理）。如果业务要求“删除立即阻止本轮后续执行”，应在回调中自行检查状态或不要依赖快照语义。
- **`run` / `runWith` 返回值**：两者均返回本轮实际执行的触发器数量（跳过的无效项不计入）；需要统计时可接收返回值。
- **一次性逻辑依赖有效 handler**：`isValid` 仅判断 `handler` 是否为真值；通过非类型安全方式传入 `null` / `undefined` 等假值时，该触发器会被视为无效并在触发结束时清理。
- **非 Knot**：Trigger / Triggers 是纯工具类，不参与 IoC 注册与生命周期管理。
