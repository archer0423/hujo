# Stack — 泛型栈

## 设计思路

### 定位

`Stack` 是 hujo `kernel/cord/` 下的泛型栈容器，基于数组实现 LIFO（后进先出）语义。它适合撤销栈、状态回退、括号/表达式求值、深度优先遍历等场景，不依赖 `Knot`、IoC 或引擎 API。

### 核心抽象

```
Stack<T> implements Iterable<T>
  └── __items: T[]   底层数组（栈底在索引 0，栈顶在末尾）
```

- **Stack**：提供 `push`、`pop`、`peek`、`clear`、`size`、`isEmpty`、`toArray`、`has`、`find`、`each` 与 `Symbol.iterator`。
- **复杂度**：`push` / `pop` / `peek` / `size` / `isEmpty` 为 O(1)；`toArray`、`each`、迭代、`has`、`find` 为 O(n)。
- **遍历方向**：`toArray`、`each`、`for...of`、`find` 都从**栈顶向栈底**遍历；`has` 使用严格相等 `===` 查找。
- **快照遍历**：`toArray`、`each`、`for...of` 在开始时复制并反转底层数组，遍历期间的 `push` / `pop` / `clear` 不会影响本次遍历结果。

### 操作示意

```mermaid
flowchart LR
    A["push(a)"] --> S["[a]"]
    S --> B["push(b)"]
    B --> T["[a, b]"]
    T --> C["peek() → b"]
    C --> D["pop() → b"]
    D --> E["[a]"]
    E --> F["toArray() / each / for...of<br/>栈顶 → 栈底：[a]"]
```

### 关键决策

- **数组作为底层存储**：尾部即栈顶，`push` / `pop` 直接使用数组尾部操作，均摊 O(1)。
- **遍历快照**：`each`、`for...of` 与 `toArray` 先取快照再反向，避免边遍历边 `push` / `pop` / `clear` 导致漏项、重复或 `undefined`。
- **`toArray` 返回拷贝**：返回新数组，修改结果不会影响栈本身；顺序为栈顶到栈底，便于直接按处理顺序消费。
- **`push` 返回 `this`**：支持链式入栈。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `Stack`。

## 使用手册

### 导入

```ts
import { Stack } from '@hujo/index';
```

### 基本使用

```ts
const stack = new Stack<number>();

stack.push(1).push(2).push(3); // 链式入栈
stack.size;                    // 3
stack.isEmpty;                 // false
stack.peek();                  // 3（不移除）
stack.pop();                   // 3
stack.toArray();               // [2, 1]（栈顶 → 栈底，返回拷贝）
stack.clear();
stack.isEmpty;                 // true
stack.pop();                   // undefined（空栈）
```

### 查找与遍历

```ts
const stack = new Stack<string>();
stack.push('a').push('b').push('c');

stack.has('b');                 // true
stack.find((item) => item === 'a'); // 'a'（从栈顶向栈底查找）

stack.each((item, index) => {
  // 顺序：'c', 'b', 'a'；index 从 0 开始
});

for (const item of stack) {
  // 同样从栈顶到栈底；遍历期间修改栈不影响本次遍历
}
```

### 核心 API

| API | 复杂度 | 说明 |
| --- | --- | --- |
| `push(item)` | O(1) | 入栈，返回 `this` |
| `pop()` | O(1) | 出栈并返回栈顶元素；空栈返回 `undefined` |
| `peek()` | O(1) | 读取栈顶元素但不移除；空栈返回 `undefined` |
| `clear()` | O(1) | 清空栈 |
| `size` / `isEmpty` | O(1) | 当前元素数量 / 是否为空 |
| `toArray()` | O(n) | 返回栈顶到栈底的拷贝数组 |
| `has(item)` | O(n) | 是否包含指定元素（严格相等 `===`） |
| `find(predicate)` | O(n) | 从栈顶向栈底查找第一个满足条件的元素，未找到返回 `undefined` |
| `each(visit)` | O(n) | 从栈顶到栈底遍历 `(item, index)` |
| `[Symbol.iterator]()` | O(n) | 支持 `for...of`，从栈顶到栈底产出元素 |

## 注意事项

- **遍历顺序是栈顶到栈底**：`toArray`、`each`、`find`、`for...of` 都是逆序（栈顶优先），与底层数组的存储顺序相反；如果按入栈顺序处理，需要自行 `reverse` 或改为遍历 `toArray().reverse()`。
- **空栈操作**：`pop()` / `peek()` 返回 `undefined`；如果元素类型本身允许 `undefined`，无法区分空栈与存了 `undefined`，请先检查 `isEmpty`。
- **遍历快照**：`each` 与 `for...of` 遍历期间对栈的 `push` / `pop` / `clear` 不会影响本次迭代产出；`each` 回调中修改栈也不会改变已生成的快照。
- **`toArray` 是拷贝**：返回值与栈独立，修改返回数组不会修改栈；每次调用都会分配新数组。
- **`has` 使用严格相等**：对象按引用比较，`NaN` 与 `NaN` 不相等（遵循 `===` 语义）。
- **非 Knot**：Stack 是纯数据结构，不参与 IoC 注册与生命周期管理。
