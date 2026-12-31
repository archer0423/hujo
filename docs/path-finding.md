# PathFinding — 网格寻路模块

## 设计思路

### 定位

PathFinding 是 hujo `kernel/cord/` 下的网格寻路工具，面向 2D 游戏中的格子地图（战棋、RPG、塔防等）。它把「地图数据」「通行/可见性/权重查询」「A* 搜索」拆成独立的纯 TypeScript 类型与类，不依赖 IoC 容器、不参与 `Knot` 生命周期，也没有任何运行时单例或全局状态。

模块提供两种算法实现：

- **A***：默认实现，适用于绝大多数地图。
- **双向 A***：从起点和终点同时搜索，适合需要从两侧夹逼的较大地图，可通过配置或显式传入代理类选择。

### 核心抽象

```
PFMap                         地图门面，持有 cfg 与 agent
  ├── cfg: PFMapConfig        地图配置（行列、网格数据、方向、默认算法等）
  └── agent: PFAgent          实际执行寻路的代理
        ├── PFAStarAgent        普通 A*（默认）
        └── PFBidirectionalAgent 双向 A*
              └── PFHeap      索引二叉小顶堆（内部实现，不对外导出）

PFAgent（抽象基类）
  ├── 地图访问：isOutOfBounds / gridAt / passable / hidden / transparent / visible / weight / neighbours
  ├── 查询入口：find / canArrive
  └── 扩展点：_heuristic / _search / _normalizeWeight / _nextStamp
```

- **PFMap**：地图门面。构造时接收完整 `PFMapConfig`，根据显式传入的代理类或 `cfg.algorithm` 创建 `PFAStarAgent` / `PFBidirectionalAgent`；同时把常用查询与寻路方法委托给 `agent`，业务侧通常只需要持有 `PFMap`。
- **PFAgent**：抽象基类，统一实现地图查询、起终点校验、同格短路、启发函数与查询编号管理，把具体搜索留给子类的 `protected abstract _search(start, end, startKey, endKey)`。
- **PFAStarAgent**：普通 A*。使用类型化数组保存 `g`、父节点、访问标记与堆内位置，用查询编号（stamp）代替每次查询清空数组；通过索引堆支持 decrease-key。
- **PFBidirectionalAgent**：双向 A*。正向、反向各维护一套类型化数组与一个 `PFHeap`，每次优先扩展 `f` 较小的一侧，并用已找到的最优上界 `mu` 剪枝。
- **PFHeap**：内部使用的索引二叉小顶堆，按 `(f, h)` 排序（`f` 相同优先 `h` 更小），支持 decrease-key；不包含在 `kernel/index.ts` 的公开导出中。
- **类型定义**（`typings.ts`）：`PFPoint`、`PFPass`、`PFVisibility`、`PFGrid`、`PFDirectional`、`PFAlgorithm`、`PFMapConfig`、`PFAgentConfig`。

### 搜索流程

```mermaid
flowchart TD
    A["PFMap.find(start, end)"] --> B["PFAgent.find"]
    B --> C{"起点与终点都可通行?"}
    C -- 否 --> N["返回 null"]
    C -- 是 --> D{"startKey === endKey?"}
    D -- 是 --> S["返回 [start]"]
    D -- 否 --> E["子类 _search(start, end, startKey, endKey)"]
    E --> F["PFHeap 取 f 最小节点"]
    F --> G{"A*: 到达终点?<br/>双向 A*: 达到终止条件?"}
    G -- 否 --> H["扩展邻居<br/>边界检查 / 可通行 / 禁止切角 / 乘格子权重"]
    H --> I["更新 g / parent / 堆<br/>双向 A* 同步更新 mu 与交汇点"]
    I --> F
    G -- 是 --> J["按 parent 回溯<br/>双向 A* 拼接两侧路径"]
    J --> O["返回 PFGrid[]（含起点与终点）"]
```

**普通 A*（`PFAStarAgent`）**

1. 用 `startKey = start[0] * cols + start[1]`、`endKey` 作为格子的一维索引。
2. 起点入堆，`g = 0`，`f = _heuristic(start, end)`。
3. 每次弹出 `f` 最小的节点；若为终点则结束，否则遍历四方向或八方向邻居。
4. 邻居必须在地图内、可通行；八方向时禁止切角：要求两个正交相邻格都可通行。
5. 边代价 = 方向基础代价（直走 `1`，斜走 `√2`）× **目标格权重**；若新路径更优则更新 `g`、`parent`，并压堆或 decrease-key。
6. 结束后从终点沿 `parent` 回溯到起点，得到包含起点与终点的路径；不可达返回 `null`。

**双向 A*（`PFBidirectionalAgent`）**

1. 正向从起点向终点搜索，反向从终点向起点搜索；两侧各自维护 `g`、`parent`、访问标记、堆内位置和堆。
2. 正向扩展使用**目标格权重**；反向扩展对应正向边的逆边，使用**当前格权重**，保证两侧边代价定义一致。
3. 每次选择堆顶 `f` 更小的一侧扩展；当某个节点在另一侧已被访问时，用两侧 `g` 之和更新最优上界 `mu` 与交汇点。
4. 终止条件为 `mu < Infinity && (topF >= mu || topB >= mu)`：任一侧最小 `f` 已达到上界即可停止。这里比较单侧 `f` 而不是 `topF + topB`，因为两侧启发值分别估计到终点的距离，相加会重复计算并导致过早终止、路径次优。
5. 找到交汇点后，把正向 `start → meet` 的链与反向 `end → meet` 的链拼接，去掉重复的交汇点。

### 数据流

- **输入**：`PFMapConfig` 提供 `rows`、`cols`、`grids`、`directional`（`4` 或 `8`）以及可选的 `algorithm`。`grids` 是按行优先（row-major）排列的 `PFGrid` 元组数组，每个元组为 `[row, col, pass, visibility, weight]`，一维索引为 `row * cols + col`。
- **查询**：`find(start, end)` 接收两个 `PFGrid` 引用；先检查起终点是否可通行，再判断是否同一格，最后交给具体算法搜索。返回值为按起点到终点顺序排列的 `PFGrid[]`，不可达或起终点不可通行时返回 `null`。
- **权重归一化**：非有限数（`NaN`、`Infinity`）或 `<= 0` 的权重按 `1` 处理；构造代理时扫描所有可通行格计算最小权重 `_minWeight`，并用它缩放启发值，保证权重变化时启发函数仍然可采纳。
- **可见性**：`visibility` 为 `0/1/2` 时分别对应 `hidden` / `transparent` / `visible`，只提供查询辅助，不参与寻路判断。
- **邻居查询**：`neighbours(row, col)` 返回地图边界内的所有相邻 `PFGrid`，不筛选是否可通行，也不执行切角检查。

### 关键决策

- **类型化数组 + 查询编号**：每个代理在构造时为 `rows * cols` 个格子分配类型化数组；每次查询只递增 `_queryId`，用 stamp 判断某格是否已访问/已有 `g` 值，避免每次寻路都清空整张表。编号达到 `0xffffffff` 时清空所有标记数组并重置为 `1`（实际几乎不会触发）。
- **最小权重缩放启发值**：权重是边代价的乘数，若直接用无权重距离做启发值，在权重小于 `1` 的地图上会高估代价而失去可采纳性。因此以全图最小权重缩放曼哈顿/八度距离，既支持任意正权重，又保持 A* 的最优性。
- **禁止切角**：八方向移动要求两个正交邻格都可通行，避免角色从两个阻挡格的缝隙中斜穿。这与部分寻路库允许切角的默认行为不同，属于有意的地图规则。
- **分离算法子类**：`PFAgent` 只保留共享的地图访问与查询框架，A* 与双向 A* 各自维护缓冲区和堆；`PFMap` 既支持 `cfg.algorithm` 配置，也支持显式传入 `Constructor<PFAgent>`，便于扩展自定义算法。
- **自定义索引堆**：`PFHeap` 同时保存节点键、`f`、`h` 和堆内索引，支持 O(log n) 的 decrease-key，且不引入任何第三方依赖。
- **双向 A* 的终止与反向权重**：双向搜索的终止条件是单侧堆顶 `f >= mu`；反向边必须使用当前格权重，否则两侧代价不对称，会导致 `mu` 错误和路径次优。

### 依赖关系

- **内部依赖**：`typings.ts` 提供纯类型；`heap.ts` 被 `astar.ts` 与 `bidirectional.ts` 使用；`agent.ts` 是两者的抽象基类；`map.ts` 依赖 `agent.ts`、`astar.ts`、`bidirectional.ts` 以及 `cc` 的 `Constructor<T>` 类型。
- **外部依赖**：除 `cc` 的类型声明外无运行时依赖；不依赖任何 `Knot`、IoC 容器或 `kernel/skill` 工具。
- **对外导出**：`kernel/index.ts` 导出 `agent`、`astar`、`bidirectional`、`map`、`typings`；`heap` 属于内部实现，不包含在汇总导出中。业务代码统一从 `@hujo/index` 导入。

## 使用手册

### 导入

```ts
import {
  PFMap,
  PFAStarAgent,
  PFBidirectionalAgent,
  type PFGrid,
  type PFMapConfig,
  type PFPoint,
  type PFDirectional,
  type PFAlgorithm,
} from '@hujo/index';
```

### 构造地图

`grids` 必须按行优先顺序铺满 `rows * cols` 个格子，每个格子是 `[row, col, pass, visibility, weight]`：

```ts
const rows = 8;
const cols = 10;
const grids: PFGrid[] = [];

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < cols; col++) {
    grids.push([
      row,
      col,
      1, // 0 阻挡 / 1 可通行
      2, // 0 隐藏 / 1 半隐 / 2 显示
      1, // 权重（正数）
    ]);
  }
}

const cfg: PFMapConfig = {
  id: 1,
  rows,
  cols,
  directional: 8,
  algorithm: 'astar',
  grids,
  cellWidth: 64,
  cellHeight: 64,
  background: {
    path: 'map/ground',
    width: cols * 64,
    height: rows * 64,
    offset: [0, 0],
  },
};

const map = new PFMap(cfg);
```

> `cellWidth`、`cellHeight`、`id`、`background` 是地图元数据，当前寻路搜索只读取 `rows`、`cols`、`grids`、`directional` 与 `algorithm`，但这些字段仍是 `PFMapConfig` 的必填项。

### 基础寻路

```ts
const start = map.gridAt(0, 0);
const end = map.gridAt(7, 9);

const path = map.find(start, end);
if (path) {
  for (const grid of path) {
    const [row, col] = grid;
    // 按路径移动或绘制
  }
} else {
  // 不可达，或起点/终点不可通行
}

const reachable = map.canArrive(start, end);
```

返回值从起点到终点按顺序排列，包含起点与终点；`start` 与 `end` 为同一格且可通行时直接返回 `[start]`。

### 合并共线点

```ts
const path = map.find(start, end);
const simplified = map.mergeCollinear(path);
// simplified 为 null（原路径为 null）或只保留起点、终点与转向点的 PFGrid[]
```

`mergeCollinear(path)` 只删除连续同向共线路径中的中间点，不修改入参、不改变起终点和转向点；反向折返的中间点会保留。它不会跨越障碍做视线拉直，也不会跳过格子，因此不改变实际经过的格子。

### 切换与指定算法

```ts
// 通过配置选择默认算法
const bidiMap = new PFMap({ ...cfg, algorithm: 'bidirectional' });

// 显式传入代理类会覆盖 cfg.algorithm
const forcedAStar = new PFMap(
  { ...cfg, algorithm: 'bidirectional' },
  PFAStarAgent
);

// 也可以直接构造代理
const agent = new PFBidirectionalAgent(cfg);
const path = agent.find(cfg.grids[0], cfg.grids[cfg.grids.length - 1]);
```

### 动态修改地图

`PFMap` 持有 `cfg.grids` 的引用，修改 `PFGrid` 元组即可影响后续查询：

```ts
// 动态封路
map.gridAt(2, 3)[2] = 0;

// 动态提高地形代价
map.gridAt(4, 4)[4] = 5;

const next = map.find(map.gridAt(0, 0), map.gridAt(7, 9));
```

如果修改后的可通行格权重可能低于构造时缓存的最小权重，应重新创建 `PFMap` 或 `PFAgent`，否则启发值可能高估实际代价（见「注意事项」）。

### 核心 API

**PFMap**

| API | 说明 |
| --- | --- |
| `cfg: PFMapConfig` | 只读地图配置 |
| `agent: PFAgent` | 只读寻路代理 |
| `find(start, end)` | 寻路，返回包含起终点的 `PFGrid[]` 或 `null` |
| `mergeCollinear(path)` | 合并路径中的共线中间点，返回新数组或 `null` |
| `canArrive(start, end)` | 是否可到达 |
| `gridAt(row, col)` | 获取指定格子；越界抛出异常 |
| `passable(row, col)` | 是否可通行（`pass === 1`） |
| `isOutOfBounds(row, col)` | 是否越界（越界返回 `true`） |
| `weight(row, col)` | 获取格子权重 |
| `neighbours(row, col)` | 返回边界内相邻格子（不筛选阻挡） |

**PFAgent 及其子类**

| API | 说明 |
| --- | --- |
| `new PFAgent(cfg: PFAgentConfig)` | 抽象基类构造器（由子类使用） |
| `isOutOfBounds(row, col)` | 越界检测，越界返回 `true` |
| `gridAt(row, col)` | 获取格子，越界抛出 `'超出边界啦~'` |
| `passable(row, col)` | 是否可通行 |
| `hidden(row, col)` | 是否隐藏（`visibility === 0`） |
| `transparent(row, col)` | 是否半隐（`visibility === 1`） |
| `visible(row, col)` | 是否显示（`visibility === 2`） |
| `weight(row, col)` | 原始权重值（未做归一化） |
| `neighbours(row, col)` | 边界内的相邻格子 |
| `find(start, end)` | 寻路入口，统一做可通行与同格检查 |
| `mergeCollinear(path)` | 合并路径中的共线中间点，返回新数组或 `null` |
| `canArrive(start, end)` | 是否可到达 |
| `protected _heuristic(row, col, end, minWeight?)` | 启发函数（4 方向曼哈顿 / 8 方向八度距离） |
| `protected _search(start, end, startKey, endKey)` | 抽象搜索实现，子类必须实现 |
| `protected _normalizeWeight(raw)` | 非法/非正权重归一化为 `1` |
| `protected _nextStamp(...stamps)` | 生成查询编号，溢出时清空标记数组 |

**类型**

| 类型 | 说明 |
| --- | --- |
| `PFPoint` | `[row: number, col: number]` 网格坐标 |
| `PFPass` | `0` 阻挡 / `1` 可通行 |
| `PFVisibility` | `0` 隐藏 / `1` 半隐 / `2` 显示 |
| `PFGrid` | `[row, col, pass, visibility, weight]` 元组 |
| `PFDirectional` | `4` 或 `8` |
| `PFAlgorithm` | `'astar'`（默认）或 `'bidirectional'` |
| `PFMapConfig` | 地图完整配置，见下方字段说明 |
| `PFAgentConfig` | `Pick<PFMapConfig, 'rows' \| 'cols' \| 'grids' \| 'directional'>`，直接构造代理时使用 |

**PFMapConfig 字段**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `rows` / `cols` | `number` | 竖向 / 横向格子数 |
| `grids` | `PFGrid[]` | 行优先排列的网格数据，长度至少为 `rows * cols` |
| `directional` | `PFDirectional` | `4` 四方向 / `8` 八方向 |
| `algorithm` | `PFAlgorithm?` | 未显式传代理类时的默认算法，缺省为 `'astar'` |
| `cellWidth` / `cellHeight` | `number` | 格子像素宽高（地图元数据） |
| `id` | `number` | 地图编号（地图元数据） |
| `background` | `{ path, width, height, offset }` | 背景图信息（地图元数据） |

### 扩展自定义代理

可以直接继承 `PFAStarAgent` 覆写启发函数等受保护成员，也可以继承 `PFAgent` 实现自己的搜索：

```ts
import { PFAgent, type PFAgentConfig, type PFGrid } from '@hujo/index';

class MyAgent extends PFAgent {
  public constructor(cfg: PFAgentConfig) {
    super(cfg);
  }

  protected _search(
    start: PFGrid,
    end: PFGrid,
    startKey: number,
    endKey: number
  ): PFGrid[] | null {
    // 自定义搜索逻辑，返回包含起终点的路径或 null
    return null;
  }
}

const map = new PFMap(cfg, MyAgent);
```

## 注意事项

- **网格布局**：`grids` 必须按行优先顺序排列，`gridAt(row, col)` 使用 `row * cols + col` 定位。长度不足或顺序错误会导致取到错误格子甚至 `undefined`。
- **越界与非法输入**：`gridAt`、`passable`、`weight` 等方法在越界时会抛出 `'超出边界啦~'`；`find` 会先检查起点和终点是否可通行，因此传入越界 `PFGrid` 同样会抛错。
- **起终点规则**：起点或终点不可通行时 `find` 返回 `null`；起点与终点为同一格且可通行时返回 `[start]`；不可达返回 `null`。
- **共线合并的边界**：`mergeCollinear` 仅做几何简化，要求输入是连续网格路径；它不检查路径是否合法，也不做跨障碍的视线拉直。若路径经过不同权重的格子，合并后仍沿原直线经过相同格子，但调用方若自行按端点跳跃移动，需要重新评估代价。
- **八方向禁止切角**：斜向移动要求两个正交邻格都可通行，即使斜向目标格本身可通行，也不会从两个阻挡格之间穿过。这会让某些地图的路径比允许切角的算法更长，属于预期行为。
- **权重语义与缓存**：权重是进入该格子的代价乘数；非法或非正权重按 `1` 处理。代理在构造时缓存全图最小权重 `_minWeight` 并用于缩放启发值，因此：
  - 只修改阻挡状态、或把权重提高到不低于原最小权重时，可直接复用原代理；
  - 若修改后出现更小的可通行格权重（包括原本阻挡的格子被打开且权重更小），应重新构造 `PFMap` / `PFAgent`，否则启发值可能高估代价，导致路径不再保证最优。
- **权重查询**：`weight(row, col)` 返回网格元组中的原始值；寻路内部使用的是经过 `_normalizeWeight` 归一化后的值。
- **可见性不参与寻路**：`hidden` / `transparent` / `visible` 只是读取 `visibility` 字段的辅助方法，搜索不会根据可见性过滤格子。`PFMap` 未镜像这三个方法，需要时通过 `map.agent.hidden(...)` 等调用。
- **`neighbours` 不筛选阻挡**：返回的是边界内的全部相邻格子，调用方若用于移动或 AI 决策，需要自行检查 `passable`，并注意八方向切角规则。
- **内存与性能**：代理构造时按 `rows * cols` 分配类型化数组，普通 A* 每格约 24 字节（`g` 8 字节 + `parent` / 两套标记 / 堆位置各 4 字节），双向 A* 为两套约 48 字节/格，另加堆的数组开销。路径查询本身通过 stamp 复用缓冲区，不会重复分配整表。双向 A* 不保证在所有地图上都更快（开放地图上普通 A* 可能更优），应按地图形态实测选择。
- **启发函数与步代价**：八方向使用精确的 `√2` 作为对角步代价，并对应八度距离启发函数；不要只修改步代价或只修改启发函数，否则会破坏可采纳性并得到次优路径。
- **公开导出范围**：`PFHeap` 不包含在 `kernel/index.ts` 的导出中；若直接继承 `PFAgent`，需要自行实现 `protected _search`。`PFAgentConfig` 只包含 `rows`、`cols`、`grids`、`directional`，直接构造代理时不必提供 `PFMapConfig` 的元数据字段。
- **引用语义**：`PFMap` 与代理持有传入 `cfg.grids` 的引用，`find` 返回的路径元素也是原始 `PFGrid` 对象；修改返回值中的格子字段会同步影响地图数据。
