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
 * 状态机内部工具：候选挑选、动作执行、订阅广播。
 *
 * 同步机与异步机共用同一套挑选规则与转移顺序，差异只体现在动作返回类型与
 * 是否需要 await，因此这里只放无状态函数，两边各自持有状态。
 *
 * @internal 不对外导出，请勿在 fsm 目录之外引用
 */

import type { Listener, OnMap, SyncAction, TransitionInfo } from './fsm.typings';

/** 队列收尾用的空函数 */
export function noop(): void {}

/**
 * thenable 探测。
 *
 * 只看是否有可调用的 then，因此原生 Promise、自定义 thenable、
 * 以及被 await 过的对象都会被识别。
 */
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return false;
  }
  return 'then' in value && typeof value.then === 'function';
}

/**
 * 执行同步动作并拦截 Promise。
 *
 * TS 允许任何返回值赋给返回 void 的函数类型，async 动作在类型层漏网；
 * 若放任不管，动作会变成 fire-and-forget：转移在 await 之前就算完成，
 * 后续动作与订阅者看到的都是尚未落地的一半状态。这里选择抛错并让调用方
 * 回滚，而不是静默通过。
 *
 * @param fn 动作，未配置时直接返回
 * @param kind 动作种类（exit / action / entry），用于报错定位
 * @throws 动作返回 Promise 时抛出
 */
export function runSyncAction<S extends string, E extends string, C extends object>(
  fn: SyncAction<S, E, C> | undefined,
  kind: string,
  context: C,
  event: E,
  from: S,
  to: S
): void {
  if (!fn) return;
  if (isThenable(fn(context, event, from, to))) {
    throw new Error(`${kind} 动作返回了 Promise，异步流程请改用 AsyncStateMachine`);
  }
}

/** 把单条或数组统一成数组，未配置时为空 */
export function toList<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * 取出某事件在当前状态下的候选转移（已按优先级排好）。
 *
 * 顺序即优先级：具名事件的候选在前，通配事件 '*' 的候选在后；
 * 调用方从头求值 guard，第一个通过者即最终转移。
 *
 * @param on 状态的 on 表，可为 undefined
 * @param event 触发的事件名
 */
export function candidates<E extends string, T>(on: OnMap<E, T> | undefined, event: E): T[] {
  if (!on) return [];
  const named: T | T[] | undefined = on[event];
  const wild: T | T[] | undefined = on['*'];
  return [...toList(named), ...toList(wild)];
}

/**
 * 广播一次转移。
 *
 * 单个订阅者抛错不会连累其它订阅者，也不会影响已完成的转移；
 * 错误打日志而不向上冒泡，避免监听器把业务调用链带崩。
 */
export function emitTransition<S extends string, E extends string>(
  listeners: Set<Listener<S, E>>,
  info: TransitionInfo<S, E>
): void {
  for (const listener of listeners) {
    try {
      listener(info);
    } catch (err) {
      console.error('[fsm] listener 抛出异常：', err);
    }
  }
}
