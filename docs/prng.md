# PRNG — 伪随机数生成器

## 设计思路

### 定位

`PRNG` 是 hujo `kernel/cord/` 下的可复现伪随机数生成器，用于需要“同一随机种子产生同一随机序列”的场景，例如战斗回放、程序化地图、测试用例与按种子同步的客户端逻辑。它不依赖 `Knot`、IoC 或引擎 API，也不适合密码学或安全用途。

### 核心抽象

```
PRNG
  ├── __seed: string          当前种子字符串
  ├── __hash: number          当前内部状态（32 位无符号整数哈希）
  ├── static HASH_CHARACTERS  随机种子字符集 A-Z + 0-9
  ├── static Hash(str)        字符串 → 32 位无符号整数
  ├── static NewSeed()        生成 6 位随机种子
  ├── seed getter/setter      读取/设置种子
  └── random()                线性同余生成 [0, 1) 浮点数
```

- **PRNG**：实例维护种子字符串与内部状态 `__hash`。构造时随机生成 6 位种子并计算哈希；调用 `random()` 推进状态并返回 `[0, 1)` 浮点数。
- **种子**：非空字符串长度至少 6 个字符；setter 设置空字符串时会重新随机生成种子，重设同一种子会重置 `__hash` 从头重放序列。
- **随机算法**：采用线性同余生成器（LCG）：`state = (state * 9301 + 49297) % 233280`，输出 `state / 233280`。周期为 233280，序列由初始哈希决定。
- **`Hash`**：对字符串每个字符做 `hash = ((hash << 5) - hash + char) >>> 0`，得到 32 位无符号整数，用作 LCG 初始状态。

### 生成流程

```mermaid
flowchart LR
    A["new PRNG()"] --> B["NewSeed() 生成 6 位种子"]
    B --> C["Hash(seed) 初始化 __hash"]
    C --> D["random()"]
    D --> E["__hash = (__hash * 9301 + 49297) % 233280"]
    E --> F["返回 __hash / 233280"]
    F --> D
    G["seed = 'ABCDEF'"] --> H{"空字符串?"}
    H -- 是 --> J["NewSeed() 重新随机生成"]
    H -- 否 --> L{"长度 >= 6?"}
    L -- 否 --> X["抛出异常"]
    J --> K["更新 __seed 与 __hash"]
    L -- 是 --> K
```

### 关键决策

- **字符串种子 + 哈希**：业务可以直接把种子展示给玩家或写入存档（如 6 位字母数字），内部再用哈希映射为数字状态，无需暴露复杂的大整数状态。
- **LCG 算法**：实现简单、速度快、无外部依赖；适合游戏逻辑同步与测试复现，不追求统计质量与安全性。
- **随机种子由 `Math.random` 生成**：`NewSeed()` 只负责生成默认的可读种子，不参与随机序列计算；显式设置种子后可完全脱离 `Math.random` 复现序列。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `PRNG`。

## 使用手册

### 导入

```ts
import { PRNG } from '@hujo/index';
```

### 基本使用

```ts
const rng = new PRNG();
rng.seed;        // 例如 'K7M2QX'
rng.random();    // [0, 1) 浮点数
rng.random();    // 继续推进序列
```

### 使用固定种子复现序列

```ts
const rng = new PRNG();
rng.seed = 'BATTLE2026';

const first = rng.random();
const second = rng.random();

// 新建实例并设置同一种子，可得到完全相同的序列
const replay = new PRNG();
replay.seed = 'BATTLE2026';
replay.random() === first;  // true
replay.random() === second; // true
```

### 字符串哈希与生成种子

```ts
PRNG.Hash('hello');          // 32 位无符号整数
PRNG.NewSeed();              // 6 位大写字母/数字种子
PRNG.HASH_CHARACTERS;        // 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
```

### 核心 API

| API | 说明 |
| --- | --- |
| `new PRNG()` | 随机生成 6 位种子并初始化内部状态 |
| `seed`（getter） | 当前种子字符串 |
| `seed = newSeed`（setter） | 设置种子并重置序列；空字符串重新随机生成；非空但长度少于 6 个字符时抛错 |
| `random()` | 推进状态并返回 `[0, 1)` 浮点数 |
| `static Hash(str)` | 字符串哈希为 32 位无符号整数 |
| `static NewSeed()` | 使用 `Math.random` 生成 6 位种子 |
| `static HASH_CHARACTERS` | 种子字符集 `ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789` |

## 注意事项

- **重设同一种子会重放序列**：setter 每次都会用 `PRNG.Hash(seed)` 重置 `__hash`；对已经推进过序列的实例再次设置相同种子，会从头开始同一序列。
- **空字符串与非法长度**：设置空字符串会调用 `NewSeed()` 重新随机生成 6 位种子；非空字符串长度少于 6 时抛出 `随机种子不能少于6个字符`。
- **随机序列由哈希决定**：不同种子字符串可能因哈希碰撞得到相同初始状态，从而产生相同序列；`Hash` 是 32 位无符号整数，碰撞概率随使用规模增加。
- **LCG 周期与质量**：状态空间为 `233280`，序列周期有限，且低位随机性较弱；不要用于加密、安全令牌、高精度统计或需要长周期的场景。需要独立随机源时请使用 `Math.random` 或引擎随机 API。
- **不是加密安全随机**：`NewSeed()` 基于 `Math.random`，`random()` 基于确定性 LCG，均不可用于安全用途。
- **状态共享**：`PRNG` 实例的 `random()` 会改变内部状态；多个系统共享同一实例时，调用次数与顺序会影响彼此结果。需要独立序列时请各自创建实例或派生不同种子。
- **非 Knot**：PRNG 是纯工具类，不参与 IoC 注册与生命周期管理。
