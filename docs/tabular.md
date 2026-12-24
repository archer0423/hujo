# Tabular — 配置表结点

## 设计思路

### 定位

Tabular 是 hujo 的全局配置表层，负责配置表（策划表）的**注册、解析与查询**。它把「原始表格文本」与「业务可用的结构化数据」解耦：业务侧只面对已解析、已冻结、带缓存的行数组，而不关心表格格式、字段拆分与类型转换。Tabular 不依赖任何其他结点（`deps` 为空），也不持有异步资源，是纯内存型结点。

### 核心抽象

```
Tabular (Knot<TabularOptions>)
  ├── __sheets:  Map<表名, TabularSheet>            表定义注册表（注册即 DeepFreeze）
  ├── __data:    Map<表名, unknown[]>               解析缓存（懒解析，解析后 DeepFreeze）
  ├── __fields:  Map<表名, Map<字段, Map<值, 行>>>   field 查询缓存（仅缓存原始值命中）
  └── __filters: Map<表名, WeakMap<filter, 行[]>>   where 查询缓存（WeakMap，按 filter 引用）
```

- **TabularSheet** — 表定义：`name`（表名）、`type`（`'List' | 'Dict'`）、`parser`（字段解析器表）、`content`（源数据）、`contentParser`（可选，把任意源数据转成字符串）
- **FieldParser** — 字段解析器 `(input: string, ...args) => T`，模块内置一批常用解析器（见使用手册）
- **TabularType** — 两种结构：
  - `List`：每行一个原始值，只用**首个**字段解析器整行解析（多余的解析器会告警）
  - `Dict`：第 1 行为备注（忽略），第 2 行为字段名，第 3 行起为数据行；每行解析为 `Record<string, unknown>` 对象

### 数据流

```mermaid
flowchart LR
    subgraph 注册阶段
        A["add(sheet)"] --> V{"校验\nname/type/parser/content"}
        V -- 不合法 --> ERR["throw Error"]
        V -- 合法 --> FZ["DeepFreeze(sheet)\n冻结表定义与源数据"]
        FZ --> S["__sheets.set(name, sheet)"]
    end

    subgraph 查询阶段（懒解析）
        G["get(name)"] --> C{"__data\n有缓存?"}
        C -- 否 --> P["parseSheet:\nsplit 行/列\n逐格应用 parser"]
        P --> DFZ["DeepFreeze(结果)"]
        DFZ --> DC["__data.set"]
        C -- 是 --> R["返回缓存"]
        DC --> R

        FI["field(name, field, value)"] --> FC{"__fields 命中?"}
        FC -- 否 --> G
        FC -- 是 --> FR["返回缓存行"]

        W["where(name, filter)"] --> WC{"__filters\n(WeakMap) 命中?"}
        WC -- 否 --> G
        WC -- 是 --> WR["返回缓存数组"]
    end
```

解析流程（`parseSheet`）：

1. `contentParser`（若有）把 `content` 转字符串，非字符串直接抛错
2. 按行分隔符（默认 `\n`）拆分、trim、过滤空行
3. `List`：每行交给 `parser` 的首个解析器
4. `Dict`：取第 2 行拆列得到字段名；缺解析器的字段**告警并按原样保留字符串**；第 3 行起逐行拆格，用 `Object.defineProperty` 写入行对象（防 `__proto__` 字段名改写原型）

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Registered: ioc.register(Tabular, {})
    Registered --> Linked: link(options)
    Linked --> Attached: attach()\n_options 冻结（_attach 为空操作）
    Attached --> Serving: add(sheet) / get / field / where
    Serving --> Serving: 懒解析 + 三级查询缓存
    Attached --> Detached: detach()\n（缓存与注册表保留）
```

Tabular 继承 `Knot`：`attach`/`detach` 由基类 `Action` 保证幂等且只执行一次，`attach` 完成后 `options` 被冻结。Tabular 自身的 `_attach`/`_detach` 均为空操作，生命周期上没有需要初始化或释放的外部资源。

### 关键决策

- **只读不变量**：注册时深冻结表定义（含 parser 表）与源数据，解析后深冻结结果。任何读写路径都不会修改或删除数据，多个消费方可安全共享引用
- **懒解析**：`add` 只做校验与冻结，真正解析发生在首次 `get`；未使用的表零解析成本
- **三级缓存**：解析结果按表名缓存；`field` 按表名 → 字段 → 值三级缓存（只缓存原始值命中的结果，未命中与对象键不入缓存，避免负缓存与临时对象被无界强引用）；`where` 用 `WeakMap` 按 filter 函数引用缓存
- **重复注册忽略而非覆盖**：`add` 对已存在的表名告警并忽略，且该检查前置——重复表不会因新定义字段非法而抛错
- **缺解析器降级而非报错**：Dict 表字段缺解析器时告警并保留原始字符串，兼顾「先跑起来」与可发现问题

### 依赖关系

- `Knot`（core/knot.ts）— 基类，提供 `options`/`attach`/`detach`/`logger`
- `journal` — 专属日志器（trait `tabular`）
- `DeepFreeze`（skill/dict）— 深冻结工具
- 无其他结点依赖，`deps` 为空

---

## 使用手册

### 注册方式

```ts
import { Tabular, ioc } from '@hujo/index';

ioc.register(Tabular, {});
```

`TabularOptions` 继承 `KnotOptions` 且为空对象，无可配置项。解析器与类型随 `@hujo/index` 一并导出，无需深路径导入。

### 核心 API

#### add — 注册配置表

```ts
import { Tabular, ioc, IntegerParser, StringParser, CountPairsParser } from '@hujo/index';

const tabular = ioc.resolve(Tabular);

tabular.add({
  name: 'item',
  type: 'Dict',
  parser: {
    id: IntegerParser,
    name: StringParser,
    drop: CountPairsParser,          // '1001:5-1002:1' → [{id:1001,value:5},{id:1002,value:1}]
  },
  content: [
    '# 道具表（备注行，解析时忽略）',
    'id,name,drop',
    '1,木剑,1001:5',
    '2,铁剑,1001:3-1003:1',
  ].join('\n'),
});
```

`content` 不是字符串时必须提供 `contentParser`（例如把 Cocos 的 `TextAsset` 转成 `.text`）：

```ts
tabular.add({
  name: 'monster',
  type: 'Dict',
  parser: { id: IntegerParser },
  content: textAsset,                    // 任意源数据
  contentParser: (asset) => asset.text,  // 转成字符串
});
```

#### get — 获取整表

```ts
const items = tabular.get<{ id: number; name: string; drop: CountPair[] }[]>('item');
// List 表返回原始值数组；Dict 表返回行对象数组（已深冻结）
```

首次 `get` 触发解析并缓存，后续调用零成本。

#### field — 字段查询（按值取单行）

```ts
const item = tabular.field<(typeof items)[number]>('item', 'id', 2); // { id: 2, name: '铁剑', ... }
```

仅对 Dict 表（行为对象）有意义；List 表（行为原始值）恒返回 `undefined`。表未注册会抛错。

#### where — 条件查询（按过滤器取多行）

```ts
// filter 必须是复用的稳定引用（如模块级常量），内联箭头函数每次都是新引用，不会命中缓存
const swordsFilter = (item: { name: string }) => item.name.includes('剑');
const swords = tabular.where('item', swordsFilter);
```

返回结果已 `Object.freeze`。表未注册会抛错。

#### 内置解析器

均从 `@hujo/index` 导出，可自由组合：

| 解析器 | 签名 | 行为 |
|--------|------|------|
| `BoolParser` | `(input) => boolean` | 仅 `'0'`/`'F'`/`'FALSE'`/`''`（不区分大小写）为假，其余为真 |
| `IntegerParser` | `(input) => number` | `parseInt(…, 10)`，失败返回 0 |
| `NumberParser` | `(input, scalar=1) => number` | 整型解析后除以 `scalar`；策划侧按整数 × 倍数填表（`NumberParser('150', 100) === 1.5`） |
| `StringParser` | `(input) => string` | trim |
| `ArrayParser` | `(input, fieldParser, sep='-')` | 按分隔符拆数组，过滤空白段 |
| `PairParser` | `(input, aParser, bParser, sep='-')` | 拆二元组，缺失段按空字符串兜底 |
| `CountPairParser` | `(input, sep='-')` | `'1001:5'` 形态的数值对 `{id, value}` |
| `CountPairsParser` | `(input, itemSep='-', pairSep=':')` | 数值对数组，空白段被过滤 |
| `DictParser` | `(input, fieldParser, itemSep='-', kvSep=':')` | `'a:1-b:2'` 形态的字典，值经 `fieldParser` 转换 |

### 配置项

`TabularOptions` 为空对象。关键约束集中在 `TabularSheet`：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | `string` | 是 | 非空字符串，作为全局唯一表名 |
| `type` | `'List' \| 'Dict'` | 是 | 结构类型，其他值抛错 |
| `parser` | `Record<string, FieldParser>` | 是 | 至少一个字段解析器，空表抛错 |
| `content` | `unknown` | 二选一 | 源数据；非字符串时必须提供 `contentParser` |
| `contentParser` | `(input) => string` | 二选一 | 源数据 → 表格文本的转换器 |

### 典型场景

启动阶段批量注册，业务处随处查询：

```ts
// app 启动后
import { Tabular, ioc, IntegerParser, CountPairsParser } from '@hujo/index';

const tabular = ioc.resolve(Tabular);

for (const sheet of SHEETS) {   // SHEETS: 预生成的 TabularSheet 列表
  tabular.add(sheet);
}

// 战斗逻辑中
const monster = tabular.field<MonsterRow>('monster', 'id', 1001);
const dropsOfStage = tabular.where<StageRow>('stage', (s) => s.chapter === 3);
```

---

## 注意事项

- **数据完全只读**：注册即冻结表定义与源数据，解析结果亦被深冻结。任何试图修改行对象或数组的操作都会静默失败（非严格模式）或抛错（严格模式）；需要可变副本时自行深拷贝。
- **`where` 的 filter 必须是稳定引用**：缓存按函数引用（`WeakMap`）命中，内联箭头函数每次都是新引用，永远不命中缓存且旧缓存无法被替换——把过滤器定义为模块级常量。
- **`field` 只缓存原始值命中**：以对象/数组作为查询值不会入缓存（避免无界强引用），这类查询每次都是全表线性扫描；未命中（`undefined`）同样不入缓存，频繁查询不存在的值没有缓存加速。
- **`field` 对 List 表恒返回 `undefined`**：List 表的行是原始值，不参与字段匹配。
- **重复注册被忽略**：同名表第二次 `add` 只告警不生效，也不会覆盖；不存在「热更新表」的语义。
- **Dict 表格式固定**：第 1 行备注、第 2 行字段名、第 3 行起数据；少于 2 行（无字段行）直接抛错。所有列（含 `#` 开头与空字段名）按原样导出，无特殊语义。
- **List 表只用首个解析器**：`parser` 中多余的解析器会被忽略并告警，每行整行交给 `parser` 的第一个值。
- **缺解析器的字段保留原始字符串**：仅告警不报错，取到的值是未转换的 `string`，消费方需自行转换或补齐解析器。
- **`get`/`field`/`where` 对未注册表名抛错**：不存在静默返回空结果的路径；动态表名场景先 `has(name)` 判断。
- **`add` 在 `attach` 前后均可调用**，但注册内容在注册瞬间即被冻结；解析发生在首次 `get`，因此运行期注册的新表依然可用。
- **`NumberParser` 是整型除倍数**：不支持直接填小数（`NumberParser('1.5') === 1`）；策划侧必须按「整数 × 倍数」填表。
- **`BoolParser` 宽松判定**：只有 `'0'`/`'F'`/`'FALSE'`/空串为假，`'2'`、`'no'`、`'否'` 等都是真值，勿依赖直觉。
