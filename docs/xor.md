# Xor — XOR 编解码器

## 设计思路

### 定位

`Xor` 是 hujo `kernel/cord/` 下的轻量字符串混淆工具，在 UTF-8 字节层面将输入与密钥循环异或，并以十六进制字符串输出。它适用于存档字段混淆、配置文本简单编码、防止肉眼直接阅读等非安全场景；**不是加密算法**，不应用于密码、令牌或任何需要保密性的数据。

### 核心抽象

```
Xor
  └── __keyBytes: number[]   密钥的 UTF-8 字节序列

encode(data)
  data (string)
    → toUtf8Bytes()  UTF-8 字节
    → 与 __keyBytes 循环异或
    → 小写十六进制字符串（每字节 2 个字符）

decode(data)
  data (hex string)
    → fromHexBytes()  严格十六进制解析
    → 与 __keyBytes 循环异或
    → utf8BytesToString() 严格 UTF-8 校验
    → 原文 string
```

- **Xor**：构造时接收密钥并缓存其 UTF-8 字节；`encode` / `decode` 使用同一密钥，对同一字节序列异或两次即可还原。
- **编码结果**：小写十六进制字符串，纯 ASCII，可安全经过 JSON、UTF-8 文本、URL 参数（无需额外转义）等边界。
- **严格解码**：非法十六进制、奇数长度、缺失或非法 UTF-8 续字节、超长编码（overlong）、越界码点等损坏输入都会抛出 `Error`，避免静默解出乱码。
- **代理对与孤立代理**：UTF-8 编解码会正确合并/拆分 4 字节增补平面序列；3 字节序列允许代理区码点，孤立代理按 WTF-8 语义可往返。

### 编解码流程

```mermaid
flowchart LR
    A["原文 string"] --> B["toUtf8Bytes<br/>UTF-8 字节"]
    B --> C["逐字节 XOR<br/>keyBytes[i % keyLength]"]
    C --> D["toHex<br/>小写十六进制密文"]

    D2["十六进制密文"] --> E["fromHexBytes<br/>校验偶数长度/仅 hex"]
    E --> F["逐字节 XOR<br/>同一密钥"]
    F --> G["utf8BytesToString<br/>严格 UTF-8 校验"]
    G --> H["还原 string"]
```

### 关键决策

- **UTF-8 字节层面异或**：直接对 JS 字符串按 UTF-16 码元异或会在中文、Emoji 上产生不可预期结果；统一转 UTF-8 字节后异或，再以 hex 输出，既能正确处理 Unicode，也保证密文是纯 ASCII。
- **密钥长度下限 6**：空密钥或极短密钥会让混淆效果退化为恒等/弱变换，构造时直接拒绝。
- **严格解码而非宽容**：解码端对 hex 与 UTF-8 都做严格校验，错误密钥或损坏密文直接抛错，便于尽早发现配置/存档损坏。
- **明确标注非安全**：`Xor` 只做循环异或，没有随机 IV、认证标签或密钥派生，抗已知明文与密钥复用分析能力弱，文档与注释均明确其定位为混淆。

### 依赖关系

- 无内部或外部依赖（模块内工具函数 `toUtf8Bytes`、`fromHexBytes`、`takeContinuation`、`utf8BytesToString` 均为私有实现）。
- 由 `kernel/index.ts` 导出，业务代码从 `@hujo/index` 导入 `Xor`。

## 使用手册

### 导入

```ts
import { Xor } from '@hujo/index';
```

### 基本编解码

```ts
const xor = new Xor('my-secret-key');

const encrypted = xor.encode('hello 世界');
// 例如 '0c1b0a011f...'（小写十六进制字符串）

const decrypted = xor.decode(encrypted);
decrypted; // 'hello 世界'，与原文一致
```

### 与其他模块配合

```ts
import { Archive, Xor } from '@hujo/index';

const xor = new Xor('save-key-2026');
const saved = xor.encode(JSON.stringify({ level: 3, name: '英雄' }));

// 读取时先 decode，再 JSON.parse
const data = JSON.parse(xor.decode(saved));
```

### 核心 API

| API | 说明 |
| --- | --- |
| `new Xor(key)` | 传入密钥字符串；长度少于 6 个字符时抛错 |
| `encode(data)` | 原文 → UTF-8 字节异或 → 小写十六进制字符串 |
| `decode(data)` | 十六进制字符串 → 异或 → 严格 UTF-8 解码为原文；输入非法或损坏时抛错 |

## 注意事项

- **仅用于混淆，不是加密**：循环异或没有随机性、认证与完整性保护，已知明文或密钥复用即可还原；不要用于密码、令牌、支付或任何安全敏感数据。
- **密钥长度限制**：构造函数要求 `key.length >= 6`（按 JS 字符串 UTF-16 码元长度计算），否则抛出 `Xor 密钥不得少于6个字符`；空密钥会被直接拒绝，不会退化为恒等变换。
- **密文膨胀与长度泄露**：每个原始 UTF-8 字节编码为 2 个十六进制字符，密文长度固定是原文 UTF-8 字节数的 2 倍，会泄露原文长度信息；大体积数据需注意体积膨胀。
- **密钥必须一致**：`encode` 与 `decode` 必须使用同一密钥；使用错误密钥时异或结果通常是非法 UTF-8，此时 `decode` 会抛出 `'XOR 解码失败：非法 UTF-8 编码'`，但极小概率下也可能解出乱码字符串而不抛错，因此不要依赖异常判断密钥是否正确。
- **非法输入**：`decode` 对非字符串（如 `undefined`）、奇数长度、含非十六进制字符的输入抛出 `'XOR 解码失败：非法十六进制密文'`；对截断的 UTF-8、非法续字节、overlong 编码与越界码点抛出 `'XOR 解码失败：非法 UTF-8 编码'`。
- **大小写**：`decode` 接受大小写十六进制字符；`encode` 始终输出小写。
- **空字符串**：`encode('')` 返回 `''`，`decode('')` 返回 `''`（空字节序列视为合法）。
- **非 Knot**：Xor 是纯工具类，不参与 IoC 注册与生命周期管理。
