# LRU — 最近最少使用缓存

## 设计思路

### 定位

`LRU` 是 hujo `kernel/cord/` 下的泛型 LRU（Least Recently Used）缓存，用于限制缓存条目数量并在超出容量时淘汰最久未使用的条目。它适合资源句柄、查询结果、图标/配置等需要固定容量与访问新鲜度管理的场景，不依赖 `Knot`、IoC 或任何引擎 API。

### 核心抽象

```
LRU<K, V>
  ├── __capacity: number              最大容量（构造时校验）
  ├── __cache: Map<K, LRUNode<K, V>>  键到节点的索引
  ├── __head: LRUNode<K, V> | null    最近使用端
  ├── __tail: LRUNode<K, V> | null    最久未使用端
  ├── onAppended?: (value: V) => void  节点被移到头部时回调
  └── onRemoved?: (value: V) => void   尾部节点被淘汰时回调

LRUNode<K, V>
  ├── key / value
  ├── prev / next
```

- **LRU**：缓存本体，提供 `get`、`peek`、`getOrSet`、`set`、`has`、`delete`、`clear`、`keys`、`values`、`each` 等方法。
- **LRUNode**：双向链表节点，同时被 `Map` 按 key 索引，因此按键查找是 O(1)，移动/删除节点也是 O(1)。
- **新鲜度语义**：
  - `get` / `getOrSet` 命中、`set` 写入已有键时，把节点移到头部（最近使用）。
  - `peek` / `has` 只读，不改变淘汰顺序。
  - `set` 写入新键时添加到头部；若超出容量，移除尾部（最久未使用）节点。
  - `delete` 精确删除指定键；`clear` 清空全部条目。

### 访问与淘汰流程

```mermaid
flowchart LR
    A["set(key, value)"] --> B{"key 已存在?"}
    B -- 是 --> C["更新 value<br/>moveToHead"]
    B -- 否 --> D["新建节点<br/>Map.set + addToHead"]
    D --> E{"cache.size > capacity?"}
    E -- 是 --> F["removeTail<br/>删除最久未使用节点"]
    E -- 否 --> G["完成"]
    C --> G
    F --> G

    G1["get(key)"] --> H{"命中?"}
    H -- 是 --> I["moveToHead<br/>返回 value"]
    H -- 否 --> J["返回 null"]
```

- 链表顺序为 `head（最近使用）→ … → tail（最久未使用）`。
- `keys()`、`values()`、`each()` 都按最近使用到最久使用的顺序输出。
- `each` 先拍快照，再逐个校验节点身份后回调，因此遍历期间增删改/清空缓存是安全的：已删除或淘汰的条目不再回调，新增条目不参与本次遍历；`set` 更新已有键不会更换节点，仍会回调，而 `delete` 后重设同键的新节点会被跳过。

### 关键决策

- **Map + 双向链表**：`Map` 提供 O(1) 按键定位，双向链表提供 O(1) 调整顺序与淘汰尾部，所有常用操作平均 O(1)。
- **容量严格校验**：构造时要求容量为正整数，拦截 `0`、负数、小数、`NaN` 与 `Infinity`，避免出现 `size > NaN` 恒为 false 导致永不淘汰。
- **`get` 与 `peek` 分离**：业务可选择是否因读取而提升新鲜度，适合需要“只检查不使用”的预加载/探测场景。
- **`getOrSet` 同步 creator**：未命中时调用 `creator(key)` 计算并写入；creator 抛出的异常直接向上传播且不会写入缓存。
- **`each` 快照遍历**：先收集节点引用再回调，配合节点身份校验，保证回调中修改缓存不会破坏遍历。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `LRU` 与 `LRUNode`。

## 使用手册

### 导入

```ts
import { LRU, type LRUNode } from '@hujo/index';
```

### 基本使用

```ts
const cache = new LRU<string, number>(3);

cache.set('a', 1);
cache.set('b', 2);
cache.set('c', 3);

cache.get('a');      // 1，并把 'a' 提升为最近使用
cache.set('d', 4);   // 容量已满，淘汰最久未使用的 'b'

cache.has('b');      // false
cache.peek('c');     // 3，不改变淘汰顺序
cache.keys();        // ['d', 'a', 'c']（最近使用 → 最久使用）
cache.values();      // [4, 1, 3]
cache.size;          // 3
cache.capacity;      // 3
```

### 读取未命中时计算

```ts
const cache = new LRU<string, Config>(10);

const cfg = cache.getOrSet('main', (key) => {
  return loadConfigSync(key);
});

// 第二次命中，不会再次调用 creator
const same = cache.getOrSet('main', () => {
  throw new Error('不会执行');
});
```

`creator` 是同步函数；需要异步加载时，可缓存 Promise 或加载完成后再 `set`。

### 删除与清空

```ts
cache.delete('a'); // true，键不存在时返回 false
cache.clear();     // 清空全部条目
cache.size;        // 0
```

### 遍历

```ts
cache.each((value, key) => {
  // 顺序：最近使用 → 最久使用
  // 回调中可安全 delete / set / clear；已删除条目不再回调，新增条目不参与本次遍历
});
```

### 回调钩子

```ts
const cache = new LRU<string, number>(2);
cache.onAppended = (value) => {
  // 节点被移到头部时触发
};
cache.onRemoved = (value) => {
  // 尾部节点因容量超限被淘汰时触发
};
```

### 核心 API

| API | 复杂度 | 说明 |
| --- | --- | --- |
| `new LRU(capacity)` | — | 容量必须为正整数，否则抛错 |
| `get(key)` | O(1) | 命中返回 value 并提升为最近使用；未命中返回 `null` |
| `peek(key)` | O(1) | 命中返回 value，不改变新鲜度；未命中返回 `null` |
| `getOrSet(key, creator)` | O(1) + creator | 命中提升新鲜度；未命中用 `creator(key)` 计算并写入 |
| `set(key, value)` | O(1) | 写入/更新并提升为最近使用，必要时淘汰尾部节点 |
| `has(key)` | O(1) | 是否包含键，不改变新鲜度 |
| `delete(key)` | O(1) | 删除指定键，返回是否存在 |
| `clear()` | O(n) | 清空全部条目 |
| `keys()` / `values()` | O(n) | 按最近使用 → 最久使用返回键/值数组 |
| `each(callback)` | O(n) | 按最近使用 → 最久使用遍历 `(value, key)` |
| `size` / `capacity` | O(1) | 当前条目数 / 最大容量 |
| `onAppended` / `onRemoved` | — | 节点移到头部 / 尾部被淘汰时的可选回调 |

## 注意事项

- **`get` / `peek` 的未命中值**：未命中返回 `null`；如果业务可能存入 `null`，无法仅凭返回值区分“未命中”和“存了 null”，请先用 `has(key)` 判断。
- **`onAppended` 的实际触发范围**：它不仅在新增键时触发，也在 `get` / `getOrSet` 命中、`set` 更新已有键导致节点移到头部时触发（内部 `__addToHead` 都会调用）；如需区分新增与访问，请在回调中结合 `size` 或业务状态判断。
- **`onRemoved` 仅覆盖容量淘汰**：`delete` 与 `clear` 不会触发 `onRemoved`，只有 `set` 超出容量调用 `__removeTail` 时才会触发；需要释放资源时不要只依赖该回调，应显式处理 `delete` / `clear`。
- **回调期间避免重入修改**：回调在链表/Map 更新过程中同步执行，回调内部再调用 `set` / `delete` / `clear` 可能使内部指针处于中间状态；建议回调只做通知或外部资源释放，不要重入修改同一个 LRU。
- **容量固定**：没有动态调整容量的 API，`capacity` 只读；需要不同容量请新建实例。
- **`each` 的节点身份规则**：遍历期间更新已有键仍会回调（节点未更换）；删除后重新设置同一个键会创建新节点，快照中的旧节点身份校验失败而被跳过。
- **`getOrSet` 的 creator 是同步的**：抛错不会写入缓存；如果 creator 返回 Promise，缓存的是 Promise 本身，异常会变成该 Promise 的 rejection，调用方需自行处理。
- **非 Knot**：LRU 是纯数据结构，不参与 IoC 注册与生命周期管理。
