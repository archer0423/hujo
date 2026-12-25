# Sound — 音频播放结点

## 设计思路

### 定位

Sound 是 hujo 的音频播放层，基于 Cargo 加载 `AudioClip` 资产、通过 Cocos `AudioSource` 播放。它统一管理注册、播放、暂停/恢复/停止以及音量与静音状态，并将静音/音量持久化到 Archive。三类音频（音乐、普通音效、一次性音效）用同一套会话模型表达，差异只在节点的获取与回收策略上。

### 核心抽象

```
Sound (Knot, trait='sound', deps=['archive', 'launcher', 'cargo'])
  ├── __registry: Map<CargoURI, SoundRegistry>   注册表（uri → 播放配置，不允许覆盖）
  ├── __sessions: Map<number, SoundSession>       会话表（自增 id → 播放会话）
  ├── __nodeOneShot / __nodeMusic                 单例音源节点（一次性 / 音乐各占一个）
  ├── __nodeEffect                                音效容器节点，下挂池化音源节点
  ├── __cache: Node[]                             音效节点对象池（上限 options.cacheLimit）
  └── __doc: ArchiveDocumentApi                   静音/音量持久化存档
```

- **SoundRegistry** — 一条音频的播放配置：类型、循环、音量缩放、实例上限、频率限制
- **SoundSession** — 一次播放的运行时记录：id、uri、type、AudioSource、开始时间、播放中标记
- **Sound** — 结点入口，串起 Cargo 资产加载、AudioSource 播放与 Archive 持久化

### 三种音频类型

| 类型 | 节点策略 | 可暂停/停止 | 可淡变 | 典型用途 |
|------|----------|-------------|--------|----------|
| `music` | 全局单例音源节点 | 是 | 是 | 背景音乐，新音乐挤占旧音乐 |
| `effect` | 池化音源节点（可复用） | 是 | 是 | 循环/可控制的普通音效 |
| `one-shot-effect` | 全局单例音源节点 | 否，自然播完 | 否，响度起播即固定 | 点击音、爆炸音等短促音效 |

### 数据流：register → play → stop

```mermaid
flowchart TD
    R["register(registry)"] --> V["校验 uri 类型为 audio\n已注册则跳过（不允许覆盖）"]
    V --> REG["归一化默认值写入 __registry\nmusic 强制 maxInstances=0、timeAllotted=0"]

    P["play(uri)"] --> CHK1{"已注册？"}
    CHK1 -- 否 --> RET0["返回 0"]
    CHK1 -- 是 --> CHK2{"对应通道静音？"}
    CHK2 -- 是 --> RET0
    CHK2 -- 否 --> CHK3{"maxInstances 上限？"}

    CHK3 -- 超限 --> RET0
    CHK3 -- 未超 --> CHK4{"timeAllotted 频率限制？"}
    CHK4 -- 命中 --> RET0
    CHK4 -- 通过 --> CHK5{"type = music？"}

    CHK5 -- 是 --> DUP{"正在播同一首？"}
    DUP -- 是 --> RET0
    DUP -- 否 --> STOPOLD["stop 旧音乐会话"]

    CHK5 -- 否 --> SS["__startSession\n分配 AudioSource、自增 id"]
    STOPOLD --> SS

    SS --> LOAD["cargo.load(uri)"]
    LOAD -- 失败 --> RET0
    LOAD -- 成功 --> ALLOC["cargo.alloc 绑定 clip"]
    ALLOC --> PLAY["按类型播放\n音量 = 主音量 × scalar × 0.01"]
    PLAY --> SID["返回会话 id"]

    PLAY -. "play(uri, fade)" .-> FIN["fadeIn(id, fade)\ntween 直接补间 source.volume\nfrom → to，默认 0 → 1"]

    PLAY --> END["ENDED 事件 / one-shot 定时器 / stop()"]
    FIN --> END
    END --> E["__endSession\n停止音源、cargo.free 释放资产\neffect 节点回池（满则销毁），music 节点销毁\n从 __sessions 删除"]
```

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: attach()\n创建存档（静音/音量四字段）\n创建一次性/音效容器/音乐三个节点
    Attached --> Attached: play/play(fade)/fade/fadeIn/fadeOut\npause/resume/stop\n音量与静音读写存档并同步
    Attached --> Detached: detach()\n保存存档、stopAll\n销毁缓存节点、清空注册表与会话表
    Detached --> [*]
```

### 关键决策

- **会话池化**：普通音效每次播放从 `__cache` 取节点，结束后归还；超过 `cacheLimit` 直接销毁。一次性音效与音乐因语义固定（并发单实例/全局唯一），复用全局单节点，省去池管理。
- **音量同步策略**：`effectVolume`/`musicVolume` 写入存档后立即调用 `__syncVolume` 更新所有同类型在播会话的 `source.volume`（`主音量 × 0.01 × scalar × 0.01`）。注意播放时路径只乘一次 0.01（`主音量 × scalar × 0.01`），两条路径结果不一致，调音时需留意。一次性音效经 `playOneShot(clip, scalar)` 播放，不受主音量控制。
- **静音即停止**：`effectMuted`/`musicMuted` 置真时不仅写存档，还立即停止对应类型的全部会话；`play` 前置检查静音状态，静音期间请求直接返回 0。
- **淡变直接补间音源音量**：`fade`/`fadeIn`/`fadeOut` 用 cc tween 直接驱动 `AudioSource.volume`，`from`/`to` 是 0–1 的绝对音量而非相对主音量的比例；`fadeOut` 默认在完成后 `stop(id)` 回收会话，`oncomplete` 可接管。一次性音效与未在播的会话会被静默跳过。
- **注册不可覆盖**：重复 `register` 同一 uri 会被跳过并打 debug 日志，防止运行期配置漂移。
- **音乐挤占**：`music` 类型注册时强制 `maxInstances = 0`、`timeAllotted = 0`；播放新音乐时自动停止旧音乐，同一首重复播放直接忽略。
- **持久化自管理**：四个存档键（`sound:effect-muted@b`、`sound:music-muted@b`、`sound:effect-volume@n`、`sound:music-volume@n`）由结点在 `attach` 时自行 `archive.create`，`detach` 时 `save`，业务方无需关心。

### 依赖关系

- `archive` — 持久化静音与音量（`options.doc` 指定存档名）
- `launcher` — 提供节点挂载点 `launcher.mnt`
- `cargo` — 音频资产的加载（`load`）、绑定（`alloc`）与释放（`free`）

---

## 使用手册

### 注册

在结点连接（`link` + `attach`）之后注册音频：

```ts
import { ioc } from '@hujo/index';

const app = ioc.get('app');
const sound = app.sound; // SoundApi 实例

sound.register({ uri: 'audio/bgm-main', type: 'music', loop: true });

sound.register({ uri: 'audio/sfx-click', type: 'one-shot-effect', scalar: 0.6 });

sound.register({
  uri: 'audio/sfx-explosion',
  type: 'effect',
  scalar: 0.8,
  maxInstances: 3,      // 最多 3 个同时播放
  timeAllotted: 100,    // 100ms 内不允许新实例
});

sound.register({ uri: 'audio/sfx-alarm', type: 'effect', loop: true });

// 批量注册
sound.registerBatch(
  { uri: 'audio/sfx-alarm', type: 'effect', loop: true },
  { uri: 'audio/sfx-explosion', type: 'effect', scalar: 0.8 }
);
```

uri 必须是 `audio` 类型的 Cargo 资产标识，否则注册被拒绝并打 warn。

### 配置项

**SoundOptions（`link` 时传入）**

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `doc` | `string` | — | 存放静音/音量状态的存档名 |
| `cacheLimit` | `number` | — | 音效节点池上限，超过直接销毁 |

**SoundRegistry（`register` 时传入）**

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `uri` | `CargoURI` | — | 音频资产标识，必须是 `audio` 类型 |
| `type` | `SoundType` | — | `music` / `effect` / `one-shot-effect` |
| `loop` | `boolean` | `false` | 循环播放；一次性音效禁止循环 |
| `scalar` | `number` | `1` | 音量缩放倍数，自动裁剪到 [0, 1]；一次性音效也生效 |
| `maxInstances` | `number` | `0` | 同时播放上限，≤0 不限制；music 强制为 0 |
| `timeAllotted` | `number` | `0` | 频率限制（毫秒），≤0 不限制；music 强制为 0 |

### 播放与控制

```ts
// 播放，返回会话 id；<= 0 表示未实际播放，资产加载失败时 reject
const id = await sound.play('audio/sfx-explosion');
if (id > 0) {
  sound.pause(id);      // 按会话 id 暂停
  sound.resume(id);     // 恢复
  sound.stop(id);       // 停止
}

// 按 uri 批量控制（作用于该音频的全部会话）
sound.pause('audio/sfx-alarm');
sound.stop('audio/sfx-alarm');

// 按类型批量控制（均不含一次性音效）
sound.pauseEffect();
sound.resumeMusic();
sound.stopAll(); // 无参数，停止所有非一次性会话
```

### 淡入淡出

`play` 可带 `fade` 参数在起播时淡入；已有会话用 `fade` / `fadeIn` / `fadeOut` 直接补间音源音量（cc tween 原生驱动，`from`/`to` 为 0–1 的绝对音量）：

```ts
// 起播即淡入：0.8 秒线性升到满音量
const id = await sound.play('audio/bgm-title', { duration: 0.8 });

// 已有会话淡入 / 淡出
sound.fadeIn(id, { duration: 0.5, curve: 'smooth' });
sound.fadeOut(id, { duration: 1 }); // 完成后自动 stop(id)

// 淡出途中接管：不停在 0，淡到 0.2 后继续播放（from 省略即当前音量）
sound.fade(id, 'out', {
  duration: 0.6,
  to: 0.2,
  oncomplete: () => { /* 不 stop，会话继续以 0.2 播放 */ }
});
```

**FadeOptions（`play` / `fade` / `fadeIn` / `fadeOut` 的可选项）**

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `duration` | `number` | `0.5` | 时长（**秒**） |
| `curve` | `TweenEasing` | `'linear'` | cc 缓动曲线，字符串或自定义函数 |
| `from` | `number` | 淡入 `0` / 淡出当前音量 | 起始绝对音量（0–1） |
| `to` | `number` | 淡入 `1` / 淡出 `0` | 目标绝对音量（0–1） |
| `oncomplete` | `() => void` | 淡出 `stop(id)` | 完成回调；自定义时需自行负责停止 |

### 音量与静音

```ts
// 主音量 0–100，写入存档并热同步到在播会话
sound.effectVolume = 80;
sound.musicVolume = 50;

// 静音：写存档 + 立即停止对应类型全部会话
sound.effectMuted = true;
sound.musicMuted = true;

// 读取（attach 后来自存档，重启后恢复）
const muted = sound.musicMuted;
```

### 典型场景

**全局静音按钮**

```ts
muteButton.on('click', () => {
  sound.effectMuted = !sound.effectMuted;
  sound.musicMuted = sound.effectMuted;
});
```

**场景切换换 BGM**

```ts
async function enterScene(name: string) {
  // 新音乐自动挤占旧音乐（硬停），同曲重复播放被忽略
  sound.play(`audio/bgm-${name}`);
}

// 想要淡入听感：
async function enterScene(name: string) {
  await sound.play(`audio/bgm-${name}`, { duration: 1, curve: 'smooth' });
}
```

**高频点击音防刷屏**

```ts
sound.register({
  uri: 'audio/sfx-click',
  type: 'one-shot-effect',
  scalar: 0.5,
  timeAllotted: 80, // 80ms 内的重复点击不再触发新实例
});
sound.play('audio/sfx-click');
```

**进游戏恢复玩家设置**

存档由结点自动加载，无需手动同步；UI 初始化时直接读：

```ts
volumeSlider.value = sound.musicVolume;
```

---

## 注意事项

- **播放前必须注册**：未注册的 uri 调用 `play` 只打 warn 并返回 0，不会抛错。
- **`fade` 只对 `effect` / `music` 会话生效**：一次性音效响度起播即固定，`play` 的 `fade` 参数对它无效（静默忽略）；未在播（无 `playing`）的会话同样被静默跳过，不抛错。
- **`fade` 的 `from`/`to` 是绝对音量**：直接写 `AudioSource.volume`（0–1），不是相对主音量的比例；淡入默认 0→1，若主音量不是 100，淡入终点会高于实际听感基准，需要精确时用 `to` 显式指定。
- **淡变途中改主音量会打断淡变**：`effectVolume`/`musicVolume` 的热同步直接覆盖 `source.volume`，进行中的淡变被拉回新基准；淡变完成后再调主音量不受影响。
- **`fadeOut` 默认完成后回收会话**：自定义 `oncomplete` 时需自行 `stop`，否则会话与节点一直占用。
- **一次性音效无法停止**：`one-shot-effect` 用 `playOneShot` 播放，`pause`/`resume`/`stop`/`stopAll` 对它无效，只能等时长到期由定时器自动回收；静音也不会中断已在播的一次性实例。
- **音量热同步不覆盖一次性音效**：`effectVolume` 只影响 `effect` 类型会话；一次性音效的响度在播放时由 `scalar` 固定。
- **`play` 返回 0 的多种含义**：未注册、对应通道静音、超实例上限、命中频率限制、音乐重复播放、加载失败——均静默返回 0（加载失败是 reject，其余是 resolve 0），需要按返回值判断是否真的播了。
- **注册不允许覆盖**：同一 uri 二次 `register` 会被跳过；需要改配置只能在 `detach` 后重新注册或换 uri。
- **`scalar` 会被裁剪到 [0, 1]**：传入 1.5 实际按 1 生效；它是对主音量的乘法缩放，不是绝对音量。
- **音乐全局唯一**：任意时刻最多一首音乐在播，新音乐挤占旧音乐；`music` 类型的 `maxInstances`/`timeAllotted` 注册时被强制清零，配置无效。
- **`stop`/`pause` 按 uri 匹配会命中全部同音频会话**：想精确控制单个实例，保存 `play` 返回的会话 id。
- **`detach` 会清空注册表**：重连后需要重新 `register`，否则 `play` 全部返回 0。
- **音量单位是 0–100**：内部换算后赋给 `AudioSource.volume`，与 Archive 数值字段的语义一致。
- **`stopAll` 不接受类型参数**：签名是 `stopAll(): void`，停止全部非一次性会话；按类型停止请用 `stopEffect`/`stopMusic`。
