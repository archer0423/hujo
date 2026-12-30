# DoublyLinkedList — 双向链表

## 设计思路

### 定位

`DoublyLinkedList` 是 hujo `kernel/cord/` 下的泛型双向链表实现，提供 O(1) 的头尾增删、节点级插入/删除与遍历能力，不依赖任何框架基础设施。它适合需要频繁在两端操作、按节点删除或作为其他数据结构（LRU、队列、事件队列等）底层容器的场景。

### 核心抽象

```
DoublyLinkedList<T>
  ├── __head / __tail: DoublyLinkedListNode<T> | null
  ├── __size: number
  └── checkOwnership: boolean        是否开启节点归属校验

DoublyLinkedListNode<T>
  ├── value: T
  ├── prev: DoublyLinkedListNode<T> | null
  └── next: DoublyLinkedListNode<T> | null
```

- **DoublyLinkedList**：链表本体，维护头尾指针、长度，并提供 `push` / `unshift` / `pop` / `shift` / `insertAfter` / `insertBefore` / `remove` / `find` / `each` / `toArray` 等 API。
- **DoublyLinkedListNode**：链表节点，公开 `value`、`prev`、`next` 字段；头节点的 `prev` 与尾节点的 `next` 为 `null`。
- **checkOwnership**：可选的归属校验开关。关闭时节点操作直接改指针，复杂度为 O(1)；开启后插入/删除前会遍历链表确认节点确实属于当前链表，相关操作变为 O(n)，但能防止跨链表或已移除节点破坏结构。

### 数据流与操作

```mermaid
flowchart LR
    H["head"] <--> N1["node A"] <--> N2["node B"] <--> T["tail"]
    P["push(v)"] --> T
    U["unshift(v)"] --> H
    S["shift()"] --> H
    O["pop()"] --> T
    I["insertAfter(node, v)<br/>insertBefore(node, v)"] --> N1
    R["remove(node)"] --> N2
    F["find(predicate)"] --> N1
    E["each(callback)"] --> N1
```

- 头尾操作（`push`、`unshift`、`shift`、`pop`）均为 O(1)。
- `insertAfter` / `insertBefore` 接收目标节点并返回新节点；开启归属校验且节点不属于本链表时返回 `null`，链表不受影响。
- `remove` 删除任意节点并返回是否成功；成功时清理被删节点的 `prev` / `next` 指针，避免残留引用。
- `find` 按顺序查找第一个满足 `predicate(value, index)` 的节点；`each` 按顺序遍历；`toArray` 返回值的数组；`toString` 用 `" <-> "` 连接值，便于调试。
- `each` 在遍历开始时会记录当前尾节点作为终点，回调中 `push` 的新节点不会参与本次遍历；回调中删除当前节点后仍会沿原后继继续。

### 关键决策

- **节点公开**：调用方可以直接持有 `DoublyLinkedListNode` 并在 O(1) 时间内通过 `insertAfter` / `insertBefore` / `remove` 操作，而不必按值查找。
- **可选归属校验**：默认关闭以保持 O(1) 性能；当业务可能误传其他链表的节点或已删除节点时，可打开 `checkOwnership` 用 O(n) 校验换取安全性。
- **删除时清理指针**：`shift`、`pop`、`remove` 都会清空出链节点的指针，缩短被移除节点的引用链生命周期，也便于尽早发现误用。
- **链式调用**：`push` / `unshift` 返回 `this`，便于连续插入。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `DoublyLinkedList` 与 `DoublyLinkedListNode`。

## 使用手册

### 导入

```ts
import { DoublyLinkedList, DoublyLinkedListNode } from '@hujo/index';
```

### 基本操作

```ts
const list = new DoublyLinkedList<number>();

list.push(2).push(3);   // 尾部追加：2, 3
list.unshift(1);        // 头部插入：1, 2, 3

list.first?.value;      // 1
list.last?.value;       // 3
list.size;              // 3
list.isEmpty;           // false

list.shift();           // 返回 1
list.pop();             // 返回 3
list.toArray();         // [2]
list.toString();        // "2"
```

### 按节点操作

```ts
const list = new DoublyLinkedList<string>();
list.push('a').push('c');

const first = list.first!;
const b = list.insertAfter(first, 'b'); // 返回新节点
list.toArray(); // ['a', 'b', 'c']

const head = list.insertBefore(first, '0'); // 返回新节点
list.toArray(); // ['0', 'a', 'b', 'c']

if (b) {
  list.remove(b); // true
}
list.toArray(); // ['0', 'a', 'c']
```

### 查找与遍历

```ts
const list = new DoublyLinkedList<{ id: number; name: string }>();
list.push({ id: 1, name: 'A' });
list.push({ id: 2, name: 'B' });

const target = list.find((item, index) => item.id === 2 && index === 1);
if (target) {
  target.value.name = 'B2';
}

list.each((item, index) => {
  // 遍历顺序与 index 一致
  // 回调中 push 的节点不会在本次遍历中出现
});
```

### 开启归属校验

```ts
const list = new DoublyLinkedList<number>();
const other = new DoublyLinkedList<number>();
list.checkOwnership = true;

const foreign = new DoublyLinkedListNode(1);
list.insertAfter(foreign, 2); // null，链表不受影响
list.remove(foreign);         // false

const node = list.push(1).first!;
list.remove(node);            // true
list.remove(node);            // false（节点已移除）
```

### 核心 API

| API | 复杂度 | 说明 |
| --- | --- | --- |
| `push(value)` | O(1) | 尾部追加，返回 `this` |
| `unshift(value)` | O(1) | 头部插入，返回 `this` |
| `shift()` | O(1) | 移除并返回头部值；空链表返回 `undefined` |
| `pop()` | O(1) | 移除并返回尾部值；空链表返回 `undefined` |
| `insertAfter(node, value)` | O(1) / 开启校验 O(n) | 在节点后插入，返回新节点或 `null` |
| `insertBefore(node, value)` | O(1) / 开启校验 O(n) | 在节点前插入，返回新节点或 `null` |
| `remove(node)` | O(1) / 开启校验 O(n) | 删除节点，返回是否成功 |
| `find(predicate)` | O(n) | 查找第一个满足条件的节点 |
| `each(callback)` | O(n) | 遍历所有节点 |
| `toArray()` | O(n) | 转为普通数组 |
| `toString()` | O(n) | 以 `" <-> "` 连接值 |
| `size` / `isEmpty` | O(1) | 当前长度 / 是否为空 |
| `first` / `last` | O(1) | 头节点 / 尾节点，空链表为 `null` |
| `checkOwnership` | — | 是否开启节点归属校验，默认 `false` |

## 注意事项

- **默认不做归属校验**：`checkOwnership` 默认关闭时，向 `insertAfter` / `insertBefore` 传入其他链表或已移除的节点，或对它们调用 `remove`，可能改写错误指针并导致 `size` 与链表结构不一致。只有能保证节点归属时才关闭校验；否则请打开 `checkOwnership`。
- **公开节点指针**：`first` / `last` 返回节点本身，节点的 `prev` / `next` 也是公开可写的。外部直接修改这些指针会破坏链表一致性，应通过链表方法操作。
- **空链表返回值**：`shift()` / `pop()` 在空链表上返回 `undefined`；`find` 未找到时返回 `null`。
- **遍历期间的修改**：`each` 不会访问遍历开始后通过 `push` 追加的新节点；回调中删除当前节点是安全的（内部提前保存后继）。但其他复杂修改（如删除后继节点、跨链表移动节点）不在保护范围内，建议避免在遍历中大幅改链。
- **`remove` 的节点参数**：类型上要求 `DoublyLinkedListNode<T>`，运行时对空值做了防御（返回 `false`），但正常调用应传入有效节点。
- **非 Knot**：本模块是纯数据结构，不参与 IoC 注册与生命周期管理。
