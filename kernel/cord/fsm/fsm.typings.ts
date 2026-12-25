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
 * 状态机类型定义（同步与异步共用）。
 *
 * 选型：
 * - SyncStateMachine：转移在一条调用栈内完成，适合每帧驱动的 AI、输入、UI 交互。
 * - AsyncStateMachine：guard/action 需要 await（网络、资源加载、动画补间），
 *   同一台机器的多次 send 自动按调用顺序串行执行。
 *
 * 两套配置同形，只差动作的返回类型：同步配置可以直接交给 AsyncStateMachine，
 * 反向不行（异步动作在同步机里没有等待点）。
 */

/** 可能是 Promise 的值 */
export type MaybePromise<T> = T | Promise<T>;

/** 一次转移的快照，交给订阅者 */
export interface TransitionInfo<S extends string, E extends string> {
  /** 转移起点 */
  from: S;
  /** 转移终点；内部转移时与 from 相同 */
  to: S;
  /** 触发本次转移的事件 */
  event: E;
}

/**
 * 转移订阅回调。
 *
 * 回调在该次转移的状态、动作全部完成之后触发；回调抛错会被捕获并打日志，
 * 既不会中断转移，也不会回滚已完成的状态。
 */
export type Listener<S extends string, E extends string> = (info: TransitionInfo<S, E>) => void;

/** 发送选项 */
export interface SendOptions {
  /**
   * 延时（毫秒）：到点后才入队执行
   * @tip 仅 AsyncStateMachine 支持；SyncStateMachine 传入会抛错
   * @tip 无取消接口，调用方需自行管理生命周期（如场景切换时 clearTimeout）
   */
  delay?: number;
}

/**
 * 事件 → 转移的映射。
 *
 * 值写成数组即多条候选转移：按数组顺序求值 guard，第一个通过者生效，其余不再评估；
 * 无 guard 的转移等同于恒真，会截断它之后的候选。具名事件优先，
 * 当前状态没有该事件的可用转移时才回落到通配事件 '*'。
 *
 * @internal 供配置类型组合使用
 */
export type OnMap<E extends string, T> = {
  [K in E]?: T | T[];
} & {
  /** 通配事件：具名事件全部未命中时兜底 */
  '*'?: T | T[];
};

// ---------- 同步三件套 ----------

/**
 * 同步条件。
 *
 * 返回 Promise 不会通过类型检查（Promise 不是 boolean），需要异步判断请改用
 * AsyncGuard，这也是同步机唯一能在编译期挡住误用的位置。
 */
export type SyncGuard<S extends string, E extends string, C extends object> = (
  context: C,
  event: E,
  from: S
) => boolean;

/**
 * 同步动作（entry / exit / 转移动作共用同一签名）。
 *
 * 注意：返回类型是 void，而 TS 允许任何返回值赋给 void 返回类型，因此 `async`
 * 函数在这里能通过检查。状态机会在运行时探测 thenable 并抛错，以免副作用
 * 逃逸到转移之外；确实需要 await 请改用 AsyncAction。
 */
export type SyncAction<S extends string, E extends string, C extends object> = (
  context: C,
  event: E,
  from: S,
  to: S
) => void;

/** 同步转移定义 */
export interface SyncTransition<S extends string, E extends string, C extends object> {
  /**
   * 目标状态。省略或等于当前状态表示内部转移：只执行 action，
   * 不触发 exit / entry，但依然会通知订阅者（to === from）。
   */
  target?: S;
  /** 守卫，返回 true 才走这条转移 */
  guard?: SyncGuard<S, E, C>;
  /** 转移动作，在状态切换之后、目标状态 entry 之前执行 */
  action?: SyncAction<S, E, C>;
}

/** 同步状态定义 */
export interface SyncStateDef<S extends string, E extends string, C extends object> {
  /** 进入该状态时执行；内部转移不触发 */
  entry?: SyncAction<S, E, C>;
  /** 离开该状态时执行 */
  exit?: SyncAction<S, E, C>;
  /** 该状态响应的事件表 */
  on?: OnMap<E, SyncTransition<S, E, C>>;
  /**
   * 是否终态：进入后不再响应任何事件（send 静默返回当前状态、can 返回 false），
   * 仍可订阅与读取 state；终态只能进入、不能离开，其事件表被忽略
   */
  final?: boolean;
}

/**
 * 同步状态机配置。
 *
 * 注意：states 要求覆盖 S 的每一个成员（Record<S, ...>），漏写状态会在构造时报错，
 * 而不是运行时 undefined；配置对象构造后请视为只读，运行期改写 states 不被支持。
 */
export interface SyncMachineConfig<S extends string, E extends string, C extends object> {
  /** 初始状态，构造时即处于该状态，但不执行它的 entry */
  initial: S;
  /**
   * 业务状态载体。状态机不复制、不重置它，guard/action 拿到的都是同一个引用，
   * 因此动作里改 context 字段会直接影响后续判断。
   */
  context: C;
  /** 状态表 */
  states: Record<S, SyncStateDef<S, E, C>>;
}

// ---------- 异步三件套 ----------

/** 异步条件：可返回 Promise，状态机会 await 它再决定是否通过 */
export type AsyncGuard<S extends string, E extends string, C extends object> = (
  context: C,
  event: E,
  from: S
) => MaybePromise<boolean>;

/**
 * 异步动作（entry / exit / 转移动作共用同一签名）。
 *
 * 注意：动作之间是顺序执行的，长耗时动作会把后续事件压在队列里；
 * 需要"可被打断的等待"请用动作内部自行 race，状态机不提供抢占。
 */
export type AsyncAction<S extends string, E extends string, C extends object> = (
  context: C,
  event: E,
  from: S,
  to: S
) => MaybePromise<void>;

/** 异步转移定义 */
export interface AsyncTransition<S extends string, E extends string, C extends object> {
  /** 目标状态；省略或等于当前状态表示内部转移，不触发 exit / entry */
  target?: S;
  /** 守卫，可为异步；候选按数组顺序逐个 await，第一个通过者生效 */
  guard?: AsyncGuard<S, E, C>;
  /** 转移动作，在状态切换之后、目标状态 entry 之前执行 */
  action?: AsyncAction<S, E, C>;
}

/** 异步状态定义 */
export interface AsyncStateDef<S extends string, E extends string, C extends object> {
  /** 进入该状态时执行（内部转移不触发） */
  entry?: AsyncAction<S, E, C>;
  /** 离开该状态时执行 */
  exit?: AsyncAction<S, E, C>;
  /** 该状态响应的事件表 */
  on?: OnMap<E, AsyncTransition<S, E, C>>;
  /**
   * 是否终态：进入后不再响应任何事件（send 静默返回当前状态、can 返回 false），
   * 仍可订阅与读取 state；终态只能进入、不能离开，其事件表被忽略
   */
  final?: boolean;
}

/**
 * 异步状态机配置。
 *
 * 同步配置（SyncMachineConfig）在结构上可直接赋给它，便于同一张状态图先同步跑、
 * 后续换成异步机。
 */
export interface AsyncMachineConfig<S extends string, E extends string, C extends object> {
  /** 初始状态，构造时即处于该状态，但不执行它的 entry */
  initial: S;
  /** 业务状态载体，动作与守卫共享同一引用 */
  context: C;
  /** 状态表，构造后视为只读 */
  states: Record<S, AsyncStateDef<S, E, C>>;
}
