# Archive — 存档结点

## 设计思路

### 定位

Archive 是 hujo 的持久化层，负责将应用运行时的布尔值/数值/字符串字段序列化到 `localStorage`。它不关心存档的具体业务含义（玩家进度、设置项、排行榜等），只提供类型安全的字段读写、自动保存定时器和字段变化监听。

### 核心抽象

```
Archive (Knot)
  └── ArchiveDocument × N
        ├── __fields: Map<trait, value>     已加载的字段
        ├── __dirtyFields: Set<trait>       待保存的脏字段
        └── __listeners: Map<trait, Set>    字段监听器
```

- **Archive** — 结点入口，管理多个命名存档（`doc`），持有 `serialize`/`deserialize`/`encrypt`/`decrypt` 四个钩子和自动保存定时器
- **ArchiveDocument** — 单份存档，字段容器 + 脏标记 + 监听器注册表；所有字段操作都在这一层完成

### 字段标识

字段标识采用 `名称@类型` 格式，类型为 `b`（布尔）、`n`（数值）、`s`（字符串）三选一：

```
"volume@n"   → 数值
"muted@b"    → 布尔
"username@s" → 字符串
```

类型前缀在写入时强制校验——写入 `read` 返回类型不匹配的值会抛错，保证内存与存储的类型一致性。

### 数据流

```mermaid
flowchart LR
    subgraph 写入
        W["write(trait, value)"] --> V["类型校验"]
        V --> M["__fields.set"]
        M --> D["__dirtyFields.add"]
        D --> T["定时器 / saveDirty"]
        T --> S["serialize → encrypt"]
        S --> LS["localStorage.setItem"]
    end

    subgraph 读取
        LS2["localStorage.getItem"] --> D2["decrypt → deserialize"]
        D2 --> P["split('@')"]
        P --> T2["类型转换"]
        T2 --> M2["__fields.set"]
        M2 --> R["read(trait)"]
    end
```

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\n注册 Archive\n启动自动保存定时器
    Attached --> Creating: create(doc, fields)
    Creating --> Attached: install(fields)\n从 localStorage 加载
    Attached --> Saving: saveDirty()\nsave()
    Saving --> Attached: localStorage 写入
    Attached --> Detached: detach()\n保存所有存档\n清除定时器
```

### 加密层

加密与序列化解耦，通过 `ArchiveOptions` 的四个钩子组合：

| 钩子 | 调用时机 | 典型实现 |
|------|----------|----------|
| `serialize` | 保存时，`value@type` 之后 | `LZ.Encode` 压缩 |
| `deserialize` | 加载时，`split('@')` 之前 | `LZ.Decode` 解压 |
| `encrypt` | 保存时，`serialize` 之后 | `Xor.encode` 异或加密 |
| `decrypt` | 加载时，`deserialize` 之前 | `Xor.decode` 解密 |

链路：`value@type` → `serialize` → `encrypt` → `localStorage`；反向同理。四个钩子均可选，不配置则零开销。

### 关键决策

- **仅支持三种原始类型**：`boolean`/`number`/`string`，避免序列化复杂对象的生命周期问题。复合类型由用户在 `serialize`/`deserialize` 中自行处理。
- **脏标记 + 批量保存**：`write` 只标记脏字段，`saveDirty` 统一写入，减少 localStorage I/O。
- **字段标识类型前缀**：在标识中嵌入类型，实现类型安全——加载时类型不匹配直接抛错，不会静默产生 `NaN`。
- **自动保存定时器**：默认 10 秒间隔，`detach` 时强制保存一次，保证数据不丢失。

### 依赖关系

- `sys.localStorage`（Cocos 内置）
- 无其他 knot 依赖，可独立使用

---

## 使用手册

### 注册

```ts
import { Archive, Xor, EncodeBase64, DecodeBase64, LZ, ioc } from '@hujo/index';

ioc.register(Archive, {
  app: 'my-game',
  serialize: (text) => EncodeBase64(LZ.Encode(text)),
  deserialize: (text) => LZ.Decode(DecodeBase64(text)),
  encrypt: (text) => new Xor('my-secret-key-32bytes!!').encode(text),
  decrypt: (text) => new Xor('my-secret-key-32bytes!!').decode(text),
  autoSaveInterval: 10_000, // 可选，默认 10 秒
});
```

不加密时省略 `encrypt`/`decrypt` 即可。

### 创建存档

```ts
const doc = app.archive.create('player-save', [
  ['hp@n', 100],          // 数值，默认 100
  ['maxHp@n', 100],
  ['gold@n', 0],
  ['name@s', 'Hero'],    // 字符串
  ['cleared@b', false],  // 布尔
]);
```

`create` 一次性注册所有字段，`install` 从 localStorage 加载已有值或写入默认值。

### 读写字段

```ts
// 读取
const hp = doc.read('hp@n');       // number
const name = doc.read('name@s');   // string

// 写入
doc.write('hp@n', 80);
doc.write('gold@n', 150);
```

类型不匹配会抛错：

```ts
doc.write('hp@n', 'full'); // 抛错：类型不匹配 (s ≠ n)
```

### 保存

```ts
doc.saveDirty(); // 只保存脏字段
doc.save();      // 强制保存所有字段
app.archive.save(); // 保存所有存档
```

### 监听字段变化

```ts
doc.on('hp@n', (curr, prev) => {
  console.log(`HP: ${prev} → ${curr}`);
});

// 一次性监听
doc.once('cleared@b', (curr, prev) => {
  console.log(`通关！${prev} → ${curr}`);
});

// 移除
doc.off('hp@n', listener);
doc.offTargeted('hp@n'); // 移除该字段所有监听器
doc.offAll();           // 移除所有监听器
```

### 删除存档

```ts
doc.prune();            // 删除当前存档
app.archive.delete('player-save'); // 删除指定存档
```

### 配置项

| 选项 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `app` | `string` | 必填 | 应用标识，localStorage 键前缀 |
| `serialize` | `(text) => string` | — | 序列化钩子（保存时） |
| `deserialize` | `(text) => string` | — | 反序列化钩子（加载时） |
| `encrypt` | `(text) => string` | — | 加密钩子（serialize 之后） |
| `decrypt` | `(text) => string` | — | 解密钩子（deserialize 之前） |
| `autoSaveInterval` | `number` | `10_000` | 自动保存间隔（毫秒） |

---

## 注意事项

- **字段标识必须包含类型后缀**：`hp` 无效，`hp@n` 才有效。`install` 时类型后缀不合法会抛错。
- **`create` 不可重复**：同一 `doc` 再次 `create` 会抛错。用 `get` 检查是否存在。
- **`install` 只在首次调用生效**：`__fields.size === 0` 时才加载，再次调用不会覆盖已加载的字段。
- **`undefined`/`null` 不可写入**：`write` 会直接抛错，需先删除字段或用默认值。
- **类型在 `create` 时锁定**：`hp@n` 只能写数值，写入字符串会抛错。类型变更需 `delete` 后重新 `create`。
- **自动保存间隔不宜过短**：localStorage 是同步 I/O，频繁写入会阻塞主线程。默认 10 秒是合理值。
- **离开应用前手动 `save()`**：自动保存有间隔窗口，`detach` 时虽会强制保存，但建议在关键节点（如关卡完成、交易确认）主动调用。
- **破坏性更新用新增字段**：不要修改或删除已有字段标识，而是新增字段并赋予默认值，旧存档缺少新字段时用默认值填充。
- **加密密钥硬编码在前端**：XOR 加密仅防 casual 查看，不是安全边界。真正的数据安全依赖服务端校验。
