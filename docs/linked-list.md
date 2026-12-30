# LinkedList — 单向链表

## 设计思路

### 定位

`LinkedList` 是 hujo `kernel/cord/` 下的泛型单向链表，适合需要 O(1) 头插/头删、按顺序遍历，或作为队列、栈、简单事件队列等底层容器的场景。它比双向链表更轻量：节点只保存 `value` 与 `next`，但代价是尾部操作需要从头遍历。

### 核心抽象

```
LinkedList<T>
  ├── __head / __tail: LinkedListNode<T> | null
  └── __size: number

LinkedListNode<T>
  ├── value: T
  └── next: LinkedListNode<T> | null
```

- **LinkedList**：链表本体，提供 `push` / `unshift` / `shift` / `pop` / `find` / `remove` / `each` / `toArray` / `toString`。
- **LinkedListNode**：节点，公开 `value` 与 `next`；外部持有节点可直接读取值，但不提供按节点删除的链表方法，节点结构仍应视为只读。
- **`find` / `remove` 的回调**：接收 `(value, index)`，`index` 从 `0` 开始，按头到尾顺序传入。

### 操作与复杂度

```mermaid
flowchart LR
    H["head"] --> N1["node A"] --> N2["node B"] --> T["tail"] --> N["null"]
    U["unshift(v) O(1)"] --> H
    S["shift() O(1)"] --> H
    P["push(v) O(1)"] --> T
    O["pop() O(n)"] --> T
    F["find(predicate) O(n)"] --> N1
    R["remove(predicate) O(n)"] --> N2
    E["each(callback) O(n)"] --> N1
```

- `push` 通过维护 `__tail` 在尾部 O(1) 追加；`unshift` / `shift` 直接操作头指针，O(1)。
- `pop` 必须从头部找到倒数第二个节点，因此是 O(n)；链表只有一个节点时走 O(1) 分支。
- `find` / `remove` / `each` / `toArray` / `toString` 都是 O(n)。
- `each` 在开始时会锚定当前尾节点，回调中 `push` 的新节点不会参与本次遍历；回调中删除当前节点后仍会沿原后继继续。

### 关键决策

- **单向而非双向**：节点只保留 `next`，内存与维护成本更低；头插头删和遍历是最常见的链表用途，尾部删除的 O(n) 代价可以接受。
- **`remove` 按谓词删除**：不向调用方暴露可修改的节点引用，避免外部误改指针破坏链表；`find` 返回节点主要用于读取值或后续业务判断。
- **遍历锚定尾节点**：`each` 用起始尾节点作为终止边界，避免回调中 `push` 导致沿着新节点无限遍历。
- **链式头尾插入**：`push` / `unshift` 返回 `this`，便于连续插入。

### 依赖关系

- 无内部或外部依赖。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `LinkedList` 与 `LinkedListNode`。

## 使用手册

### 导入

```ts
import { LinkedList, LinkedListNode } from '@hujo/index';
```

### 基本操作

```ts
const list = new LinkedList<number>();

list.push(2).push(3); // 尾部追加：2, 3
list.unshift(1);      // 头部插入：1, 2, 3

list.size;            // 3
list.isEmpty;         // false

list.shift();         // 1（O(1)）
list.pop();           // 3（O(n)）
list.toArray();       // [2]
list.toString();      // "2"
```

### 查找、删除与遍历

```ts
const list = new LinkedList<{ id: number; name: string }>();
list.push({ id: 1, name: 'A' });
list.push({ id: 2, name: 'B' });
list.push({ id: 3, name: 'C' });

const node = list.find((item, index) => item.id === 2);
node?.value.name; // 'B'

const removed = list.remove((item) => item.id === 2); // true
list.toArray().map((item) => item.id); // [1, 3]

list.each((item, index) => {
  // 从头到尾遍历；回调中 push 的新节点不会在本次遍历中出现
});
```

### 核心 API

| API | 复杂度 | 说明 |
| --- | --- | --- |
| `push(value)` | O(1) | 尾部追加节点，返回 `this` |
| `unshift(value)` | O(1) | 头部插入节点，返回 `this` |
| `shift()` | O(1) | 移除并返回头节点值；空链表返回 `undefined` |
| `pop()` | O(n) | 移除并返回尾节点值；空链表返回 `undefined` |
| `find(predicate)` | O(n) | 查找第一个满足 `(value, index)` 的节点，未找到返回 `null` |
| `remove(predicate)` | O(n) | 删除第一个满足条件的节点，返回是否删除成功 |
| `each(callback)` | O(n) | 顺序遍历所有节点 |
| `toArray()` | O(n) | 转为普通数组 |
| `toString()` | O(n) | 以 `" -> "` 连接值 |
| `size` / `isEmpty` | O(1) | 当前长度 / 是否为空 |

## 注意事项

- **`pop()` 是 O(n)**：需要频繁在尾部删除时请使用 `DoublyLinkedList`（其 `pop` 为 O(1)）。
- **只删除第一个匹配节点**：`remove(predicate)` 找到第一个满足条件的节点后立即返回，不会继续删除后续匹配项；需要批量删除时请循环调用或改用 `DoublyLinkedList` / 数组。
- **空链表行为**：`shift()` / `pop()` 返回 `undefined`；`find()` 返回 `null`；`remove()` 返回 `false`。
- **遍历期间的修改**：`each` 只保证回调中 `push` 的新节点不被访问、删除当前节点后能继续；删除后续节点、修改节点 `next` 等操作可能跳过或重复访问，建议避免在遍历中大幅改链。
- **公开节点**：`find` 返回的 `LinkedListNode` 公开了 `value` 与 `next`；修改 `next` 会直接破坏链表结构，业务侧只应读取 `value`。
- **非 Knot**：本模块是纯数据结构，不参与 IoC 注册与生命周期管理。
