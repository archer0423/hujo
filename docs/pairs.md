# Pairs — 轻量键值映射

## 设计思路

### 定位

`Pairs` 是 hujo `kernel/cord/` 下的轻量级键值对容器，面向极小规模、值为原始类型（`number | boolean | string`）的配置/标记/简单映射场景。它基于无原型对象实现，避免 `Map` 的额外开销，同时屏蔽 `undefined` / `null` / `NaN` / `Infinity` 等非法值，保证容器中只存在有效键值。

### 核心抽象

```
Pairs<V extends number | boolean | string>
  ├── __pairs: Record<string, V>   无原型对象（Object.create(null)）
  └── __size: number
```

- **Pairs**：容器本体，提供 `has`、`get`、`set`、`update`、`delete`、`clear`、`each`、`keys`、`values`、`entries`、`size` 以及 `for...of` 迭代器。
- **合法值**：`V` 限定为数字、布尔或字符串；运行时还会拒绝 `undefined`、`null` 以及非有限数字（`NaN`、`±Infinity`），`set` / `update` 遇到非法值直接返回 `false`，不写入也不抛错。
- **无原型存储**：内部对象由 `Object.create(null)` 创建，所有查询使用 `Object.hasOwn`，因此 `__proto__`、`constructor`、`toString` 等键名不会与原型链冲突，也不会造成原型污染。

### 操作语义

```mermaid
flowchart TD
    S["set(k, v)"] --> I{"v 是非法值?"}
    I -- 是 --> F["返回 false，不写入"]
    I -- 否 --> E{"键已存在?"}
    E -- 否 --> A["写入并 size++，返回 true"]
    E -- 是 --> B["覆盖值，size 不变，返回 true"]

    U["update(k, v)"] --> I2{"v 非法 / 键不存在 / 值未变化?"}
    I2 -- 是 --> F2["返回 false"]
    I2 -- 否 --> U2["更新值，返回 true"]
```

- `set`：不存在则新增并计数，存在则覆盖；只要值合法就返回 `true`（即使新旧值相同）。
- `update`：仅当键存在且值发生变化时写入并返回 `true`；值非法、键不存在或值相同都返回 `false`。
- `delete`：仅删除自有键并减少计数，键不存在返回 `false`。
- `get`：键不存在返回 `undefined`；需要区分时可先用 `has`。
- `each` / 迭代器：按 `Object.keys` 快照遍历，回调/循环中删除的键会被跳过，新增的键不参与本次遍历。

### 关键决策

- **拒绝非法值**：空值应通过 `delete` 移除；`NaN` 与无穷值在业务中通常无意义，入口处直接过滤，保证 `get` 返回 `undefined` 可以稳定表示“不存在”。
- **`set` 与 `update` 分离**：`set` 兼具新增与覆盖语义；`update` 只在键已存在且值确实变化时返回 `true`，便于变更检测（如脏标记、批量同步）。
- **快照遍历**：`each` 与迭代器先取键快照再逐个检查 `has`，避免遍历中被删除的键产生 `undefined` 回调。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `Pairs`。

## 使用手册

### 导入

```ts
import { Pairs } from '@hujo/index';
```

### 基本使用

```ts
const flags = new Pairs<boolean>();

flags.set('visible', true);
flags.set('locked', false);
flags.size;              // 2
flags.has('visible');    // true
flags.get('visible');    // true
flags.get('missing');    // undefined

flags.update('visible', false); // true
flags.update('visible', false); // false（值未变化）
flags.update('missing', true);  // false（键不存在）

flags.delete('locked');  // true
flags.delete('locked');  // false
```

### 从对象构造

```ts
const pairs = new Pairs<number>({
  hp: 100,
  mp: 50,
  bad: NaN, // 运行时会被忽略
});

pairs.size;        // 2
pairs.values();    // [100, 50]
pairs.entries();   // [['hp', 100], ['mp', 50]]
pairs.keys();      // ['hp', 'mp']
```

### 遍历

```ts
const pairs = new Pairs<string>({ name: 'hero', title: 'rookie' });

pairs.each((value, key) => {
  // 回调中删除后续键会被跳过；新增键不参与本次遍历
  console.log(key, value);
});

for (const [key, value] of pairs) {
  console.log(key, value);
}
```

### 核心 API

| API | 说明 |
| --- | --- |
| `new Pairs(pair?)` | 从 `Record<string, V>` 可选构造，非法值被忽略 |
| `has(k)` | 是否存在键（只检查自有属性） |
| `get(k)` | 获取值，不存在返回 `undefined` |
| `set(k, v)` | 写入/覆盖，值非法返回 `false`，否则返回 `true` |
| `update(k, v)` | 键存在且值变化时更新并返回 `true`，否则返回 `false` |
| `delete(k)` | 删除键，返回是否存在并删除成功 |
| `clear()` | 清空所有键值对 |
| `size` | 当前键值对数量 |
| `each(visit)` | 遍历 `(value, key)` |
| `keys()` / `values()` / `entries()` | 返回键 / 值 / `[key, value]` 数组 |
| `[Symbol.iterator]()` | 支持 `for...of`，产出 `[key, value]` 元组 |

## 注意事项

- **值类型限制**：泛型约束只允许 `number | boolean | string`；如果通过 `any` / JS 传入 `null`、`undefined`、`NaN`、`Infinity`，`set` / `update` 会返回 `false` 并忽略该值。需要存储对象、数组或 `null` 时请改用 `Map`。
- **`get` 的 `undefined`**：未找到键返回 `undefined`，而非法值不会被存入，因此正常情况下可用 `undefined` 判断未命中；若需要显式判断存在性，使用 `has`。
- **`set` 与 `update` 返回值不同**：`set` 对已存在键即使值相同也返回 `true`；`update` 只在值实际变化时返回 `true`。做“是否发生变化”判断时应使用 `update`。
- **遍历中的修改**：`each` 与 `for...of` 都基于开始时 `Object.keys` 的快照，并逐个检查 `has`。遍历中删除尚未访问的键会被跳过，新增键不会被访问；若删除后重新添加同名键，该键会以新值在本次遍历中出现。
- **键顺序**：遵循 JavaScript 普通对象的键枚举顺序（整数索引键升序在前，其余字符串键按插入顺序），不应依赖它实现业务排序。
- **性能定位**：面向极小规模数据；键非常多或需要频繁增删时应使用原生 `Map`。
- **非 Knot**：Pairs 是纯数据结构，不参与 IoC 注册与生命周期管理。
