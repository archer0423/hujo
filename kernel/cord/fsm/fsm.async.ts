/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { AsyncMachineConfig, Listener, SendOptions } from './fsm.typings';
import { candidates, emitTransition, noop } from './fsm.util';

/**
 * 异步状态机
 *
 * ## 介绍
 *
 * - `guard` / `action` 可以 `await`，同一台机器的多次 `send` 按调用顺序排队执行。
 * - 转移顺序与同步机一致：`exit` → 切换状态 → `action` → `entry`，逐步 `await`。
 * - 适用：加载流程、断线重连、需要等待网络或动画结算的状态编排。
 * - 纯同步判定请改用 SyncStateMachine（更轻，也没有队列开销）。
 *
 * ## 使用注意事项
 * - `send` 只是入队，返回的 Promise 在该次转移真正完成后才结算；判定结果可能已经
 *   过期（队列前面还有别的转移），别用 `can()` 的结果推断 `send()` 的落点。
 * - 终态（`final: true`）：进入后不再响应任何事件，`send` 静默返回当前状态、
 *   `can` 返回 false；订阅与 `state` 读取不受影响，终态只能进入、不能离开。
 * - 延时事件（`send` 的 `delay`）：到点后才入队，与其他 send 一样串行；无取消接口，
 *   调用方需自行管理生命周期。
 * - 转移失败以 Promise 拒绝返回给调用方，状态指针回滚；队列不会因此卡死，
 *   后续排队的转移照常执行。已经 `await` 完成的副作用同样不撤销。
 * - 不提供抢占：长耗时动作会把后面的事件一直压在队列里。
 * - 死锁风险：在动作或 `entry`/`exit` 里 `await` 同一台机器的 `send` 会永久挂起
 *   —— 那次 `send` 排在当前转移之后，而当前转移正等它。需要级联转移就 `await`
 *   之后再返回，或让调用方在外层串起来。
 * - 初始状态的 `entry` 不会在构造时执行。
 * - 配置对象构造后视为只读。
 *
 * ## 示例
 *
 * ```ts
 * type St = 'idle' | 'loading' | 'ready';
 * type Ev = 'load' | 'done';
 * const fsm = new AsyncStateMachine<St, Ev, { data: unknown }>({
 *   initial: 'idle',
 *   context: { data: null },
 *   states: {
 *     idle: { on: { load: { target: 'loading' } } },
 *     loading: {
 *       entry: async (c) => {
 *         c.data = await fetch('/cfg').then((r) => r.json());
 *       },
 *       on: { done: { target: 'ready' } }
 *     },
 *     ready: {}
 *   }
 * });
 * await fsm.send('load'); // 等 entry 里的 fetch 完成才 resolve
 * ```
 */
export class AsyncStateMachine<S extends string, E extends string, C extends object> {
  public constructor(config: AsyncMachineConfig<S, E, C>) {
    this.__config = config;
    this.__context = config.context;
    this.__state = config.initial;
  }

  /** 当前状态（转移进行到一半时读取，看到的是已经切换到的中间状态） */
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
   * 事件无可用转移、或转移失败回滚时都不触发。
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
   * 排队发送事件。
   *
   * 立即返回一个 Promise，实际转移要等队列里前面的转移全部结算后才开始，
   * 因此并发调用不会交叉执行，落点顺序与调用顺序一致。
   *
   * @param event 事件名
   * @param options 发送选项；delay 到点后才入队执行
   * @returns 转移后的状态；没有可用转移时返回当时的状态
   * @throws（以 reject 形式）传入 delay 非法、exit / action / entry 抛错，
   * 此时状态已回滚
   */
  public send(event: E, options?: SendOptions): Promise<S> {
    const delay = options?.delay ?? 0;
    if (delay > 0) {
      // 延时到点后才入队；无取消接口，调用方自行管理生命周期
      return new Promise<S>((resolve, reject) => {
        setTimeout(() => {
          this.__enqueue(event).then(resolve, reject);
        }, delay);
      });
    }
    return this.__enqueue(event);
  }

  /** 入队一次转移（串行） */
  private __enqueue(event: E): Promise<S> {
    const result = this.__queue.then(() => this.__transition(event));
    // 队列自身吞掉拒绝，错误只交给调用方，避免一次失败卡死后续排队
    this.__queue = result.then(noop, noop);
    return result;
  }

  /**
   * 判断事件当前能否触发转移。
   *
   * 不排队，读的是当下的状态，且会真正 await 每个 guard（可能有副作用）；
   * 队列里还有未完成的转移时，结果对稍后的 send 未必成立。
   *
   * @param event 事件名
   */
  public async can(event: E): Promise<boolean> {
    const from = this.__state;
    const def = this.__config.states[from];
    if (def.final) return false; // 终态不响应任何事件
    for (const t of candidates(def.on, event)) {
      if (!t.guard || (await t.guard(this.__context, event, from))) return true;
    }
    return false;
  }

  // private

  /** 状态表配置 */
  private readonly __config: AsyncMachineConfig<S, E, C>;
  /** 业务状态载体 */
  private readonly __context: C;
  /** 当前状态 */
  private __state: S;
  /** 转移订阅者 */
  private readonly __listeners = new Set<Listener<S, E>>();
  /** 串行队列尾，保证 send 依次执行 */
  private __queue: Promise<void> = Promise.resolve();

  /**
   * 执行一次转移：按候选顺序（具名在前、'*' 在后）逐个 await guard，
   * 第一个通过者即最终转移，其余候选不再评估。
   *
   * 失败时只回滚状态指针并抛出，由 send 的调用方以 reject 形式接收。
   */
  private async __transition(event: E): Promise<S> {
    const from = this.__state;
    const def = this.__config.states[from];
    if (def.final) return from; // 终态不响应任何事件

    for (const t of candidates(def.on, event)) {
      if (t.guard && !(await t.guard(this.__context, event, from))) continue;

      const to = t.target ?? from;
      const changed = to !== from;
      try {
        if (changed) {
          if (def.exit) await def.exit(this.__context, event, from, to);
          this.__state = to;
        }
        if (t.action) await t.action(this.__context, event, from, to);
        if (changed) {
          const entry = this.__config.states[to].entry;
          if (entry) await entry(this.__context, event, from, to);
        }
        emitTransition(this.__listeners, { from, to, event });
        return to;
      } catch (err) {
        this.__state = from; // 只回滚状态指针，已完成的副作用不撤销
        throw err;
      }
    }
    return from;
  }
}
