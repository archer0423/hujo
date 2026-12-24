# Pool — 对象池结点

## 设计思路

### 定位

Pool 是 hujo 的对象复用层，负责按 `trait` 管理多个命名对象池，为高频创建/销毁的对象（子弹、特效、节点、缓冲区等）提供统一的借出（`get`）与回收（`recycle`）通道。它不关心对象的业务含义，只提供容量控制、水位回收、生命周期钩子和同帧延迟回收，目标是把 `new`/销毁的 GC 压力摊平到稳定内存。

### 核心抽象

```
Pool (Knot, trait='pool')
  └── PoolItem<T> × N            按 trait 命名的独立池
        ├── __idle: T[] + __head  空闲数组（头部压缩的槽位队列）
        ├── __borrowed: WeakSet   借出对象追踪（弱引用）
        ├── __borrowFrame: WeakMap 借出时帧号（同帧判定）
        ├── __deferred: T[]       同帧延迟回收暂存
        └── stats                 created / recycled / destroyed 计数
```

- **Pool** — 结点入口，唯一创建入口 `acquire(trait, options)`，幂等：重复 trait 返回已有池并忽略新 options。附带全池 `relieve`（内存紧张时安全回收）、`remove`/`clear`。
- **PoolItem\<T\>** — 单个池，承载全部借还逻辑；仅能由 `Pool.acquire` 创建（构造函数做轻量校验防内部误用）。

### 生命周期与数据流

```mermaid
flowchart TD
    subgraph 借出 get
        G["get()"] --> I{"空闲队列有对象?"}
        I -- 有 --> P["取队尾（LIFO）\n复用最近回收对象"]
        I -- 无 --> N["factory() 新建\nonCreate 钩子"]
        P --> A
        N --> A["加入 borrowed WeakSet\n记录借出帧号"]
        A --> H["onGet 钩子（重置/激活）"]
        H --> O["返回对象"]
    end

    subgraph 回收 recycle
        R["recycle(obj)"] --> B{"在 borrowed 中?"}
        B -- 否 --> W["告警忽略\n双重回收/外来对象"]
        B -- 是 --> C["移出 borrowed\nonRecycle 钩子（清理/停用）"]
        C --> D{"启用 sameFrameDefer\n且借出帧 == 回收帧?"}
        D -- 是 --> DEF["入 deferred 暂存\n帧末 flush() 转移"]
        D -- 否 --> Q{"空闲数 < capacity?"}
        Q -- 是 --> E["push 入空闲队列队尾"]
        Q -- 否 --> X["onDestroy 钩子后丢弃\n（海汰）"]
    end
```

### 关键决策

- **空闲队列 LIFO**：回收入队尾、借出取队尾，优先复用最近回收的对象——CPU 缓存亲和更好，且这些对象最可能仍"新鲜"。
- **头部指针 + 压缩**：`trim`/`relieve` 从队头（最久未回收端）销毁时只推进 `__head` 指针而非 `splice`；头指针超过 `COMPACT_THRESHOLD`(64) 且空洞过半时才压缩底层数组，防止槽位随海汰循环滞留。
- **WeakSet 追踪借出**：`__borrowed` 为弱引用，对象若遗失（忘记 recycle）可被 GC 自愈，不造成池内泄漏；代价是 `active` 计数在遗失场景会偏高，仅供调优参考。双重回收/外来对象靠 WeakSet 查询告警忽略，不抛错。
- **同帧延迟回收**：`sameFrameDefer` 开启时，同帧借还的对象延迟到帧末 `flush()` 再入队，规避引擎（如 Cocos 节点树）同帧 addChild/removeChild 冲突；延迟中的对象既不计 active 也不计 idle。
- **幂等 acquire**：首个调用方决定池的类型与 options；后续同 trait 调用忽略新配置，保证全局共享同一池。

### 依赖关系

- 继承 `Knot`（core/knot.ts）：获得 `link`/`attach`/`detach` 生命周期与 `options` 定型（attach 后 `Object.freeze`）。
- `journal`：专属日志（`logger`）。
- `RunSync`（skill/might）：钩子（onGet/onRecycle 等）同步受控执行。
- `PoolItem` 无引擎依赖，可在任意运行时使用；`getFrameId` 由游戏层注入（如导演帧计数），未注入则同帧延迟不生效。

## 使用手册

### 注册方式

Pool 是一个 Knot（trait: `'pool'`），经 IoC 容器注册，由 `ioc.attach(app)` 统一连接（`register` 时即完成 `link`，`attach` 时 options 定型冻结）：

```typescript
import { Pool, ioc } from '@hujo/index';

ioc.register(Pool, {
  defaultCapacity: 10,  // 全局默认空闲容量上限
  defaultSafeIdle: 2,   // 全局默认安全水位
});

await ioc.attach(app);  // 所有结点统一连接，app.pool 即 Pool 实例
```

消费方结点通过 `Deps` 注入：

```typescript
class Battle extends Knot {
  public static readonly Deps = ['pool'];  // attach 后挂载为 this.pool
  private pool!: Pool;
}
```

### 获取命名池

```typescript
// 幂等：首次创建，后续返回同一实例（忽略新 options）
const bulletPool = pool.acquire('bullet', {
  factory: () => new Bullet(),
  onCreate: (b) => b.init(),          // 新建时
  onGet: (b) => b.setActive(true),    // 借出前激活
  onRecycle: (b) => b.setActive(false), // 回收前停用
  onDestroy: (b) => b.destroy(),      // 海汰/销毁时
  capacity: 50,                       // 缺省取 defaultCapacity
  preload: 20,                        // 开局预热
  safeIdle: 5,                        // 缺省取 defaultSafeIdle
});

const bullet = bulletPool.get();   // 借出
bullet.fire();
bulletPool.recycle(bullet);        // 归还
```

### 核心 API

| API | 所属 | 说明 |
|---|---|---|
| `acquire(trait, options)` | Pool | 幂等创建/获取命名池，唯一创建入口 |
| `has(trait)` / `remove(trait)` | Pool | 查询 / 移除池（只销毁空闲对象，借出对象随用随弃） |
| `clear()` | Pool | 移除所有池 |
| `relieve()` | Pool | 全池回收空闲至各自 safeIdle 水位，返回总销毁数（内存紧张时调用） |
| `size` / `stats` | Pool | 池数量 / 各池统计快照 |
| `get()` | PoolItem | 借出：优先取空闲队尾，否则 factory 新建 |
| `recycle(obj)` | PoolItem | 回收：非借出对象告警忽略；空闲满则海汰 |
| `preload(total)` | PoolItem | 补足预热至 min(total, capacity) |
| `setCapacity(n)` | PoolItem | 调整容量并立即海汰超限空闲；非法值告警忽略 |
| `trim(total)` | PoolItem | 一次性裁剪空闲至 min(total, 当前空闲)，不改 capacity 策略 |
| `relieve()` | PoolItem | 空闲降至 safeIdle 水位，从最久未回收端销毁 |
| `clear()` | PoolItem | 销毁全部空闲对象（借出对象不受影响） |
| `flush(frameId?)` | PoolItem | 仅启用 sameFrameDefer 时存在；将延迟项转入空闲队列 |
| `stats` | PoolItem | `{ trait, capacity, idle, active, created, recycled, destroyed }` |

### 同帧延迟回收

需要规避引擎同帧节点树冲突时开启，游戏层每帧在帧首调用 flush：

```typescript
const nodePool = pool.acquire('node', {
  factory: () => new Node(),
  sameFrameDefer: true,               // 同帧借还延迟入队
  getFrameId: () => director.getTotalFrames(), // 注入帧号
});

// 游戏层每帧（推荐 EVENT_BEFORE_UPDATE 中先递增帧号再 flush）
nodePool.flush();
```

### 典型场景

- **战斗弹幕**：子弹对象高频借还，`capacity` 上限 + `preload` 预热，避免战斗中卡顿。
- **UI/节点复用**：开启 `sameFrameDefer`，避免同帧 removeChild 后又 addChild 的节点树异常。
- **内存告警响应**：收到内存压力通知时调用 `pool.relieve()`，所有池的空闲对象收缩到 safeIdle 水位。
- **玩法热切换**：切关卡时 `pool.remove('level3-monster')` 清理不再使用的池，保留通用池。

## 注意事项

- **factory 必须返回对象**：返回原始值会直接抛错（原始值无法被 WeakSet 追踪）；factory 抛出的异常会向上传播给调用方。四个生命周期钩子（onCreate/onGet/onRecycle/onDestroy）的异常则被捕获记入日志，不中断池操作。
- **acquire 幂等但首个调用方定版**：同 trait 重复 acquire 的新 options 被静默忽略，想改配置需先 `remove` 再重新 acquire（remove 只销毁空闲对象）。
- **忘记 recycle 的对象无法强制追回**：借出追踪是 WeakSet，遗失对象靠 GC 自愈；`active` 计数此时偏高，仅供调优参考，不要当作精确存活数。
- **双重回收与外来对象不抛错**：`recycle` 告警后忽略，静默吞掉编码错误——开发期应关注日志告警。
- **capacity 满时回收即海汰**：空闲队列满时 recycle 的对象直接走 onDestroy 丢弃，不会阻塞或等待；capacity 设小了会静默失去复用效果。
- **同帧延迟仅靠帧号判定**：需同时开启 `sameFrameDefer` 并注入 `getFrameId`（函数）才生效；帧号非有限数时回收走即时路径。启用后必须每帧调用 `flush()`，否则延迟对象永远不入队（且既不计 active 也不计 idle）；flush 会保守保留仍是当前帧的延迟项到下一帧，可安全重复调用。
- **remove/clear 只销毁空闲与延迟对象**：借出中的对象随用随弃，不做额外清理（仅告警计数）；clear 会连延迟回收暂存一起销毁。由调用方保证借出对象自身的清理。
- **setCapacity/trim 的非法值告警忽略**：传非负整数之外的值不会抛错，配置错误要靠日志发现。
- **options 在 attach 后冻结**：`ioc.register` 时 `link` 写入配置，`ioc.attach` 后 `Object.freeze`；运行期不可再改 Pool 级配置（defaultCapacity/defaultSafeIdle），只能逐池 `setCapacity`。
