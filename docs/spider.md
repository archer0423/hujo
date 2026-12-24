# Spider — 数据监视器结点

## 设计思路

### 定位

Spider 是 hujo 的运行时数据面板结点，将字段（静态值、定时刷新值、手动管理值）投递到 Cocos 调试面板上显示。它不负责面板本身的渲染——面板实例由编辑器/预览环境注入全局 `spider` 脚本，Spider 只做**字段注册、刷新调度与资源清理**；原生构建没有该实例时整体自动降级为 no-op。

### 核心抽象

```
Spider (Knot)
  └── __container: Map<trait, SpiderFieldMeta>
        ├── { }                          静态字段：无元数据
        ├── { timer }                    动态字段：setInterval 定时器 id
        └── { manual: SpiderManualField } 手动字段：init/destroy/output 描述
```

- **Spider** — 结点入口，持有字段容器；所有 `add/remove/clear` 都围绕这一张 Map 展开，面板侧只通过 `CCSpider` 接口被驱动
- **SpiderFieldMeta** — 字段生命周期元数据：清理所需的一切由能力侧自行登记，不依赖 Inspector 内部存储
- **CCSpider** — 面板的最小接口契约（`get/add/update/remove/clear/show/hide`）

### 三种字段

| 类型 | 判别键 | 行为 |
|------|--------|------|
| 静态 | `value` | 一次性 `spider.add(trait, value)`，之后不再刷新 |
| 动态 | `interval` + `output` | 立即取一次值，再以 `interval` 毫秒为周期 `setInterval` 刷新 |
| 手动 | `init` + `destroy` + `output` | `init()` 建立状态 → 取一次 `output()` 显示，刷新由调用方手动控制；移除时调 `destroy()` |

### 数据流与生命周期

```mermaid
flowchart TD
    A["add(field)"] --> B{"available?\n浏览器 + spider 实例"}
    B -- 否 --> W["warn 后忽略"]
    B -- 是 --> C{"interval 校验\n正数、有限"}
    C -- 失败 --> E["error 后拒绝"]
    C -- 通过 --> D["remove(同名旧字段)\n清定时器/调 destroy"]
    D --> F{"判别（顺序契约）\n静态(value) → 动态(interval+output)\n→ 手动(init+destroy+output)"}
    F -- 静态 --> S1["登记空元数据\nspider.add(trait, value)"]
    F -- 动态 --> S2["RunSync(output) 首取\n失败即拒绝"]
    S2 --> S3["setInterval 周期刷新\n更新失败 → 自动 remove"]
    F -- 手动 --> S4["RunSync(init) → RunSync(output)\n任一失败即拒绝"]
    S4 --> S5["登记 manual\nspider.add(trait, 首值)"]
    S3 --> R["remove(trait)"]
    S1 --> R
    S5 --> R
    R --> R1["clearInterval / RunSync(destroy)\n删除容器条目"]
    R1 --> R2["RunSync(spider.remove)\n面板侧移除"]
```

```mermaid
stateDiagram-v2
    [*] --> Detached: new Spider()
    Detached --> Attached: link({ spider }) + attach()\n_attach 为空操作，options 冻结
    Attached --> Attached: add / remove / clear / show / hide
    Attached --> Detached: detach()\n内部 clear() 清空全部字段
```

### 关键决策

- **可用性守卫只在添加侧**：`available = MISC.BROWSER && !!options.spider`。`add` 在不可用时告警并忽略（Spider 脚本注入晚于建字段是常见时序，字段会无声丢失，至少告警一次以供追溯）；而 `remove`/`clear` **不受守卫**——容器清理是插件内部状态，spider 消失时也必须完成，否则动态字段定时器泄漏且每拍重抛。
- **同名先清理**：`add` 总是先 `remove(trait)` 再登记，旧的定时器/手动字段资源不会因覆盖而泄漏。
- **回调全部 RunSync 隔离**：动态字段每拍的 `output`、面板调用、手动字段 `init/destroy` 都经 `RunSync` 包裹，异常被捕获转为日志而不是打断刷新循环。
- **失败自动收敛**：动态字段周期更新失败（包括 spider 实例消失导致的 ReferenceError）→ 自动 `remove`，避免定时器以原频率持续重抛刷屏；手动字段 `init` 或首次 `output` 失败 → 直接拒绝添加。
- **判别顺序契约**：静态(value) → 动态(interval+output) → 手动(init+destroy+output)。字段对象不得携带其它分支的特有键，否则按靠前分支处理；三分支全不命中（如手动字段缺 `destroy`）则拒绝并告警。
- **interval 前置校验**：`0`/负数/`NaN` 均会触发浏览器最小间隔高频刷新，非法值拒绝添加且不清理既有同名字段。
- **_attach 为空、_detach 即清空**：连接无事可做（面板是外部注入的），断开则 `clear()` 收敛全部资源；`attach` 成功后 `options` 被 `Object.freeze` 定型。

### 依赖关系

Spider 无结点依赖（`deps` 为空）。唯一外部依赖是运行环境中的 `CCSpider` 实例，通过配置项注入；README 注明其依赖 Cocos 调试面板实例（编辑器/预览环境注入到全局 `spider`），原生构建自动降级。

---

## 使用手册

### 注册

```ts
import { Spider, ioc } from '@hujo/index';

// CCSpider 接口；预览/编辑器环境由 Cocos 调试面板注入全局 spider 脚本
ioc.register(Spider, { spider: window.spider as CCSpider });
```

之后由框架统一 `link` + `attach`；`attach` 是空操作，立即成功。

### 核心 API

#### add — 添加字段

```ts
import { Spider, ioc } from '@hujo/index';

const spider = ioc.resolve(Spider);

// 静态字段：一次性显示
spider.add({ trait: '版本', value: '1.2.3' });

// 动态字段：每 500ms 刷新 FPS
spider.add({
  trait: 'FPS',
  interval: 500,
  output: () => game.frameRate.toString(),
});

// 手动字段：init/destroy 管理状态，刷新时机自己控制
spider.add({
  trait: '实体数',
  output: () => String(entityCount),
  init: () => { event.on('entity-changed', refresh); },
  destroy: () => { event.off('entity-changed', refresh); },
});
```

同名重复 `add` 会先移除旧字段再登记新字段。

#### remove / clear — 移除字段

```ts
spider.remove('FPS');  // 清定时器（或调 destroy）+ 面板移除
spider.clear();        // 移除 Spider 所持的全部字段
```

两者不受可用性守卫：即使 spider 实例已消失，容器清理与定时器回收仍会执行。

#### show / hide — 面板显隐

```ts
spider.show();  // available 时转发给面板
spider.hide();
```

### 配置项

| 项 | 类型 | 必填 | 说明 |
|----|------|------|------|
| `spider` | `CCSpider` | 是 | Cocos 调试面板实例，实现 `get/add/update/remove/clear/show/hide` |

字段配置（`SpiderFields` 三分支）：

| 项 | 适用类型 | 类型 | 说明 |
|----|----------|------|------|
| `trait` | 全部 | `string` | 字段名称（同名互斥） |
| `value` | 静态 | `string` | 一次性显示的值 |
| `interval` | 动态 | `number` | 刷新间隔（毫秒），必须为正数且有限 |
| `output` | 动态/手动 | `() => string` | 取值函数 |
| `init` | 手动 | `() => void` | 添加时调用一次，建立 output 依赖的状态 |
| `destroy` | 手动 | `() => void` | 移除时调用，释放 init 建立的资源 |

### 典型场景

**调试面板展示运行指标**（仅开发期生效，原生构建自动降级为无操作）：

```ts
import { Spider, ioc } from '@hujo/index';

const spider = ioc.resolve(Spider);
const debug = !native.build;

if (debug) {
  spider.add({ trait: '构建版本', value: launcher.version });
  spider.add({
    trait: 'Draw Call',
    interval: 1000,
    output: () => String(cc.director.root.device.numDrawCalls),
  });
  spider.show();
}
```

场景卸载时统一 `spider.clear()`，或依赖框架在 `detach()` 时自动清空。

---

## 注意事项

- **仅在浏览器环境生效**：`available` 要求 `MISC.BROWSER` 且配置了 `spider` 实例；原生构建/未注入面板时 `add` 只会告警，字段不会出现。
- **脚本注入时序**：Spider 面板脚本可能晚于业务代码执行；在此之前 `add` 的字段被忽略（有 warn 日志），面板就绪后需重新添加。
- **字段对象不要混用分支键**：判别按 静态 → 动态 → 手动 顺序，字段带上多余键会被归入靠前分支；手动字段缺 `init`/`destroy` 任一键会被识别失败并拒绝添加。
- **`interval` 必须为正数**：`0`、负数、`NaN` 会被拒绝（浏览器会将非法间隔钳到最小间隔造成高频刷新），且拒绝时不清理既有同名字段。
- **动态字段的 `output` 每拍都会执行**：保持其轻量、无副作用；单次抛错只记日志，连续失败（如面板消失）会触发自动移除。
- **手动字段的 `output` 不会自动刷新**：需要业务方自行调用面板 `update` 或重复 `add` 同名字段来更新显示。
- **同名覆盖语义**：`add` 同名字段会先移除旧字段，手动字段的 `destroy` 会随之被调用；不要依赖同名字段的连续状态。
- **`options` 在 `attach` 后冻结**：面板实例必须在 `link` 时就位，attach 后不可更换。
- **`detach` 会清空全部字段**：结点断开后所有已注册字段（含定时器与手动状态）不复存在，重新 attach 需重新 `add`。
