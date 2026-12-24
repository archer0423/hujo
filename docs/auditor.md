# Auditor — 敏感词审计结点

## 设计思路

### 定位

Auditor 是 hujo 的内容安全层，负责文本的敏感词检测、查找与屏蔽。它面向聊天、昵称、公告等用户生成内容（UGC）的合规场景，核心是一个 Aho-Corasick（AC）自动机：一次扫描即可在文本中同时匹配成千上万个敏感词，复杂度与词库规模无关（O(文本长度)）。结点本身不关心敏感词的业务来源（内置词库、运营下发、热更新），只提供词库的注入、查询与缓存能力。

### 核心抽象

```
Auditor (Knot, trait = 'auditor')
  ├── __acAutomaton: ACAutomaton    AC 自动机（真正的匹配引擎）
  │     ├── __root: ACNode          Trie 根节点（children / fail / words / output）
  │     ├── __interferenceWords     干扰字符表（匹配时跳过）
  │     └── __wordChars             每个敏感词归一后的码点数组（回扫定位用）
  ├── __sensitiveWords: Set         敏感词容器（自动机的唯一数据源）
  └── __testCache / __findCache / __replaceCache   三路 LRU 结果缓存
```

- **ACAutomaton** — 纯算法类，无日志副作用。多字符干扰词等非法输入通过返回值交还调用方处理。
- **Auditor** — 结点外壳，负责配置默认值填充、缓存管理、日志告警与生命周期。

### 匹配算法要点

- **fail 指针**：BFS 构建，队列用头指针索引出队（`array.shift` 是 O(n)，万级节点的大词库会退化为 O(n²)）。
- **output 链合并**：每个节点的 `output = 自身词 + fail 链上所有词尾词`，命中节点一次即可输出全部后缀词。
- **位置回扫**：AC 前向匹配只给出结束位置；起始位置从当前码点从后向前回扫，两侧对称跳过干扰字符，得到原文中的真实码点区间。
- **变体防御**：`"敏 感 词"`、`"敏感/词"` 这类夹干扰字符的变体天然命中（干扰字符在扫描层被跳过）；`ignoreCase` 开启时 ASCII 大小写变体归一后共享同一条 Trie 路径。

### 数据流

```mermaid
flowchart LR
    subgraph 词库维护
        W["injectSensitiveWords"] --> S["__sensitiveWords"]
        I["injectInterferenceWords"] --> IF["干扰字符表"]
        S --> B["__buildAutomaton\nclear → addWord → build"]
        B --> AC["AC 自动机"]
    end

    subgraph 查询
        T["text"] --> C{"缓存命中?"}
        C -- 是 --> R["直接返回"]
        C -- 否 --> N["归一化\n(ignoreCase)"]
        N --> AC
        AC --> M["逐码点扫描\n跳过干扰字符\n沿 fail 指针回退"]
        M --> O["output 输出\n回扫起始位置"]
        O --> R2["test / find / replace"]
        R2 --> L["写入 LRU 缓存"]
    end
```

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Registered: ioc.register(Auditor, options)\nlink(options)
    Registered --> Attached: ioc.attach\n_attach(): 填充默认值\n校验 cacheSize\n创建自动机\n注入默认空白干扰字符\n创建三路 LRU\n构建自动机
    Attached --> Attached: inject / test / find / replace\n词库变化时重建自动机并清缓存
    Attached --> Detached: detach\n_detach(): 清空缓存
```

结点基类保证 `attach()` 一生只有一次，完成后 `options` 被 `Object.freeze` 定型为不可变对象。

### 关键决策

| 决策 | 理由 |
|------|------|
| AC 自动机而非逐词 `includes` | 词库千级以上时逐词扫描是 O(词数×文本长度)；AC 一次扫描 O(文本长度) |
| 匹配位置使用**码点索引**（`Array.from` 语义） | 文本含 emoji 等代理对时 UTF-16 下标会切错位置；逐码点等长替换不影响索引 |
| `replace` 整区间替换为一个 replacement 串 | 重叠匹配逐个替换会互相错位（吞字或残留敏感片段）；先合并为不重叠区间，从后向前 `splice` |
| 三路独立缓存（test/find/replace） | 三种调用频率与键形状不同；干净文本在 replace 中同样入缓存（最高频流量） |
| replace 缓存键用 `JSON.stringify([text, replacement])` | 字符串拼接的 `"_"` 分隔符可出现在 text/replacement 中造成键碰撞 |
| `ignoreCase` 仅归一 ASCII A-Z | 逐码点等长替换不改变位置索引；全角字母等全半角变体长度不等长，不归一 |
| 同一 Trie 路径只保留首个词 | ignoreCase 下 `"abc"`/`"ABC"` 共享路径，变体重复入表会让同一区间输出多条重复结果 |
| 多字符干扰词返回给调用方告警 | 按单字符查表的机制下它们永不命中；算法类保持无日志副作用，由结点层 `logger.warn` |
| 构造期校验 `cacheSize` | 配置错误不留到运行期；无论是否启用缓存均校验 |

### 依赖关系

| 依赖 | 用途 |
|------|------|
| `core/knot` | 基类：生命周期（attach/detect 冻结 options）、logger、trait |
| `cord/lru` | 三路 LRU 结果缓存 |
| `cord/dict`（`Override`） | attach 时填充配置默认值 |
| `core/ioc` | 注册与解析（外部），`deps` 为空，无其他结点依赖 |

## 使用手册

### 注册

```typescript
import { Auditor, ioc } from '@hujo/index';

ioc.register(Auditor, {
    replacement: '█',   // 可选，屏蔽字符
    cacheEnabled: true, // 可选，启用结果缓存
    cacheSize: 1000,    // 可选，每路缓存容量
    ignoreCase: false,  // 可选，忽略 ASCII 大小写
});

// 应用启动时统一连接（一生一次，之后 options 冻结）
await ioc.attach(app);
```

### 获取实例

```typescript
import { Auditor, ioc } from '@hujo/index';

const auditor = ioc.resolve(Auditor);
```

### 核心 API

#### test — 是否包含敏感词

```typescript
auditor.injectSensitiveWords(['敏感词', 'badword']);

auditor.test('这是敏感词吗');      // true
auditor.test('这是敏 感 词吗');    // true（默认空白干扰字符被跳过）
auditor.test('正常内容');          // false
```

#### find — 查找所有敏感词

```typescript
const result = auditor.find('敏感词和敏感词表都在这里');
// {
//   matched: true,
//   words: ['敏感词'],          // 去重，按首次出现顺序
//   matches: [
//     { word: '敏感词', start: 0, end: 3 },   // 码点索引，end 不包含
//     { word: '敏感词', start: 4, end: 7 },
//   ],
// }
```

码点索引切分示例（含 emoji 时不能直接 `slice`）：

```typescript
const chars = Array.from(text);
const hit = chars.slice(match.start, match.end).join('');
```

#### replace — 屏蔽敏感词

```typescript
auditor.replace('这是敏感词');              // '这是█'（区间整体替换为一个 replacement 串）
auditor.replace('这是敏感词', '***');       // '这是***'
auditor.replace('这是敏感词', '');          // '这是'（空串为删除语义）
auditor.replace('敏感词和敏感词表');        // '██和██'（重叠匹配先合并为不重叠区间）
```

#### 词库管理

```typescript
// 注入敏感词：幂等，重复注入已存在的词不触发重建与缓存清理
auditor.injectSensitiveWords(['新词', '另一个词']);
auditor.injectSensitiveWords(['脏话1', '脏话2', '赌博']);

// 注入干扰字符：如 '*'，使 '敏*感*词' 也能命中；仅单字符生效
auditor.injectInterferenceWords(['*', '/', '_']);  // 多字符词会经 logger.warn 告警并忽略

// 查询数量
auditor.getSensitiveWordCount();      // 敏感词数量
auditor.getInterferenceWordCount();   // 干扰字符数量（含默认空白 4 个）

// 清空
auditor.clearSensitiveWords();     // 重建空自动机并清缓存
auditor.clearInterferenceWords();  // 含默认空白字符；清空后 '敏 感 词' 不再命中
```

### 配置项

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `replacement` | `string` | `'█'` | `replace` 缺省时的替换串 |
| `cacheEnabled` | `boolean` | `true` | 是否启用 test/find/replace 三路 LRU 缓存 |
| `cacheSize` | `number` | `1000` | 每路缓存容量；须为正整数，非法值 attach 期告警并回退为 1000（无论是否启用缓存均校验） |
| `ignoreCase` | `boolean` | `false` | 归一 ASCII 字母（A-Z↔a-z）；不影响位置索引；全角字母/数字等全半角变体不归一 |

### 典型场景

**玩家昵称校验**：

```typescript
function checkNickname(nickname: string): boolean {
    return !auditor.test(nickname);
}
```

**聊天消息屏蔽后广播**：

```typescript
function sanitizeChat(text: string): string {
    return auditor.replace(text, '█');
}
```

**热更新词库**（运营下发增量词）：

```typescript
function onWordListUpdate(added: string[], removed?: string[]) {
    auditor.injectSensitiveWords(added);   // 幂等，无新增时不重建
    if (removed?.length) {
        // 全量替换：clear + 重新注入剩余词
        auditor.clearSensitiveWords();
        auditor.injectSensitiveWords(currentWordList.filter((w) => !removed.includes(w)));
    }
}
```

**结合干扰字符对抗变体**：

```typescript
// 玩家输入 '敏*感·词' 试图绕过
auditor.injectInterferenceWords(['*', '·']);
auditor.test('敏*感·词');   // true
```

## 注意事项

- **匹配位置是码点索引，不是 UTF-16 下标**：文本含 emoji 等代理对时，`str.slice(start, end)` 会切错位置；切分须按码点进行（`Array.from(str).slice(start, end)`）。
- **`replace` 是整区间替换，非逐字符屏蔽**：`'敏感词'`（3 字）默认替换为一个 `'█'` 而非 `'███'`；需要等长屏蔽时自行按 `find` 的区间拼接。
- **干扰字符注入必须在词库注入之前评估**：敏感词本身包含干扰字符时该词将永远无法命中（匹配层会跳过该字符），注入干扰字符须避开词库中出现的字符。
- **干扰词仅单字符生效**：多字符干扰词被忽略并经 `logger.warn` 告警，不会静默失败但也不会生效。
- **构造期默认注入 4 个空白干扰字符**（空格/制表/回车/换行）：全新实例的 `getInterferenceWordCount()` 返回 4；`clearInterferenceWords()` 会连这些默认值一起清掉。
- **`ignoreCase` 只覆盖 ASCII A-Z**：全角字母、全半角数字等变体不归一，需要全半角对抗时须在词库侧补充变体词。
- **`replace` 的重叠匹配会合并为不重叠区间**：`'敏感词表'` 中 `'敏感词'` 与 `'词表'` 重叠时整体替换为一个 replacement 串，而不是两段。
- **缓存以完整文本为键**：超长文本（如整篇公告）会占用缓存槽位，LRU 淘汰频繁变化的文本缓存收益有限；对高频重复的短文本（昵称、聊天）收益最大。
- **`options` 在 attach 后冻结**：注册时一次性给全配置，attach 后修改无效。
- **结点 `deps` 为空**：Auditor 不依赖其他结点，可独立注册与连接。
- **词库变化会使三路缓存全部失效**：`injectSensitiveWords` 新增词、`clearSensitiveWords`、`injectInterferenceWords` 都触发 `__clearCache`；高频注入场景注意缓存命中率，批量合并后再注入。
