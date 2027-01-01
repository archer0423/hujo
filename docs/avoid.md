# Avoid — 自动避障模块

`kernel/cord/avoid/` 提供一层与网格寻路解耦的避障能力：支持“动态障碍 + 重新寻路”“动态代价地图 + 惩罚权重寻路”，以及三种局部避障策略（VO / RVO2 / ORCA）。所有策略通过 `AVManager` 注册和切换，彼此只维护各自的状态，互不共享可变数据。

## 设计思路

### 定位

- 复用 `path-finding/` 的 `PFMap`、`PFGrid` 做全局网格寻路，不重复实现 A* / 双向 A*。
- 把“全局重规划”和“局部速度避让”拆成两类策略：`AVGridStrategy` 与 `AVLocalStrategy`。
- 策略由调用方自行实例化并注册到 `AVManager`，`AVManager` 只负责注册表、当前策略切换和按 `kind` 分发调用，不替用户选择默认策略。
- 不依赖外部库，所有数值计算都使用原生 `number`（`Float64` 语义）。

### 核心抽象

```text
AVManager                           统筹类：注册 / 选择 / 分发
├── AVStrategy (abstract)           策略基类：name / kind / reset()
│   ├── AVGridStrategy              网格策略基类，持有 PFMap
│   │   ├── AVDynamicStrategy       方案一：动态障碍 + 重新寻路
│   │   └── AVCostStrategy          方案二：动态代价地图 + 惩罚权重
│   └── AVLocalStrategy             局部策略基类，持有 step() 协调推进
│       ├── AVVOStrategy            VO（全责避让）
│       ├── AVRVO2Strategy          RVO2（双方分摊责任）
│       └── AVORCAStrategy          ORCA（线性规划半平面求解）
├── typings.ts                      AVVec2 / AVLocalAgent / AVLocalOptions 等公开类型
└── math.ts                         内部几何与速度采样工具（不从 kernel/index 导出）
```

### 两类策略的执行流程

#### 网格策略（方案一 / 二）

`AVGridStrategy.find()` 的约定是：只在当前调用期间临时修改 `PFMap` 的网格数据，调用结束后（即使抛错）恢复原状。

- **方案一 `AVDynamicStrategy`**
  - 内部用 `Set<number>` 保存被阻挡格的 `row * cols + col` 键。
  - `find()` 先把所有被阻挡格的 `pass`（`grid[2]`）临时置为 `0`，调用 `this._map.find(start, end)`，最后在 `finally` 中逆序恢复。
  - `canArrive()` 继承自基类，等价于 `find() !== null`。
- **方案二 `AVCostStrategy`**
  - 内部用 `Map<number, number>` 保存每格的非负惩罚值。
  - `find()` 临时把 `grid[4]` 设为 `base + penalty`，其中 `base` 是原权重（非有限或非正数时按 `1` 处理），再调用 `this._map.find(start, end)`，结束时恢复原始权重。
  - 只增加代价、不降低权重，因此 `PFAgent` 构造时缓存的 `__minWeight` 仍是合法下界。

```mermaid
flowchart TD
    A["manager.findPath(start, end)"] --> B{"当前策略 kind 是否为 grid"}
    B -- 否 --> E["抛出当前策略不是网格策略"]
    B -- 是 --> C["策略.find(start, end)"]
    C --> D["临时覆盖网格 pass 或 weight"]
    D --> E2["PFMap.find(start, end)"]
    E2 --> F["finally 恢复网格原值"]
    F --> G["返回路径或 null"]
```

#### 局部策略（方案三）

`AVLocalStrategy` 提供统一的 `step(agents, dt, options)`：先为所有角色计算下一步速度（`computeVelocity`），全部计算完成后再统一更新所有角色的 `velocity` 与 `position`，避免同一帧内顺序更新导致前后角色看到不同的位置。

- **VO / RVO2** 共用 `math.ts` 中的速度采样：
  - 候选速度集合：期望速度 `prefVelocity`、零速度、夹紧到 `maxSpeed` 的当前速度，以及 `sampleCount` 个方向 × 两个半径（`maxSpeed`、`maxSpeed * 0.5`）的均匀采样。
  - 对每个候选速度计算与所有邻居的最早碰撞时间 `avCollisionTime`；优先选 `minTtc === Infinity`（视野内无碰撞）且最接近期望速度的候选；若全部不安全，则选 `minTtc` 最大的候选。
  - VO 使用 `candidate - neighbor.velocity` 作为相对速度；RVO2 使用 `2 * candidate - agent.velocity - neighbor.velocity`，即把避让责任按双方均摊。
- **ORCA**：
  - 根据每个邻居的相对位置与速度构造半平面（ORCA line）：距离大于合并半径时使用时间视野分支，已进入重叠范围时使用时间步长分支。
  - 用 `linearProgram2` 在速度圆内求解最接近期望速度的可行解；若不可行，回退到 `linearProgram3` 放宽目标后求解。
  - 无邻居时直接返回夹紧后的期望速度；结果不是有限数时也回退到期望速度。
- 公共预处理：
  - 自身通过对象引用或相同 `id` 排除；
  - 非法 `maxSpeed` 按 `0` 处理，非法分量为 `0`；
  - 非法半径按 `0` 处理，合并半径为 `0` 的邻居不参与碰撞判断。

```mermaid
flowchart TD
    S["AVLocalStrategy.step(agents, dt, options)"] --> V{"dt 有限且 > 0"}
    V -- 否 --> ERR["抛出 RangeError: 时间步长必须为正数"]
    V -- 是 --> C["对每个 agent 调用 computeVelocity(agent, agents, merged)"]
    C --> U["统一写回 velocity，并按 dt 推进 position"]
    U --> O["完成本轮推进"]
    C --> T{"策略类型"}
    T -- VO / RVO2 --> SAMP["速度采样 + 碰撞时间筛选"]
    T -- ORCA --> LP["构造 ORCA 半平面 + 线性规划求解"]
```

### 数据流

- **网格策略**：`AVDynamicStrategy` 的 `Set` 或 `AVCostStrategy` 的 `Map` 是策略自身的状态；`PFMap` 的 `grids` 只是调用期间的临时投影，调用结束后恢复。多个网格策略可以共享同一个 `PFMap`，它们不会把自己的状态持久写入 `PFMap`。
- **局部策略**：调用方维护 `AVLocalAgent[]`，包括 `position`、`velocity`、`prefVelocity`、`radius`、`maxSpeed`（以及可选 `id`）。`computeVelocity()` 是纯查询，不修改入参；`step()` 负责推进位置和速度。
- **选项**：`AVLocalOptions` 的默认值为 `dt = 0.25`、`timeHorizon = 2`、`sampleCount = 32`；`step()` 的显式 `dt` 参数优先于 `options.dt`。

### 关键决策

1. **策略之间零共享**：每个策略的阻塞集合、惩罚表、重置逻辑都是实例字段；`AVManager.reset()` 遍历所有已注册策略并调用它们的 `reset()`，不会让策略互相读写状态。
2. **网格修改必须成对恢复**：方案一、二都在 `find()` 内用 `try/finally` 恢复原网格值，避免寻路异常把地图永久改坏；恢复后调用方拿到的路径仍指向同一批网格对象，但地图本身保持调用前状态。
3. **`AVManager` 只做显式选择**：注册第一个策略时自动设为当前策略；`use(name)` 只接受已注册名称；`unregister()` 移除当前策略后当前策略变为 `null`，不会自动切到下一个策略；`findPath` / `computeVelocity` / `step` 在未选策略或策略类别不匹配时直接抛错。
4. **网格策略只增强代价或阻挡**：方案二只叠加非负惩罚；方案一临时增加阻挡。这样不会把地图权重改小，不会破坏 `PFAgent` 基于构造时最小权重计算的启发式下界。
5. **局部推进采用双阶段更新**：`step()` 先计算所有角色速度再统一移动，避免顺序更新造成的偏置；`computeVelocity()` 保持无副作用，方便外部只查询下一步速度。
6. **局部采样是近似而非最优求解**：VO/RVO2 在速度圆上均匀采样，结果质量与 `sampleCount` 相关；ORCA 用半平面线性规划求解析解，但仍以局部视野和邻居集合为输入。

### 依赖关系

- 网格策略依赖 `../path-finding/map` 的 `PFMap` 与 `../path-finding/typings` 的 `PFGrid`。
- `math.ts` 只依赖 `./typings`，属于内部辅助模块，不由 `kernel/index.ts` 导出；对外类型（`AVVec2`、`AVLocalAgent`、`AVLocalOptions`、`AVStrategyKind`）由 `typings.ts` 导出。
- `kernel/index.ts` 导出 `avoid/` 下的 `cost`、`dynamic`、`manager`、`orca`、`rvo2`、`strategy`、`typings`、`vo`。

## 使用手册

### 导入

```ts
import {
    AVManager,
    AVDynamicStrategy,
    AVCostStrategy,
    AVVOStrategy,
    AVRVO2Strategy,
    AVORCAStrategy,
} from '@hujo/index';
import type { AVLocalAgent, AVLocalOptions, PFGrid } from '@hujo/index';
```

### 配置与选项

`AVLocalOptions` 用于局部策略；`dt` 是 `step()` 的推进步长，也用于 ORCA 的碰撞时间分支：

```ts
const options: AVLocalOptions = {
    dt: 0.1,           // 默认 0.25
    timeHorizon: 2,    // 碰撞预测时间视野，默认 2
    sampleCount: 64,   // VO / RVO2 每圈采样方向数，默认 32
};
```

局部角色结构：

```ts
const agent: AVLocalAgent = {
    id: 'enemy-1',              // 可选；省略时按对象引用排除自身
    position: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    prefVelocity: { x: 1, y: 0 }, // 通常指向目标
    radius: 0.5,
    maxSpeed: 1,
};
```

### 核心 API

#### AVManager

| 方法 / 属性 | 说明 |
| --- | --- |
| `register(strategy)` | 注册一个 `AVStrategy` 实例；参数不是 `AVStrategy` 时抛 `TypeError`，策略名重复时抛 `Error`；若当前没有策略，自动将其设为当前策略 |
| `use(name)` | 选择已注册策略；名称不存在时抛 `Error` |
| `unregister(name)` | 移除策略并返回是否移除成功；移除的是当前策略时 `activeName` 变为 `null` |
| `has(name)` | 是否已注册该名称 |
| `get<T>(name)` | 按名称取策略实例，可指定具体策略类型 |
| `names()` | 按注册顺序返回策略名称 |
| `list()` | 按注册顺序返回策略实例 |
| `clear()` | 清空全部策略并清空当前策略 |
| `reset()` | 依次调用所有已注册策略的 `reset()` |
| `activeName` | 当前策略名称，未选择时为 `null` |
| `active` | 当前策略实例，未选择时为 `null` |
| `findPath(start, end)` | 使用当前网格策略寻路；当前策略不是网格策略时抛错 |
| `computeVelocity(agent, neighbors, options?)` | 使用当前局部策略计算单个角色下一步速度；当前策略不是局部策略时抛错 |
| `step(agents, dt, options?)` | 使用当前局部策略推进全部角色；当前策略不是局部策略时抛错 |

#### 网格策略

| 类 / 方法 | 说明 |
| --- | --- |
| `AVDynamicStrategy(map)` | 方案一，`name = 'dynamic'`，构造时传入 `PFMap` |
| `block(row, col)` | 将该格加入临时阻塞集合；坐标非整数或越界时抛 `Error('超出边界啦~')` |
| `unblock(row, col)` | 解除该格阻塞 |
| `isBlocked(row, col)` | 查询该格是否在策略阻塞集合中 |
| `clearObstacles()` | 清空全部临时障碍 |
| `find(start, end)` | 临时把阻塞格 `pass` 置 `0` 后调用 `PFMap.find()`，返回路径或 `null`，最后恢复地图 |
| `AVCostStrategy(map)` | 方案二，`name = 'cost'`，构造时传入 `PFMap` |
| `setPenalty(row, col, penalty)` | 设置该格惩罚值；`penalty` 必须是非负有限数，否则抛 `RangeError` |
| `addPenalty(row, col, delta)` | 累加惩罚值；`delta` 必须是非负有限数，溢出时抛 `RangeError('避障代价溢出')` |
| `clearPenalty(row, col)` | 清除指定格的惩罚 |
| `clearPenalties()` | 清除所有惩罚 |
| `penaltyAt(row, col)` | 查询指定格当前惩罚，未设置时为 `0` |
| `find(start, end)` | 临时按 `base + penalty` 覆盖权重后调用 `PFMap.find()`，返回路径或 `null`，最后恢复地图 |
| `canArrive(start, end)` | 基类方法，等价于 `find(start, end) !== null` |

#### 局部策略

| 类 / 方法 | 说明 |
| --- | --- |
| `AVVOStrategy` | `name = 'vo'`，速度采样 VO，邻居承担全部避让计算（相对速度 `candidate - neighbor.velocity`） |
| `AVRVO2Strategy` | `name = 'rvo2'`，速度采样 RVO2，双方均摊责任（相对速度 `2 * candidate - agent.velocity - neighbor.velocity`） |
| `AVORCAStrategy` | `name = 'orca'`，构造 ORCA 半平面并用线性规划求解 |
| `computeVelocity(agent, neighbors, options?)` | 返回下一步速度；不修改 `agent` |
| `step(agents, dt, options?)` | 计算所有角色速度后统一推进位置与速度；`dt` 非有限或 `<= 0` 时抛 `RangeError('时间步长必须为正数')` |
| `AVGridStrategy.map` | 只读访问构造时传入的 `PFMap` |

### 典型场景

#### 动态障碍绕路（方案一）

```ts
const map = /* 已构造的 PFMap */;
const dynamic = new AVDynamicStrategy(map);
const manager = new AVManager().register(dynamic);

dynamic.block(2, 3);
const path = manager.findPath([0, 0, 1, 0, 1], [4, 4, 1, 0, 1]);
// 调用结束后 map 中 (2, 3) 的 pass 已恢复
dynamic.unblock(2, 3);
```

#### 代价惩罚绕路（方案二）

```ts
const cost = new AVCostStrategy(map);
const manager = new AVManager().register(cost);

cost.setPenalty(2, 3, 5);
const path = manager.findPath(start, end);
// 调用结束后 map 中该格 weight 已恢复；惩罚仍保留在 cost 内部
cost.addPenalty(2, 3, 1); // 惩罚变为 6
cost.clearPenalty(2, 3);
```

#### 在多种策略之间切换

```ts
const manager = new AVManager()
    .register(new AVDynamicStrategy(map))
    .register(new AVCostStrategy(map))
    .register(new AVVOStrategy())
    .register(new AVRVO2Strategy())
    .register(new AVORCAStrategy());

manager.use('orca'); // 注册了 5 个策略，当前使用 orca
manager.step(agents, 0.1, { timeHorizon: 2, sampleCount: 64 });

manager.use('rvo2');
manager.reset(); // 依次重置所有策略的内部状态
```

#### 只查询单个角色的下一步速度

```ts
const orca = new AVORCAStrategy();
const nextVelocity = orca.computeVelocity(agent, agents, { dt: 0.25, timeHorizon: 2 });
```

#### 扩展自定义策略

- 自定义网格策略：继承 `AVGridStrategy`，实现 `find(start, end)`，需要时覆盖 `reset()`。在 `find()` 里修改地图数据时必须用 `try/finally` 恢复原值。
- 自定义局部策略：继承 `AVLocalStrategy`，实现 `computeVelocity(agent, neighbors, options?)`，`step()` 会统一完成双阶段推进。若策略无内部状态，`reset()` 可沿用基类空实现。

```ts
class MyGridStrategy extends AVGridStrategy {
    public readonly name = 'my-grid';

    public find(start: PFGrid, end: PFGrid): PFGrid[] | null {
        return this._map.find(start, end);
    }
}
```

## 注意事项

- **网格策略的临时修改只在同步调用期间生效**：不要在 `find()` 尚未返回时并发或异步地读取同一张 `PFMap` 的网格数据；调用返回后地图的 `pass` 与 `weight` 会恢复。
- **`AVManager.unregister()` 不自动补位**：移除当前策略后必须先 `use()` 其他策略；否则调用 `findPath` / `computeVelocity` / `step` 会抛 `未选择避障策略`。
- **类别不匹配会抛错**：当前策略为局部策略时调用 `findPath` 会抛 `当前避障策略不是网格策略: ...`；当前策略为网格策略时调用 `computeVelocity` / `step` 会抛 `当前避障策略不是局部策略: ...`。
- **方案二只增加代价**：`setPenalty` / `addPenalty` 拒绝负数、`NaN`、`Infinity` 和整数坐标之外的输入；`clearPenalty` / `penaltyAt` 也要求坐标合法。惩罚叠加到权重上时若发生浮点溢出，会临时按 `Number.MAX_VALUE` 处理并在 `finally` 中恢复原始权重。
- **网格坐标必须是整数且不越界**：动态阻塞、代价设置和查询都会校验 `row`、`col` 为整数并通过 `PFMap.isOutOfBounds` 检查，非法时抛 `Error('超出边界啦~')`。
- **局部角色入参约束**：`computeVelocity()` 不修改入参，`step()` 才会更新 `velocity` 与 `position`；`maxSpeed` 非法或非正数时速度会被夹到 `0`，非法分量按 `0` 处理。`radius` 非正或非法按 `0` 处理。
- **时间视野与性能**：VO/RVO2 的采样代价约为 `O(角色数 × 候选速度数 × 邻居数)`，候选数为 `3 + 2 * sampleCount`（默认 67）；ORCA 每个角色需要构造与邻居数相同的半平面并求线性规划。在邻居较多时可适当降低 `sampleCount`，或先做距离筛选后再传入 `neighbors`。
- **结果不是持续保证**：局部策略只根据当前帧的邻居与给定时间视野做避让；高速、极小 `dt`、极端拥挤或障碍物进入盲区时仍可能发生重叠，实际使用时应配合全局重规划和必要的安全距离余量。
