/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/**
 * 同步状态机：一次 send 在一条调用栈内走完转移，返回值即为新状态。
 *
 *
 */

import type { Listener, SendOptions, SyncMachineConfig, SyncTransition } from './fsm.typings';
import { candidates, emitTransition, runSyncAction } from './fsm.util';

/**
 * 同步状态机。
 *
 * ## 介绍
 *
 * - 一次 `send` 在一条调用栈内走完转移，返回值即为新状态。
 * - 转移顺序：`exit` → 切换状态 → `action` → `entry`。
 * - 内部转移（省略 `target` 或 `target` 等于当前状态）只执行 `action`，不触发 `exit` / `entry`。
 * - 适用：每帧驱动的 AI 状态、输入处理、UI 交互等需要立刻知道结果的场景。
 * - 需要 `await` 的流程请改用 `AsyncStateMachine`。
 *
 * ## 使用注意事项
 *
 * - 事件无可用转移时静默返回当前状态，不抛错也不广播；判断能否转移请用 `can()`。
 * - 终态（`final: true`）：进入后不再响应任何事件，`send` 静默返回当前状态、
 *   `can` 返回 false；订阅与 `state` 读取不受影响，终态只能进入、不能离开。
 * - 延时事件（`send` 的 `delay`）同步机不支持，传入会抛错；需要延时请改用
 *   AsyncStateMachine。
 * - 动作抛错时状态指针回滚到起点、不广播，但已执行过的 `exit` 副作用不会撤销——
 *   状态机只保证状态一致，不负责补偿业务副作用。
 * - 初始状态的 `entry` 不会在构造时执行，需要初始化副作用请显式 `send` 一个事件，
 *   或自己调用一次 `entry`。
 * - 不要在动作或订阅回调里对同一台机器再次 `send`：外层转移不会因内层改了状态而中止。
 *   实测 `a` --`go`--> `b` 的动作里 `send('re')` 走到 `c`，执行序是 `exit:a` → `action` →
 *   `exit:b` → `action:re` → `entry:c` → `entry:b`，外层 `send` 仍返回 `b`，而 `state` 已是 `c`——
 *   等于给错误的状态跑了 `entry`。要级联转移就在 `send` 返回之后由调用方接着发。
 * - 配置对象构造后视为只读，运行期改 `states` 不被支持。
 *
 * ## 示例
 *
 * ```ts
 * type St = 'idle' | 'walk';
 * type Ev = 'start' | 'stop';
 * const fsm = new SyncStateMachine<St, Ev, { speed: number }>({
 *   initial: 'idle',
 *   context: { speed: 0 },
 *   states: {
 *     idle: { entry: (c) => (c.speed = 0), on: { start: { target: 'walk' } } },
 *     walk: { entry: (c) => (c.speed = 2), on: { stop: { target: 'idle' } } }
 *   }
 * });
 * fsm.send('start'); // 'walk'，fsm.context.speed === 2
 * ```
 */
export class SyncStateMachine<S extends string, E extends string, C extends object> {
  /**
   * 同步状态机构造
   * @param config 同步状态机配置
   */
  public constructor(config: SyncMachineConfig<S, E, C>) {
    this.__config = config;
    this.__context = config.context;
    this.__state = config.initial;
  }

  /** 当前状态 */
  public get state(): S {
    return this.__state;
  }

  /** 业务状态载体（与配置里是同一个引用） */
  public get context(): C {
    return this.__context;
  }

  /** 是否处于指定状态 */
  public matches(state: S): boolean {
    return this.__state === state;
  }

  /**
   * 订阅转移。只在真正挑中转移时触发（包括内部转移，此时 to === from）；
   * 事件无可用转移、或动作抛错回滚时都不触发。
   *
   * @param listener 回调，抛错会被捕获打日志
   * @returns 取消订阅的函数，重复调用无副作用
   */
  public subscribe(listener: Listener<S, E>): () => void {
    this.__listeners.add(listener);
    return () => {
      this.__listeners.delete(listener);
    };
  }

  /**
   * 发送事件，同步走完一次转移。
   *
   * 流程：按候选顺序（具名事件在前、'*' 兜底在后）取第一个 guard 通过的转移 →
   * exit → 切换状态 → action → entry → 广播。
   *
   * @param event 事件名
   * @param options 发送选项；delay 仅异步机支持，同步机传入会抛错
   * @returns 转移后的状态；没有可用转移时返回当前状态
   * @throws 传入 delay，或动作返回 Promise，或 exit / action / entry 抛错
   * （传入 delay 与动作抛错时状态已回滚）
   */
  public send(event: E, options?: SendOptions): S {
    if (options?.delay) {
      throw new Error('同步状态机不支持延时事件，请改用 AsyncStateMachine');
    }
    const from = this.__state;
    const def = this.__config.states[from];
    if (def.final) return from; // 终态不响应任何事件

    // 1. 挑选：第一个 guard 通过的候选，无 guard 视为恒真
    let chosen: SyncTransition<S, E, C> | undefined;
    for (const t of candidates(def.on, event)) {
      if (!t.guard || t.guard(this.__context, event, from)) {
        chosen = t;
        break;
      }
    }
    if (!chosen) return from;

    // 2. 执行
    const to = chosen.target ?? from;
    const changed = to !== from;
    try {
      if (changed) {
        runSyncAction(def.exit, 'exit', this.__context, event, from, to);
        this.__state = to;
      }
      runSyncAction(chosen.action, 'action', this.__context, event, from, to);
      if (changed) {
        runSyncAction(this.__config.states[to].entry, 'entry', this.__context, event, from, to);
      }
    } catch (err) {
      this.__state = from; // 只回滚状态指针，已执行的副作用不撤销
      throw err;
    }
    emitTransition(this.__listeners, { from, to, event });
    return to;
  }

  /**
   * 判断事件当前能否触发转移。
   *
   * 会真正执行 guard（可能有副作用），且只看当前状态；判定为 true 后 send
   * 仍可能因 context 在两者之间被改写而走到不同的转移。
   *
   * @param event 事件名
   */
  public can(event: E): boolean {
    const from = this.__state;
    const def = this.__config.states[from];
    if (def.final) return false; // 终态不响应任何事件
    for (const t of candidates(def.on, event)) {
      if (!t.guard || t.guard(this.__context, event, from)) return true;
    }
    return false;
  }

  // private

  /** 状态表配置 */
  private readonly __config: SyncMachineConfig<S, E, C>;
  /** 业务状态载体 */
  private readonly __context: C;
  /** 当前状态 */
  private __state: S;
  /** 转移订阅者 */
  private readonly __listeners = new Set<Listener<S, E>>();
}
