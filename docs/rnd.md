# RNG — 随机数生产车间

## 设计思路

### 定位

`RNG` 是 hujo `kernel/cord/` 下的随机数与随机几何工具集合，把游戏开发中常用的随机需求（布尔、整数区间、UUID、颜色、圆/矩形/圆环采样、加权抽取、洗牌、数组抽样）集中封装。它不依赖 `Knot`、IoC 或引擎 API，随机源默认为 `Math.random`，也允许构造时注入自定义生成器以便测试或接入确定性随机源。

### 核心抽象

```
RNG
  ├── static readonly M: RNG      默认共享实例（使用 Math.random）
  └── __generator: () => number   随机数生成器，返回 [0,1)

实例方法
  ├── 基础随机：random / randomBool / random01 / randomFromTo / randomInteger
  ├── 标识与颜色：randomUuid / randomChannel / randomColor
  ├── 几何采样：randomInCircle / randomOnCircle / randomInRad / randomOnRad
  │             randomInRect / randomOnRect / randomInRing
  └── 数组操作：randomWeight / shuffleArray / randomFromArray
```

- **RNG**：无状态封装，所有方法都通过 `this.random()` 获取随机数；随机源由构造函数注入的 `generator` 决定。
- **`RNG.M`**：默认共享实例，业务侧可直接使用 `RNG.M.randomInteger(...)` 等；如果注入的生成器带内部状态（如 PRNG），多系统共享同一实例会共享随机序列。
- **随机整数区间**：`randomInteger(min, max, range)` 支持四种开闭区间，`'10'` 为默认值（左闭右开）：
  - `'10'`：`[min, max)`
  - `'01'`：`(min, max]`
  - `'11'`：`[min, max]`
  - `'00'`：`(min, max)`，要求 `max - min >= 2`，否则抛 `RangeError`
- **几何采样**：圆/扇形/圆环内采样使用 `sqrt(random)` 变换半径，保证按面积均匀而非向圆心聚集；圆上/圆弧上采样按角度均匀分布。

### 调用流

```mermaid
flowchart TD
    A["RNG 方法"] --> B["this.random()"]
    B --> C["__generator()<br/>默认 Math.random"]
    C --> D["基础区间 / 布尔 / UUID / 颜色"]
    C --> E["几何采样<br/>角度均匀 + sqrt 半径"]
    C --> F["数组操作<br/>权重轮盘 / Fisher-Yates"]
```

### 关键决策

- **可注入生成器**：构造参数 `generator?: typeof Math.random` 默认取 `Math.random`，测试时可传入固定序列生成器，或传入 `PRNG` 的 `random` 实现可复现的随机结果。
- **区间语义显式化**：用 `range` 字符串表示四种开闭区间，避免调用方自行加减 `1` 造成边界错误；`min > max` 时先交换两端，`min === max` 直接返回该值。
- **面积均匀采样**：圆内、扇形内、圆环内都先对半径平方（或 `random()`）做开方，避免点在圆心附近过度堆积。
- **加权抽取容错**：权重数组为空返回 `undefined`；权重全为 `0`（或负数被截为 `0`）时退化为等概率抽取。
- **抽样不修改原数组**：`randomFromArray` 在索引数组上做部分 Fisher-Yates 洗牌，返回新数组；`shuffleArray` 则按约定原地洗牌并返回原数组引用。

### 依赖关系

- **内部依赖**：仅从 `../skill/dict` 引入 `Dict` 类型（`import type`，运行时无依赖）。
- **外部依赖**：无；默认使用 `Math.random`。
- **对外导出**：由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `RNG`。

## 使用手册

### 导入

```ts
import { RNG } from '@hujo/index';
```

### 基础随机

```ts
const rng = RNG.M;

rng.random();                 // [0, 1)
rng.randomBool();             // true / false
rng.random01();               // 0 / 1

rng.randomFromTo(0, 100);     // [0, 100) 浮点数，自动处理 min > max
rng.randomInteger(1, 7);      // [1, 7) 的整数
rng.randomInteger(1, 7, '11'); // [1, 7] 的整数
rng.randomInteger(1, 7, '01'); // (1, 7] 的整数
rng.randomInteger(1, 7, '00'); // (1, 7) 的整数
```

### 自定义随机源

```ts
let i = 0;
const values = [0.1, 0.5, 0.9];
const rng = new RNG(() => values[i++ % values.length]);

rng.random(); // 0.1
rng.random(); // 0.5
```

### UUID 与颜色

```ts
const rng = RNG.M;

rng.randomUuid();        // 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
rng.randomChannel();     // 0~255 整数
rng.randomColor(3);      // '#RRGGBB'
rng.randomColor(4);      // '#RRGGBBAA'（按 RGB 后接 Alpha 打包）
```

### 几何采样

```ts
const rng = RNG.M;

// 圆内 / 圆上
const inCircle = rng.randomInCircle(100, 100, 50);
const onCircle = rng.randomOnCircle(100, 100, 50);

// 扇形内 / 圆弧上（弧度）
const inRad = rng.randomInRad(0, 0, 0, Math.PI / 2, 80);
const onRad = rng.randomOnRad(0, 0, 0, Math.PI / 2, 80);

// 矩形内 / 矩形边上
const inRect = rng.randomInRect(10, 20, 200, 100);
const onRect = rng.randomOnRect(10, 20, 200, 100);

// 圆环内（按面积均匀）
const inRing = rng.randomInRing(0, 0, 20, 60);
```

### 加权抽取与数组操作

```ts
const rng = RNG.M;

// 默认按元素的 weight 字段加权
const rewards = [
  { name: 'coin', weight: 70 },
  { name: 'gem', weight: 25 },
  { name: 'sword', weight: 5 },
];
const reward = rng.randomWeight(rewards); // 空数组返回 undefined

// 自定义权重函数
const picked = rng.randomWeight(
  ['A', 'B', 'C'],
  (item) => ({ A: 1, B: 3, C: 0 }[item])
);

// 原地洗牌（返回原数组引用）
const list = [1, 2, 3, 4];
rng.shuffleArray(list);

// 不修改原数组，随机抽取 n 个
const pickedItems = rng.randomFromArray([1, 2, 3, 4, 5], 3);
```

### 核心 API

| API | 说明 |
| --- | --- |
| `static M` | 默认共享 `RNG` 实例 |
| `new RNG(generator?)` | 传入可选随机源，默认 `Math.random` |
| `random()` | 返回 `[0, 1)` 浮点数 |
| `randomBool()` | 随机布尔值（`random() >= 0.5` 为 `true`） |
| `random01()` | 随机返回 `0` 或 `1` |
| `randomFromTo(min, max)` | 返回 `[min, max)` 浮点数；`min > max` 时自动交换 |
| `randomInteger(min, max, range?)` | 按 `'10'` / `'01'` / `'11'` / `'00'` 返回随机整数；参数须为有限数，内部 `Math.trunc` |
| `randomUuid()` | 生成 v4 格式 UUID（非加密安全） |
| `randomChannel()` | 返回 `0~255` 随机整数 |
| `randomColor(channels?)` | 3 通道返回 `#RRGGBB`，4 通道返回 `#RRGGBBAA` |
| `randomInCircle(x, y, r)` | 圆内按面积均匀随机点 |
| `randomOnCircle(x, y, r)` | 圆上随机点 |
| `randomInRad(x, y, startRad, endRad, r)` | 扇形内按面积均匀随机点 |
| `randomOnRad(x, y, startRad, endRad, r)` | 圆弧上随机点 |
| `randomInRect(x, y, w, h)` | 矩形内随机点 |
| `randomOnRect(x, y, w, h)` | 矩形边上随机点（四边等概率） |
| `randomInRing(x, y, r1, r2)` | 圆环内按面积均匀随机点 |
| `randomWeight(arr, weighted?, key?)` | 按权重抽取元素；空数组返回 `undefined` |
| `shuffleArray(arr)` | 原地 Fisher-Yates 洗牌，返回原数组 |
| `randomFromArray(arr, n?)` | 不修改原数组，随机抽取 `n` 个元素返回新数组 |

## 注意事项

- **`randomInteger` 的边界**：
  - 非有限数（`NaN`、`±Infinity`）会抛 `RangeError`；小数按 `Math.trunc` 截断；超出安全整数范围可能丢精度。
  - `min === max` 时直接返回该值（即使 `range = '00'` 也会返回该值，不会抛错）。
  - `min > max` 时会先交换两端，区间开闭相对于交换后的顺序计算。
  - `'00'` 且 `max - min < 2` 会抛 `RangeError('左右全开区间要求 max - min >= 2')`。
- **`randomFromTo` 不做参数校验**：传入 `NaN` 或无穷数会得到 `NaN`/异常结果；`min > max` 时会交换。
- **`randomColor(4)` 的通道顺序**：实现把 `r` 放在最高字节、`a` 放在最低字节，输出格式实际为 `#RRGGBBAA`（虽然旧注释写的是 `#AARRGGBB`）；按 CSS/引擎需要 Alpha 在前时请自行重排。
- **UUID 非加密安全**：`randomUuid()` 的随机性来自内部 `random()`（默认 `Math.random`），仅适合非安全的唯一标识场景，不要用于令牌、密钥或安全标识。
- **几何采样的参数**：`randomInRect` / `randomOnRect` 未校验负宽高；`randomOnRect` 是在四条边中等概率选一条，不是按边长加权，因此长短边上的点密度不同。`randomInRing` 使用半径平方采样，支持 `r1 > r2`（内部会交换），但不校验负半径。
- **`randomWeight` 的权重处理**：
  - 未传 `weighted` 时只读取非 `null` 对象的 `key` 字段（默认 `'weight'`），`Number(value) || 0`，非数字/缺失/`NaN`/`0` 都按 `0` 计；负数会被 `Math.max(..., 0)` 截为 `0`。
  - 自定义 `weighted` 函数应返回有限非负数；若返回 `NaN`/`Infinity`，内部没有做兜底归一化，可能产生异常分布或直接落到最后一个元素。
  - 所有权重均为 `0` 时退化为等概率抽取；空数组返回 `undefined`。
- **`shuffleArray` 的类型与原地语义**：参数与返回值类型都是 `unknown[]`（非泛型），传入 `number[]` 后如需按原类型使用需要断言；方法会直接修改并返回传入的数组。
- **`randomFromArray` 的数量**：`n <= 0`、`NaN`、`Infinity` 或空数组返回 `[]`；小数按 `Math.trunc` 截断；`n >= arr.length` 返回全部元素的乱序排列，且始终返回新数组、不修改原数组。
- **共享实例与确定性**：`RNG.M` 是共享实例，任何使用它的系统都会影响同一随机序列；需要独立可复现序列时请自行 `new RNG(generator)` 并注入独立的随机源（例如 `PRNG` 的 `random`）。
- **非 Knot**：RNG 是纯工具类，不参与 IoC 注册与生命周期管理。
