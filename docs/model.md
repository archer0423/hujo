# Model — 数据模型结点

## 设计思路

### 定位

Model 是 hujo 的数据层注册中心，管理两类模型构造器：**DTO**（Data Transfer Object，数据模型，承载协议数据与属性监听）和 **VO**（View Object，视图模型，承载界面侧的数据加工逻辑）。结点本身不持有业务数据——它只负责"注册类 → 按标识取实例"，实例的创建、初始化、单例缓存都在 `dto()` / `vo()` 调用时惰性发生。

### 核心抽象

```mermaid
classDiagram
    class Model {
        -__dto: Map~number, Constructor~
        -__vo: Map~string, Constructor~
        -__dtoSolo: Map~number, DTO~
        -__voSolo: Map~string, VO~
        +register(o)
        +registerBatch(items)
        +vo(trait, solo) V
        +dto(trait, solo) D
    }
    class DTO {
        <<abstract>>
        +trait* number
        +sync(data)* void
        +mtype 'dto'
        +initialize()
        +reset()
        +on(property, listener, once)
        +off(property, listener)
        +offProperty(property)
        +offAll()
        #_isPropertyDirty(property) boolean
        #_setPropertyDirty(property, dirty)
        #_watch(property, once)
        #_notify(property, newV, oldV)
    }
    class VO {
        <<abstract>>
        +trait* string
        +mtype 'vo'
        +initialize()
        +reset()
    }
    Model o-- DTO : __dto / __dtoSolo
    Model o-- VO : __vo / __voSolo
    VO ..> DTO : 一对多消费
```

- **DTO** — 以 `number`（协议号/消息号）为标识。自带属性监听器表（`__listeners`）、一次性监听映射（`__onceMappings`）和脏标记（`__dirtyFlags`）三个内部容器；子类实现 `sync(data)` 接收服务器数据，通过 `_notify` 派发属性变化。
- **VO** — 以 `string` 为标识，只有 `trait` / `initialize` / `reset` 骨架，不含监听与脏标记。注释明确 *VO 与 DTO 是一对多的关系*：一份 DTO 数据可被多个 VO（首页、弹窗、红点等）各自加工成视图形态。
- **Model** — 结点入口。`attach` 时把 `options.models` 里的构造器批量登记，运行期通过 `dto()` / `vo()` 取实例。

### 注册判别与存储

`register` 读取构造器原型上的 `mtype` 决定归属：`'vo'` → `__vo`（键为 `prototype.trait`），`'dto'` → `__dto`。两个 Map 键空间独立，DTO 的数字 trait 与 VO 的字符串 trait 互不冲突。DTO/VO 各有一张 solo 缓存表，仅当 `vo()` / `dto()` 传入 `solo: true` 时写入。

### 数据流

```mermaid
flowchart LR
    subgraph 注册
        OPT["options.models"] --> RB["registerBatch()"]
        RB --> REG["register(o)\n按 prototype.mtype 分流"]
        REG --> VO_MAP["__vo: Map&lt;string, Ctor&gt;"]
        REG --> DTO_MAP["__dto: Map&lt;number, Ctor&gt;"]
    end

    subgraph 取用
        CALL["vo(trait) / dto(trait)"] --> CHK{"solo 且\n缓存存在?"}
        CHK -- 是 --> HIT["返回缓存实例"]
        CHK -- 否 --> NEW["new ctor() + initialize()"]
        NEW --> CACHE["solo 时写入\n__voSolo / __dtoSolo"]
        CACHE --> RET["返回实例"]
    end

    subgraph DTO 内部
        SRV["服务器数据"] --> SYNC["dto.sync(data)\n子类落字段"]
        SYNC --> NOTIFY["_notify(property, newV, oldV)"]
        NOTIFY --> LIS["on() 注册的监听器\nRunSync 同步执行"]
        SYNC --> DIRTY["_setPropertyDirty\n脏标记待上报"]
    end
```

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Attached: link(options)\nattach()\nregisterBatch(options.models)\noptions 冻结
    Attached --> Attached: vo()/dto()\n惰性创建实例\nsolo 实例入缓存
    Attached --> Attached: register()/registerBatch()\n运行期补注册
    Attached --> Detached: detach()\n清空 __dto/__vo\n清空 __dtoSolo/__voSolo
    Detached --> Attached: 再次 attach()\n重注册 options.models\nsolo 缓存已清空、实例重建
```

`attach` / `detach` 继承自 `Knot` 的 `Action` 机制，天然幂等：重复调用返回同一次执行的结果。`attach` 成功后 `options` 被 `Object.freeze` 定型。

### 关键决策

- **惰性实例化** — 注册的只是类，实例在首次 `dto()` / `vo()` 时才创建并调用 `initialize()`。未用到的模型零开销；solo 单例因此也是"首次索取时才建"。
- **solo 默认关闭** — `solo: false`（默认）每次返回新实例，隔离性好；`solo: true` 返回共享单例，适合全局唯一状态（如玩家数据、当前货币）。默认值偏向安全：忘传 `solo` 最多多建对象，不会误共享可变状态。
- **监听绑定在 DTO 而非 Model** — Model 不提供事件派发；属性级监听随 DTO 实例走。solo 实例才适合挂监听（非 solo 实例每次新建，监听器会随实例一起被丢弃）。
- **脏标记手工管理** — `_setPropertyDirty` / `_isPropertyDirty` 不自动触发，由子类在 `sync` / setter 里显式打标，便于把"用户主动修改"与"服务器同步"区分开（前者需要回传服务器）。
- **mtype 原型探测** — 不用 `instanceof` 判别，而读 `prototype.mtype`，因此子类继承 DTO/VO 后无需任何额外登记信息；代价是 `mtype` 被改写的类会被静默忽略（见注意事项）。

### 依赖关系

`Model` 无依赖（`deps: []`），仅依赖 `Knot` 基类与 `journal` 日志；`DTO` 依赖 `skill/dict` 的 `ClearProperties` 与 `skill/might` 的 `RunSync`。DTO 与 VO 之间的"一对多"是约定关系，框架不做关联——由 VO 子类自己持有或查找 DTO 实例。

## 使用手册

### 注册

注册发生在两个时机：结点配置里声明（`attach` 时批量生效），或运行期手动补注册。

```ts
import { app } from '@hujo/index';
import { PlayerDTO, BagDTO, HomeVO, ShopVO } from './models';

// 方式一：配置声明，attach 时自动 registerBatch
app.model.link({
  models: [PlayerDTO, BagDTO, HomeVO, ShopVO],
});

// 方式二：运行期补注册（重复注册只警告、不覆盖）
app.model.register(HomeVO);
app.model.registerBatch([BagDTO, ShopVO]);
```

### 定义 DTO

```ts
import { DTO } from '@hujo/index';

export class PlayerDTO extends DTO<{ gold: number; level: number }> {
  public gold: number = 0;
  public level: number = 1;

  /** 消息号标识 */
  public get trait(): number {
    return 1001;
  }

  /** 接收服务器数据：落字段 + 打脏标记 + 通知监听 */
  public sync(data: { gold: number; level: number }): void {
    if (data.gold !== this.gold) {
      const old = this.gold;
      this.gold = data.gold;
      this._setPropertyDirty('gold');
      this._notify('gold', this.gold, old);
    }
    if (data.level !== this.level) {
      const old = this.level;
      this.level = data.level;
      this._setPropertyDirty('level');
      this._notify('level', this.level, old);
    }
  }

  public initialize() {
    // 首次实例化时的钩子（solo 只调用一次）
  }

  public reset() {
    this.gold = 0;
    this.level = 1;
    // super.reset() 会清空监听器与脏标记，按需调用
  }
}
```

### 定义 VO

```ts
import { VO } from '@hujo/index';

export class HomeVO extends VO {
  public get trait(): string {
    return 'home';
  }

  public initialize() {
    // 打开首页时从 DTO 取数、加工成视图形态
  }

  public reset() {
    // 关闭首页时清理
  }
}
```

### 取用

```ts
import { app } from '@hujo/index';

// solo：全局唯一，首次创建并缓存，之后复用
const player = app.model.dto<PlayerDTO>(1001, true);
player.on('gold', (newV, oldV) => {
  console.log(`gold: ${oldV} -> ${newV}`);
});
player.sync({ gold: 99, level: 3 }); // 触发监听

// 非 solo：每次新实例
const shop = app.model.vo<ShopVO>('shop');

// 未注册直接抛出（抛的是字符串）
try {
  app.model.vo('not-exist');
} catch (msg) {
  app.logger.warn(msg); // '视图模型未注册 >>> not-exist'
}
```

### 脏字段上报

```ts
if (player._isPropertyDirty('gold')) {
  net.send(1001, { gold: player.gold }); // 用户主动修改，回传服务器
  player._setPropertyDirty('gold', false);
}
```

### API 一览

| 成员 | 签名 | 说明 |
|------|------|------|
| `trait` | `get trait(): string` | 固定 `'model'`，同时是日志名 |
| `register` | `(o: Constructor<DTO> \| Constructor<VO>): void` | 按 `prototype.mtype` 注册；已存在时仅警告 |
| `registerBatch` | `(items: Array<Constructor<DTO> \| Constructor<VO>>): void` | 逐个调用 `register` |
| `vo` | `<V extends VO>(trait: string, solo = false): V` | 取视图模型；未注册抛字符串；solo 缓存单例 |
| `dto` | `<D extends DTO>(trait: number, solo = false): D` | 取数据模型；语义同 `vo`，键为数字 |
| `attach` / `detach` | 继承 `Knot` | attach 时批量注册 `options.models`；detach 清空四张表 |

### 配置项

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `models` | `(Constructor<DTO> \| Constructor<VO>)[]` | 否 | attach 时批量注册的模型构造器列表 |
| （继承 `KnotOptions`） | — | — | 基类无额外字段 |

### 典型场景

- **服务器数据落地** — 网络层收到协议号 1001 的数据后，`app.model.dto<PlayerDTO>(1001, true).sync(data)`；UI 各处通过 `on('gold', …)` 响应变化，无需层层转发事件。
- **多视图消费同一份数据** — 玩家 DTO（solo）被 `HomeVO`、`BagVO`、`AvatarVO` 等多个 VO 各自 `initialize()` 时读取加工，实现"一份 DTO、多个视图形态"。
- **弹窗临时数据** — 非 solo 的 `dto()` / `vo()` 每次给新实例，用完即弃，天然避免状态残留。
- **增量同步** — `sync` 中只对变化的字段 `_setPropertyDirty`，心跳或退后台时收集脏字段打包回传服务器。

## 注意事项

- **mtype 会被静默吞掉** — `register` 只认 `prototype.mtype === 'vo' | 'dto'`，两者都不是时无任何日志、直接忽略。子类不要覆盖 `mtype`（包括给字段赋值同名属性遮蔽 getter）。
- **重复注册不覆盖** — 已存在的 trait 只 `logger.warn`，先注册的类保留。两处模块注册同名/同号模型时，实际生效的是先 attach 的那个，且很难被发现。
- **未注册抛的是字符串不是 Error** — `throw \`视图模型未注册 >>> ${trait}\``，`catch (e)` 里 `e instanceof Error` 为 false，栈信息缺失；排查时看控制台里有没有这条字符串。
- **`on()` 对不存在的属性静默失效** — 注册前提是 `typeof this[property] !== 'undefined'`。字段没有初始化（构造器或字段初始化器里没赋值）时，`on` 什么都不做且无警告；监听器永远不触发。`undefined` 初值同样会被拒。
- **监听器靠引用移除** — `off` 基于 `Set.delete`，必须传同一个函数引用；`on('gold', () => {})` 之后 `off('gold', () => {})` 移除不掉（不同引用）。需要移除的监听请先存引用。
- **监听器同步执行** — `_notify` 内用 `RunSync` 逐个调用，监听器里的异常会影响后续监听器；监听器内不要再同步修改同模型属性（递归触发 `_notify`）。
- **`once` 监听器触发即删** — 从 `Set` 中边遍历边删（迭代器语义安全），但同一属性上多个 once 监听器都会各自触发一次后全部移除。
- **`reset()` 清空监听器与脏标记** — solo 实例调用 `reset()` 后所有 `on()` 注册的监听全部失效，需要重新挂；`_watch` 注册的内部便捷监听也随之消失。
- **solo 缓存随 detach 清空** — `detach()` 清空四张 Map；外部持有的旧 solo 引用仍在但已"失联"（新的 solo 调用会重建实例），跨 detach 持有引用会造成双实例状态分裂。
- **非 solo 每次新建** — `vo()` / `dto()` 默认 `new` + `initialize()`；在 `update` 等高频路径里不加 `solo: true` 会每帧造对象。
- **attach 后 options 冻结** — `attach()` 成功后 `options` 被 `Object.freeze`，不能往 `options.models` 里 push 补注册，运行期请用 `register`。
- **DTO 与 VO 的 trait 空间独立** — 数字给 DTO（消息号），字符串给 VO；`dto(1001)` 与 `vo('1001')` 是两个模型。数字字符串混用不会报错，但查错表时容易看花。
- **attach 幂等但实例不幂等** — `attach()` / `detach()` 重复调用返回既有 `Action` 结果；但 detach→attach 后所有实例都已重建，任何缓存的模型引用都需要重新 `dto()` / `vo()` 获取。
