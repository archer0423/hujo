/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { EventTouch, Vec2 } from 'cc';
import { Button, game, macro, Node, UITransform, v2 } from 'cc';

import { QuickInvoke } from './invoker';

/** 长按回调接口 */
export type Hold = (count: number, ...args: any[]) => void;

/** 长按节点接口 */
interface HoldNode extends Node {
  __hold_unbinder__?: () => void;
  __hold_items__?: Map<string, () => void>;
}

/** 长按配置 */
export interface HoldOptions {
  /** 回调别名 */
  alias: string;
  /** 按住回调 */
  holder: Hold;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 激活延迟 */
  activation?: number;
  /** 增量触发 */
  increment?: number;
  /** 入参 */
  args?: any[];
}

/**
 * 快捷绑定按钮的长按动作
 * @param btn 按钮
 * @param options 配置
 */
export function QuickBindHold(btn: Button | Node, options: HoldOptions) {
  const target = (btn instanceof Button ? btn.node : btn) as HoldNode;
  const items = (target.__hold_items__ ??= new Map());
  const { alias, thisPtr, holder, args, activation, increment } = {
    activation: 0.3,
    increment: 0.1,
    ...options,
  };

  if (items.has(`${alias}onStart`)) {
    // 自动解绑同名回调
    QuickUnbindHold(btn, alias);
  }

  let elapsed: number = 0;
  let count: number = 0;
  let stopped = false;
  const loc: Vec2 = v2();
  const uit = target.getComponent(UITransform)!;
  const timer = target.components[0];
  function tick() {
    elapsed += game.deltaTime;
    if (elapsed - activation - increment > 0) {
      elapsed -= increment;
      QuickInvoke(holder, thisPtr, ++count, ...(args ?? []));
    }
  }
  function startTimer() {
    timer.schedule(tick, 0, macro.REPEAT_FOREVER);
    stopped = false;
  }
  function stopTimer() {
    timer.unschedule(tick);
    stopped = true;
    elapsed = 0;
    count = 0;
  }
  function onMoved(event: EventTouch) {
    if (!stopped && !uit.hitTest(event.getLocation(loc))) {
      stopTimer();
    }
  }

  items.set(`${alias}#onStart`, startTimer);
  items.set(`${alias}#onCancel`, stopTimer);
  items.set(`${alias}#onEnded`, stopTimer);
  items.set(`${alias}#onMoved`, onMoved);
  items.set(`${alias}#onLeave`, stopTimer);
  target.on(Node.EventType.TOUCH_START, startTimer);
  target.on(Node.EventType.TOUCH_CANCEL, stopTimer);
  target.on(Node.EventType.TOUCH_END, stopTimer);
  target.on(Node.EventType.TOUCH_MOVE, onMoved);
  // target.on(Node.EventType.MOUSE_LEAVE, stopTimer);

  if (!target.__hold_unbinder__) {
    const unbinder = (target.__hold_unbinder__ = () => {
      stopTimer();
      delete target.__hold_unbinder__;
      QuickUnbindAllHold(target);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑按钮长按回动作
 * @param btn 按钮
 * @param clicker 点击回调
 */
export function QuickUnbindHold(btn: Button | Node, alias: string) {
  const target = (btn instanceof Button ? btn.node : btn) as HoldNode;
  const items = target.__hold_items__;
  if (items?.has(`${alias}onStart`)) {
    target.off(Node.EventType.TOUCH_START, items.get(`${alias}#onStart`));
    target.off(Node.EventType.TOUCH_END, items.get(`${alias}#onEnded`));
    target.off(Node.EventType.TOUCH_CANCEL, items.get(`${alias}#onCancel`));
    target.off(Node.EventType.TOUCH_MOVE, items.get(`${alias}##onMoved`));
    target.off(Node.EventType.MOUSE_LEAVE, items.get(`${alias}#onLeave`));
    items.delete(alias);
    if (items.size === 0) {
      delete target.__hold_items__;
    }
  }
}

/**
 * 快捷解绑按钮所有的长按动作
 * @param btn 按钮
 */
export function QuickUnbindAllHold(btn: Button | Node) {
  const target = (btn instanceof Button ? btn.node : btn) as HoldNode;
  const items = target.__hold_items__;
  if (items) {
    for (const alias in items) {
      QuickUnbindHold(target, alias);
    }
    delete target.__hold_items__;
  }
}
