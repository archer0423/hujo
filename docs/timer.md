# Timer — 定时器结点

## 设计思路

### 定位

Timer 是 hujo 的统一时间调度层，负责把「延迟 N 秒执行」「每帧执行」「重复 N 次」「按频率触发」这类时间语义从业务代码中剥离。它基于 Cocos 的 `Director.EVENT_BEFORE_UPDATE` 驱动，所有时间都是**游戏时间**（`game.deltaTime`，受 timeScale 影响的业务帧时间），而非墙钟时间。业务侧只需注册回调，无需自行维护累积时间、暂停恢复、倒计时补帧等细节。

### 核心抽象

```
Timer (Knot, trait='timer')
  ├── __running: boolean                总开关（暂停整个结点）
  └── __clocks: Map<string, Clock>      按名称隔离的时钟（如 'shared'、'inspector'）
        ├── __speed: number             时间流速（0~∞，默认 1）
        ├── __running: boolean          时钟级停摆开关
        └── __alarms: Map<number, Alarm> 闹钟表（cid → Alarm）
              ├── delay / interval / total / count   计次参数
              ├── accumulated / rest / started       累积与残留时间
              └── 4 类监听器 Map                      计帧 / 计次 / 计频 / 完成
```

- **Timer** — 结点入口，只有它参与 IoC 与生命周期；按名称 `acquire` 时钟，幂等创建。
- **Clock** — 独立的时间域：自己的速度（慢动作）、自己的暂停开关、自己的闹钟集合。不同时钟互不干扰，例如 UI 动画用 `shared`，调试面板用 `inspector`（前者可被减速而后者恒速）。
- **Alarm** — 最小调度单元：`delay`（延迟）→ 按 `interval` 计次直到 `total`（`total = 0` 表示无限）。四类监听器各自独立订阅同一枚闹钟。

### 生命周期与数据流

```mermaid
stateDiagram-v2
    [*] --> 等待延迟: new Alarm(delay, interval, total)
    等待延迟 --> 计次中: accumulated ≥ delay\n仅超量部分记入 rest
    计次中 --> 计次中: rest ≥ interval\ncount++ → 计频/计次回调
    计次中 --> 完成: count ≥ total（total > 0）\n触发完成回调
    计次中 --> 等待延迟: reset()\n恢复初始参数
    完成 --> [*]: tick 末尾从时钟移除
    等待延迟 --> 等待延迟: dt=0 / 时钟暂停 / 结点暂停\n累积量不推进
```

```mermaid
flowchart LR
    U["Director.EVENT_BEFORE_UPDATE"] --> D["Timer.__drive\nguard: __running"]
    D --> T1["game.deltaTime"]
    T1 --> T2["Timer.__tick\n快照时钟列表"]
    T2 --> C["Clock.tick(dt)"]
    C --> S{"speed > 0\n且 running?"}
    S -- 是 --> A["step = speed × dt\n快照闹钟列表"]
    S -- 否 --> X["本帧跳过"]
    A --> E["Alarm.step(step)"]
    E --> F["计帧监听器(dt)"]
    E --> W{"rest ≥ interval?"}
    W -- 是 --> L["count++\n计频 → 计次 → 完成判定"]
    W -- 否 --> E2["下一帧"]
    L --> R{"alarm.done?"}
    R -- 是 --> RM["从 __alarms 移除"]
    R -- 否 --> E2
```

### 关键决策

- **监听器以「处方」（函数引用）为键**：`Map<process, [ambient, once]>`，同一处方重复注册即覆盖，天然注册幂等；`once` 的移除先校验 `listeners.has(process)`，防止回调内自行注销导致 Map 迭代异常。
- **单帧计次预算 `MAX_STEPS = 32`**：大时间片（切后台回来）不会把欠账的几十次回调在同帧补齐造成风暴；预算耗尽仍有欠账时直接丢弃 `rest`，防止后续帧持续饱和。
- **延迟与计次精确分离**：`__started` 标记保证 crossing 帧（同一帧内跨越 delay 与 interval）只把 `accumulated - delay` 的超量部分记入计次，延迟时长绝不稀释第一个间隔。
- **快照迭代**：Timer 驱动时钟、Clock 驱动闹钟都先 `[...map.values()]` 快照，回调内新建的闹钟/时钟下一帧才参与步进；同时每步校验 `__alarms.has(cid)`，监听器内已移除的闹钟不再步进。
- **非法输入静默防御**：`dt` 非 `Number.isFinite` 或小于 0 直接拒绝；`interval` 非法（0/负/NaN）时回退为当前时间片；`speed` 非有限负数被忽略——所有路径都杜绝 NaN 污染与死循环。
- **回调异常不扩散**：所有监听器经 `RunSync` 执行，异常记入 `journal`（`timer` 频道）后继续跑其余监听器，单个回调不会炸掉整帧调度。
- **done 自动回收**：闹钟完成后由 Clock 在 tick 中自动 `delete`，无需手动清理；`Timer.clear()` 清空所有时钟后重置 `Alarm.ResetCounter()`，避免长期运行的 cid 无界增长。

### 依赖关系

- 继承 `Knot<TimerOptions>`（`TimerOptions` 为空配置），无业务依赖，`deps` 为空。
- 运行时依赖 Cocos 的 `director`（挂接 `EVENT_BEFORE_UPDATE`）与 `game.deltaTime`。
- 依赖内部设施：`journal`（日志）、`RunSync`（安全调用，来自 `skill/might`）。

## 使用手册

### 注册方式

```ts
import { ioc } from '@hujo/index';
import { Timer } from '@hujo/index';

ioc.register(Timer, {}); // options 为空对象

class App {
  declare timer: Timer;
}

// bootstrap 中：
const app = new App();
await ioc.attach(app as unknown as Record<string, Knot>);
// 此后 app.timer 可用；detach 时自动 off 驱动事件
```

### 核心 API

**Timer（结点级）**

| API | 说明 |
| --- | --- |
| `acquire(name: string): Clock` | 取时钟，不存在则创建；内置语义通道 `shared` / `inspector` |
| `remove(name)` / `has(name)` | 删除（先 stop）/ 查询时钟 |
| `clear()` | 清空全部时钟并重置 Alarm 编号计数器 |
| `pause()` / `run()` / `running` | 结点总开关：暂停后所有时钟本帧起停摆（不改变时钟内部状态） |
| `size` / `stats` | 时钟数量 / `ClockStats[]`（trait、size、speed），用于调试面板 |

**Clock（时钟级）**

| API | 说明 |
| --- | --- |
| `speed` | 时间流速，可读写；非有限或负值被忽略；`0` 即冻结本时钟 |
| `pause()` / `run()` / `running` | 时钟级停摆 |
| `delay(delay, process, ambient): cid` | 延迟闹钟：delay 秒后执行一次 |
| `nextFrame(process, ambient): cid` | 下一帧执行一次（delay=0, interval=0, total=1） |
| `repeat(delay, interval, total, process, ambient): cid` | 重复 total 次，回调 `(count, total)` |
| `loop(delay, interval, process, ambient): cid` | 永久重复（total=0） |
| `everyFrame(process, ambient): cid` | 每帧执行，回调 `(dt)` |
| `everyFrequency(interval, process, ambient): cid` | 每 interval 秒一次，回调 `(frequency=step)` |
| `everySecond(process, ambient): cid` | 每秒一次，回调 `(count, total)` |
| `reset()` | 时钟内全部闹钟恢复初始参数并暂停时钟 |
| `stop()` | 暂停并清空全部闹钟 |
| `remove(cid)` | 按 cid 精确移除一枚闹钟 |
| `tick(dt)` | 手动步进（一般无需调用，Timer 自动驱动） |

**Alarm（闹钟级，可细粒度订阅）**

| API | 说明 |
| --- | --- |
| `cid` / `done` | 编号 / 是否已完成 |
| `addFrameListener(fn, ambient, once)` | 每帧回调 `(dt)`；延迟期内不触发 |
| `addCountListener(fn, ambient, once)` | 每次计次回调 `(count, total)` |
| `addFrequencyListener(fn, ambient, once)` | 每次计频回调 `(frequency)` |
| `addDoneListener(fn, ambient, once)` | 完成回调 |
| `reset()` | 恢复初始配置并重新计时（监听器保留） |
| `step(dt)` | 手动步进（一般无需调用） |

### 典型场景

```ts
import { Clock, Timer } from '@hujo/index';

// 1. 延迟 3 秒后弹结算面板
const timer = app.timer;
const shared = timer.acquire('shared');
shared.delay(3, () => showResult(), this);

// 2. 下一帧再销毁节点（规避同帧移除冲突）
const cid = shared.nextFrame(() => node.destroy(), this);

// 3. 倒计时：延迟 0.5s 后每 1s 一次共 60 次
shared.repeat(0.5, 1, 60, (count, total) => {
  label.string = `${total - count}`;
}, this);

// 4. 永久刷新 + 可停止
const cd = shared.loop(0, 0.1, (count) => updateBar(count * 0.1), this);
// 不需要时：shared.remove(cd);

// 5. 每帧移动 / 每秒心跳
shared.everyFrame((dt) => { node.x += speed * dt; }, this);
shared.everySecond((count) => heartBeat(count), this);

// 6. 慢动作：战斗时钟 0.3 倍速，UI 时钟不受影响
const battle = timer.acquire('battle');
battle.speed = 0.3;
battle.delay(0.9, () => hitStopOver(), this); // 感知上仍是 0.3s
timer.acquire('shared').speed = 1;

// 7. 弹性暂停：切后台只停游戏时钟
timer.pause();              // 全停
timer.run();                // 恢复（时钟内部 running 状态不变）
battle.pause();             // 只停 battle 时钟
battle.reset();             // 全部闹钟重置回初始参数并暂停

// 8. 自驱闹钟：Clock 的便捷方法只返回 cid，不暴露 Alarm 实例；
//    需要对同一枚闹钟叠加多种监听（dt + 进度 + 完成）时，直接持有 Alarm 并自行步进
import { Alarm } from '@hujo/index';

const alarm = new Alarm(0.5, 1, 3); // 延迟 0.5s，每 1s 一次，共 3 次
alarm.addFrameListener((dt) => drawPreview(dt), this, false);
alarm.addCountListener((count, total) => spawnWave(count, total), this, false);
alarm.addDoneListener(() => cleanup(), this, true);
// 接入帧驱动（例如挂在某组件 update 中）：
shared.everyFrame((dt) => alarm.step(dt), this);
```

> 注：Clock 的便捷方法内部都是 `__add(delay, interval, total)` + 单一监听器 + 返回 cid；自驱 `Alarm` 不受任何时钟的速度/暂停管理，生命周期由调用方负责（用完 `remove(cid)` 的方式不存在，需自行丢弃引用）。

## 注意事项

- **时间都是游戏时间**：`game.deltaTime` 受引擎 timeScale、暂停影响；需要真实墙钟请用 `Date.now()`，勿依赖本结点。
- **`delay`/`interval`/`total` 在 Alarm 内基本只读**：`reset()` 恢复的是构造时的初始参数；需要"改时间"的闹钟应 `remove` 后重建。
- **`speed = 0` 与 `pause()` 等价但不相同**：`speed` 是时间流速缩放，`pause()` 是开关；`reset()` 会顺带 `pause()` 时钟，恢复时记得 `run()`。
- **`Timer.pause()` 不影响时钟内部状态**：恢复 `run()` 后，原本 `running=false` 的时钟依然停摆。
- **切后台补帧有上限**：单帧最多补 `MAX_STEPS = 32` 次，超出部分的 `rest` 会被丢弃；不要依赖"后台多久就回调多少次"的语义。
- **监听器以函数引用为键**：匿名箭头函数重复注册不会幂等覆盖（每次都是新引用），需要覆盖语义请持有同一个函数引用。
- **回调内可安全增删闹钟**：Timer/Clock 都用快照迭代且校验存活，本帧内新建的闹钟下一帧才开始步进；监听器内 `remove` 自己也安全。
- **回调异常被吞并记日志**：`RunSync` 捕获后写入 `journal`（`timer` 频道），不会中断同帧其他监听器，但也不会重试；调试时注意查日志。
- **`everySecond` 回调签名是 `(count, total)`**：其中 `total` 恒为 0（无限闹钟），不要把它当总次数用。
- **闹钟完成即自动移除**：`done` 的闹钟在当帧 tick 末尾被 Clock 删除，其 `cid` 之后 `remove` 是无效操作；`Alarm.ResetCounter` 只应在 `clear()` 后调用，手动调用会导致 cid 冲突。
- **结点 `options` 挂载后被冻结**：`TimerOptions` 为空，无运行时可调配置；运行时调控行为全部走 `Timer`/`Clock` 实例方法。
