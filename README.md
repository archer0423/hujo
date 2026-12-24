# hujo

一个基于 **Cocos Creator 3.8+** 的 2D 游戏框架，仍在持续打磨中。

hujo 以「结点（Knot）」为基本单元：每个功能都是一个可独立挂载/卸载的结点，由 IoC 容器统一注册、注入依赖并管理生命周期。框架内置资源、界面、存档、音频、定时器、事件、多语言、对象池、配置表、敏感词、原生桥接、错误上报等常用能力，以及一批无状态工具函数。

- 引擎要求：Cocos Creator `>= 3.8.8`
- 语言：TypeScript（`strict`）
- 许可证：MIT

---

## 特性

- **插件化结点**：统一的 `attach / detach` 生命周期，支持依赖声明与按 `trait` 注入。
- **IoC 容器**：注册、解析、统一挂载，挂载完成后通过 `app.<trait>` 访问。
- **分层 GUI**：12 个视图层级（世界、主菜单、全屏、弹窗、对话框、引导、Toast、喇叭、加载、转场、紧急弹窗、顶层），内置 LRU 缓存与遮罩。
- **MVP 视图模型**：`GuiView` + `GuiPresenter`，支持按钮事件快捷绑定与视图生命周期回调。
- **资产管理 Cargo**：Bundle / 远程 / 动态资源统一 URI，引用计数、TTL 过期释放、批量并发加载与中断。
- **完整外围能力**：事件总线、存档、音频、定时器、对象池、多语言、配置表、敏感词（AC 自动机）、DTO/VO 模型、原生信道、错误哨兵、运行状态监视器。
- **工具库**：日期、字符串、数组、对象、数字、颜色、布局、正则校验、MD5、LZ、Base64、字素处理等。

---

## 安装与接入

hujo 以 **Cocos Creator 扩展包** 的形式提供，`package.json` 中通过 `contributions.asset-db` 将 `kernel/` 挂载为只读资源库。

1. 将仓库放入项目的扩展目录（推荐使用子模块）：

   ```text
   <your-cocos-project>/
   └─ extensions/
      └─ hujo/
         ├─ kernel/
         ├─ package.json
         └─ ...
   ```

   也可以通过 Cocos Creator 的扩展管理器安装。

2. 安装类型声明依赖（仅用于 IDE 与类型检查）：

   ```bash
   cd extensions/hujo
   npm install
   ```

3. 刷新扩展 / 重启编辑器后，资源管理器中会出现 `hujo` 资源包。

4. 业务代码从 `db://hujo/...` 导入：

   ```ts
   import { ioc } from 'db://hujo/core/ioc';
   import { Launcher } from 'db://hujo/knot/launcher/launcher';
   ```

> `kernel/` 是只读挂载，请直接修改仓库源码，不要在资源管理器中编辑挂载内容。

---

## 快速开始

### 1. 注册并挂载结点

```ts
import { sys } from 'cc';

import { ioc } from 'db://hujo/core/ioc';
import { Knot } from 'db://hujo/core/knot';
import { Affair } from 'db://hujo/knot/affair/affair';
import { Archive } from 'db://hujo/knot/archive/archive';
import { Launcher } from 'db://hujo/knot/launcher/launcher';
import { Build } from 'db://hujo/knot/launcher/launcher.typings';
import { Timer } from 'db://hujo/knot/timer/timer';

class App {
  declare launcher: Launcher;
  declare affair: Affair;
  declare archive: Archive;
  declare timer: Timer;
}

export async function bootstrap() {
  ioc.register(Affair, {});
  ioc.register(Archive, { app: 'my-game' });
  ioc.register(Launcher, {
    app: 'my-game',
    version: '1.0.0',
    build: Build.Dev,
    language: [sys.Language.CHINESE, sys.Language.ENGLISH],
  });
  ioc.register(Timer, {});

  const app = new App();
  await ioc.attach(app as unknown as Record<string, Knot>);
  return app;
}
```

挂载完成后：

- `app.affair`、`app.archive`、`app.timer` 等即为对应结点实例。
- 每个结点的 `options` 会在挂载完成后被冻结。
- `attach()` / `detach()` 都是幂等的。
- `Launcher` 会等待首个场景启动（`Director.EVENT_BEFORE_SCENE_LAUNCH`）后才完成挂载，因此 `bootstrap()` 应在首个场景启动前调用（例如启动脚本的模块顶层），不要在组件 `start()` 中才首次调用。

### 2. 启用 GUI（可选）

GUI 由「主结点 + 层级结点」组成，依赖较多，需要一并注册：

```ts
import { Gui } from 'db://hujo/knot/gui/gui';
import { GuiMask } from 'db://hujo/knot/gui/mask';
import { GuiWorld } from 'db://hujo/knot/gui/world';
import { GuiMenu } from 'db://hujo/knot/gui/menu';
import { GuiScreen } from 'db://hujo/knot/gui/screen';
import { GuiPopup } from 'db://hujo/knot/gui/popup';
import { GuiDialog } from 'db://hujo/knot/gui/dialog';
import { GuiToast } from 'db://hujo/knot/gui/toast';
import { GuiTrumpet } from 'db://hujo/knot/gui/trumpet';
import { GuiLead } from 'db://hujo/knot/gui/lead';
import { GuiLoad } from 'db://hujo/knot/gui/load';
import { GuiTransition } from 'db://hujo/knot/gui/transition';
import { GuiAlert } from 'db://hujo/knot/gui/alert';
import { GuiTop } from 'db://hujo/knot/gui/top';

// 需同时注册 cargo / registry / dynamic / remote
ioc.register(Gui, { lru: 3 });
ioc.register(GuiMask, {});
ioc.register(GuiWorld, {});
ioc.register(GuiMenu, {});
ioc.register(GuiScreen, {});
ioc.register(GuiPopup, {});
ioc.register(GuiDialog, {});
ioc.register(GuiToast, {});
ioc.register(GuiTrumpet, {});
ioc.register(GuiLead, {});
ioc.register(GuiLoad, {});
ioc.register(GuiTransition, {});
ioc.register(GuiAlert, {});
ioc.register(GuiTop, {});
```

注册顺序建议：**无依赖结点（`affair` / `access` / `archive` …）→ `cargo` 系 → `launcher` → `sound` / `gui` → 所有视图层（含 `mask`）**。  
`launcher` 必须排在 `sound` 与任何视图层之前，因为它们挂载时需要使用 `launcher.stage`；`gui` 与视图层之间的循环依赖由容器在挂载时统一注入。

---

## 核心概念

### Knot（结点）

`Knot` 是所有功能模块的抽象基类：

```ts
abstract class Knot<P extends KnotOptions> {
  abstract get trait(): string; // 唯一标识
  get deps(): string[]; // 依赖的 trait 列表
  options: P; // 结点配置，挂载后冻结
  link(options: P): void; // 绑定配置
  attach(): ActionResult; // 挂载（幂等）
  detach(): ActionResult; // 卸载（幂等）
}
```

- `trait` 全局唯一；重复注册同名结点会抛错。
- 依赖通过 `deps` 声明，容器会把对应结点实例注入到同名属性上。
- 子类实现 `_attach()` / `_detach()`，返回 `Promise<boolean>`；`false` 表示挂载失败。

### IoC

```ts
ioc.register(Ctor, options); // 注册
ioc.resolve('affair'); // 解析
ioc.resolve(Affair); // 按构造解析
await ioc.attach(app); // 挂载全部结点
await ioc.detach(); // 卸载全部结点
```

### 日志

```ts
import { journal } from 'db://hujo/core/journal';

journal.muted = false; // 总开关
journal.colorful = true; // 彩色输出

const logger = journal.acquire('my-module');
logger.info('hello', { a: 1 });
```

每个结点也可以通过自身的 `logger` 输出带 `trait` 前缀的日志。

---

## 目录结构

```text
hujo/
├─ kernel/
│  ├─ core/          # 内核：Knot、IoC、日志
│  ├─ cord/          # 基础设施：链表、LRU、随机数、触发器、Action…
│  ├─ knot/          # 功能结点（插件）
│  │  ├─ access/     # 环境访问代理
│  │  ├─ affair/     # 事件总线
│  │  ├─ archive/    # 本地存档
│  │  ├─ auditor/    # 敏感词审计
│  │  ├─ cargo/      # 资产注册 / 动态加载 / 远程加载 / 解析器
│  │  ├─ gui/        # 12 层视图系统
│  │  ├─ i18n/       # 多语言
│  │  ├─ launcher/   # 启动参数、舞台与生命周期
│  │  ├─ model/      # DTO / VO 数据模型
│  │  ├─ native/     # 原生信道
│  │  ├─ pool/       # 对象池
│  │  ├─ sentry/     # 错误捕获与上报
│  │  ├─ sound/      # 音效 / 音乐
│  │  ├─ spider/     # 运行时数据监视器
│  │  ├─ tabular/    # 配置表
│  │  └─ timer/      # 时钟与闹钟
│  ├─ muscle/        # 游戏层基类：虚拟列表、树、表格
│  ├─ skill/         # 无状态工具函数
│  └─ index.ts       # 汇总导出
├─ package.json      # Cocos Creator 扩展包声明
├─ tsconfig.json
├─ LICENSE
└─ README.md
```

`knot/` 下每个模块通常拆为：

- `xxx.typings.ts`：对外接口、配置项、枚举与数据类型。
- `xxx.ts`：结点实现。

---

## 功能模块

| trait      | 类              | 说明                                                 | 依赖                            |
| ---------- | --------------- | ---------------------------------------------------- | ------------------------------- |
| `launcher` | `Launcher`      | 启动参数、构建版本、舞台/画布、前后台与低内存事件    | `affair`                        |
| `affair`   | `Affair`        | 多渠道路由事件总线                                   | -                               |
| `access`   | `Access`        | global / user / dev 环境访问代理                     | -                               |
| `archive`  | `Archive`       | 基于 localStorage 的字段化存档，支持脏标记与自动保存 | -                               |
| `auditor`  | `Auditor`       | AC 自动机敏感词检测、替换、干扰词                    | -                               |
| `registry` | `CargoRegistry` | 资产注册表                                           | -                               |
| `dynamic`  | `CargoDynamic`  | Bundle 动态资产加载                                  | `cargo`、`registry`             |
| `remote`   | `CargoRemote`   | 远程资产加载                                         | `cargo`、`registry`             |
| `cargo`    | `Cargo`         | 资产缓存、引用计数、TTL、实例化                      | `registry`、`dynamic`、`remote` |
| `gui`      | `Gui`           | 视图注册、打开/关闭、遮罩、LRU、返回栈               | 全部 GUI 层 + `cargo`           |
| `i18n`     | `I18n`          | 多语言词典与格式化翻译                               | `affair`                        |
| `model`    | `Model`         | DTO / VO 注册与获取                                  | -                               |
| `native`   | `Native`        | 与原生层双向传递事件                                 | -                               |
| `pool`     | `Pool`          | 命名对象池、预热、安全水位、同帧延迟回收             | -                               |
| `sentry`   | `Sentry`        | JS / Promise / Native 错误捕获                       | `access`                        |
| `sound`    | `Sound`         | 音效、音乐、一次性音效、音量持久化                   | `archive`、`launcher`、`cargo`  |
| `spider`   | `Spider`        | Cocos 运行时数据面板（依赖调试面板实例，原生自动降级） | -                               |
| `tabular`  | `Tabular`       | List / Dict 配置表解析与查询                         | -                               |
| `timer`    | `Timer`         | 时钟、延迟、循环、每帧、频次闹钟                     | -                               |

### GUI 层级

| 层         | trait        | 类              | 用途                 |
| ---------- | ------------ | --------------- | -------------------- |
| World      | `world`      | `GuiWorld`      | 全屏世界 / 地图      |
| Menu       | `menu`       | `GuiMenu`       | 一级全屏界面 / 主城  |
| Screen     | `screen`     | `GuiScreen`     | 二级全屏窗口         |
| Popup      | `popup`      | `GuiPopup`      | 非模态小窗           |
| Dialog     | `dialog`     | `GuiDialog`     | 普通模态弹窗         |
| Lead       | `lead`       | `GuiLead`       | 新手引导             |
| Toast      | `toast`      | `GuiToast`      | 轻量提示             |
| Trumpet    | `trumpet`    | `GuiTrumpet`    | 全服通告             |
| Load       | `load`       | `GuiLoad`       | 加载中               |
| Transition | `transition` | `GuiTransition` | 场景转场             |
| Alert      | `alert`      | `GuiAlert`      | 紧急模态弹窗         |
| Top        | `top`        | `GuiTop`        | 顶层，含快速连点拦截 |

---

## 常用示例

### 事件总线

```ts
app.affair.sys.add(
  'player-level-up',
  (msg) => {
    console.log(msg.event, msg.payload);
  },
  this,
);

app.affair.sys.notify('player-level-up', { level: 5 });
```

内置渠道：`sys`、`gui`、`http`、`net`、`red`，也可通过 `app.affair.acquire('custom')` 自建。

### 存档

```ts
const doc = app.archive.create('player', [
  ['name@s', 'hujo'],
  ['level@n', 1],
  ['vip@b', false],
]);

doc.on('level@n', (curr, prev) => {
  console.log(`level: ${prev} -> ${curr}`);
});

doc.write('level@n', 2);
doc.saveDirty();
```

字段键格式为 `名称@类型`，类型仅支持 `b`（布尔）、`n`（数值）、`s`（字符串）。

### 资产

```ts
app.registry.registerBatch([
  { uri: 'resources@prefabs/hero#prefab' },
  { uri: 'resources@textures/bg#sprite-frame' },
]);

await app.cargo.load('resources@prefabs/hero#prefab');
const hero = app.cargo.instantiate('resources@prefabs/hero#prefab');
```

资产 URI：

- 动态资产：`bundle@path#type`，如 `resources@prefabs/hero#prefab`
- 远程资产：`remote@path#type.ext`，如 `remote@textures/bg#image.png`

支持的类型：`image`、`texture`、`sprite-frame`、`sprite-atlas`、`ttfont`、`bmfont`、`buffer`、`text`、`json`、`skeleton`、`audio`、`video`、`particle`、`tiledmap`、`animation`、`prefab`。

### GUI 视图

一个视图需要**两处登记**：

1. 预制体登记为资产（`app.registry`）；
2. 视图信息登记到 `app.gui`（别名、层级、View / Presenter 工厂、视图结构）。

`open()` 会同时校验两处，任一处缺失都会直接返回 `false`。

**视图结构**（推荐由工具生成到独立文件，便于收窄类型）：

```ts
// login.schema.ts
import { Button, Label } from 'cc';

import { GuiSchema, GuiStructSchema } from 'db://hujo/knot/gui/gui.typings';

export interface LoginSchema extends GuiSchema {
  title: Label;
  submit: Button;
}

export const LOGIN_SCHEMA = {
  title: ['Panel/Title', Label],
  submit: ['Panel/Submit', Button],
} as GuiStructSchema;
```

**View**（节点绑定写在 `_init()` / `_deinit()`，最后调用 `super` 触发 Presenter 生命周期）：

```ts
// login.view.ts
import { GuiView } from 'db://hujo/knot/gui/view';

import { LoginSchema } from './login.schema';

export class LoginView extends GuiView<LoginSchema> {
  protected override _init(): void {
    this.bindClicker(this._schema.submit, 'submit');
    super._init();
  }

  protected override _deinit(): void {
    this.unbindClicker(this._schema.submit, 'submit');
    super._deinit();
  }
}
```

**Presenter**：

```ts
// login.presenter.ts
import { GuiPresenter } from 'db://hujo/knot/gui/view';

import { LoginView } from './login.view';

export class LoginPresenter extends GuiPresenter<LoginView> {
  init() {}
  deinit() {}

  override onClick(code: string): void {
    super.onClick(code); // 保留框架的点击日志
    if (code === 'submit') {
      this.view.close();
    }
  }
}
```

**登记并打开**：

```ts
import { GuiLayer } from 'db://hujo/knot/gui/gui.typings';

const LOGIN_URI = 'resources@prefabs/login#prefab';

// 1. 登记预制体资产
app.registry.register({ uri: LOGIN_URI, ttl: 60_000 });

// 2. 登记视图信息
app.gui.register({
  uri: LOGIN_URI,
  alias: 'screen:login',
  layer: GuiLayer.Screen,
  lru: true, // 关闭后进入 LRU 缓存复用；false 则关闭即释放
  view: LoginView,
  presenter: LoginPresenter,
  schema: LOGIN_SCHEMA,
});

// 3. 打开（第二个参数会作为入参传给层级，视图内可通过 _args 读取）
await app.gui.open(LOGIN_URI, { from: 'home' });
```

> - 视图多时建议用一张 `VIEW` 常量表集中维护，再 `app.gui.registerBatch(VIEW)` 一次性登记。
> - `app.gui.back()` 关闭当前栈顶视图，`app.gui.closeLayer(GuiLayer.Popup)` 关闭整层。

### 定时器

```ts
const clock = app.timer.shared;

clock.delay(500, () => console.log('500ms later'), this);
clock.loop(0, 1000, (count) => console.log('tick', count), this);
clock.everyFrame((dt) => console.log(dt), this);

app.timer.pause(); // 暂停所有时钟
app.timer.run(); // 恢复
```

定时器挂载后会自动跟随 `Director.EVENT_BEFORE_UPDATE` 驱动。

### 对象池

```ts
const bullets = app.pool.acquire<Bullet>('bullet', {
  factory: () => new Bullet(),
  capacity: 20,
  preload: 5,
});

const bullet = bullets.get();
bullets.recycle(bullet);
```

### 多语言

```ts
app.i18n.get('zh')?.addBatch([['welcome', '欢迎，{0}！']]);

app.i18n.language = 'zh';
console.log(app.i18n.translate('welcome', 'hujo'));
```

### 音频

```ts
const click = 'resources@audio/click#audio';

app.sound.register({ uri: click, type: 'effect' });
// 资产加载失败时 reject，调用方需 catch
await app.sound.play(click);

app.sound.effectMuted = true;
```

### 敏感词

```ts
app.auditor.injectSensitiveWords(['敏感词']);
app.auditor.test('包含敏感词的文本'); // true
app.auditor.replace('敏 感 词', '*'); // 干扰字符一并替换
```

---

## 工具库（skill）

`kernel/skill/` 提供无状态工具函数，按文件分类：

| 文件       | 内容                                         |
| ---------- | -------------------------------------------- |
| `base64`   | Base64 编解码                                |
| `color`    | Hex / RGB / RGBA 转换                        |
| `datetime` | 时间获取、格式化、节流、防抖                 |
| `dict`     | 对象合并、克隆、遍历、冻结、属性操作         |
| `digit`    | 数值判断、范围、精度、距离、贝塞尔、圆碰撞   |
| `env`      | OS / 平台 / 浏览器 / 网络 / 语言 / 特性检测  |
| `filter`   | 节点滤镜、灰度                               |
| `grapheme` | 字素（grapheme）长度、切分、截断             |
| `invoker`  | 快捷调用                                     |
| `json`     | 安全 JSON 编解码                             |
| `kindof`   | 类型判断、URL 协议判断                       |
| `layout`   | 横向 / 纵向 / 流式 / 网格布局                |
| `list`     | 数组去重、分组、排序、切分、管道             |
| `literal`  | 字符串格式化、截断、大小写、哈希、千分位     |
| `lzstring` | LZ 字符串压缩                                |
| `md5`      | MD5                                          |
| `might`    | `RunSync` / `RunAsync` 安全调用              |
| `nood`     | 节点属性读取、按钮点击/按压绑定、状态化组件  |
| `regexp`   | 手机、邮箱、身份证、银行卡、车牌等校验与脱敏 |
| `watch`    | 对象属性监听、映射同步                       |
| `web`      | Query / Hash / URL 编解码                    |

`kernel/cord/` 提供有状态的基础设施：

| 文件                                 | 内容                          |
| ------------------------------------ | ----------------------------- |
| `action`                             | 幂等异步动作 `Action`         |
| `linked-list` / `doubly-linked-list` | 单 / 双链表                   |
| `lru`                                | LRU 缓存                      |
| `pairs`                              | 轻量键值对容器                |
| `prng` / `rnd`                       | 可复现伪随机 / 随机工具       |
| `xor`                                | XOR 编解码                    |
| `stack`                              | 栈                            |
| `trigger`                            | `Trigger` / `Triggers` 触发器 |

> `kernel/index.ts` 汇总导出了主要模块；`cargo/util`、`cargo/parser/*` 等内部工具未包含在汇总导出中，需要按路径直接引用。

---

## 开发说明

```bash
npm install
npx -p typescript tsc --noEmit
```

- 无独立构建产物，源码由 Cocos Creator 编译。
- `tsconfig.json` 面向编辑器类型（`@cocos/creator-types`），开启 `strict`、`noImplicitOverride`。
- `.meta` 文件由 Cocos Creator 生成，已加入 `.gitignore`。
- `muscle/` 提供游戏层基类：`Muscle` 基类与 `virtual/` 下的虚拟列表、树、表格（`list-view`、`tree-view`、`table-view` 等）。

### 项目状态

- 版本 `1.0.0`，API 仍可能调整。
- 当前没有单元测试与自动化构建流程。
- GUI 依赖链较长，接入时请确保依赖结点全部注册。
- `Spider` 依赖 Cocos 调试面板实例（编辑器/预览环境注入到全局 `spider`），原生构建无此实例时自动降级。
- `Launcher` 遵循单场景架构：`scene / root / mnt / canvas / cameraUi / stage` 只在首个场景启动时装配一次。

---

## License

[MIT](./LICENSE) © 2026 archer0423

- 仓库：<https://github.com/archer0423/hujo>
- 问题反馈：<https://github.com/archer0423/hujo/issues>
