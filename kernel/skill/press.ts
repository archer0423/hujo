/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Button, Node, Tween, tween } from 'cc';

import { Click } from './click';
import { QuickInvoke } from './invoker';

/** 按下节点接口 */
interface PressNode extends Node {
  __press_unbinder__?: Function;
  __press_items__?: Map<string, Function>;
}

/** 按下配置 */
export interface PressOptions {
  /** 动作别名 */
  alias: string;
  /** 点击回调 */
  press: Click;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 入参 */
  args?: any[];
  /** 动作持续间隔 */
  duration?: number;
  /** 缩放系数 */
  zoom?: number;
  /** 前置响应（不论校验结果都会先 clicker 执行） */
  onResponse?: Click;
  /** 前置校验 */
  validate?: () => boolean;
  /** 前置校验失败回调 */
  onValidationFail?: Function;
}

/**
 * 快捷绑定节点的点击动作
 * @param node 节点
 * @param options 配置
 */
export function QuickBindPress(node: Button | Node, options: PressOptions) {
  options.zoom ??= 0.98;
  options.duration ??= 0.1;

  const { zoom, duration, alias, thisPtr, press, args, validate, onValidationFail, onResponse } =
    options;
  const target = (node instanceof Button ? node.node : node) as PressNode;
  const items = (target.__press_items__ ??= new Map());
  const scaleF = target.getScale();
  const scaleT = target.getScale().multiplyScalar(zoom);
  const onStart = function () {
    Tween.stopAllByTag(0xfe, target);
    tween(target)
      .tag(0xfe)
      .set({ scale: scaleF })
      .to(duration, { scale: scaleT }, { easing: 'smooth' })
      .start();
  };
  const onCancel = function () {
    Tween.stopAllByTag(0xfd);
    tween(target).tag(0xfd).to(duration, { scale: scaleF }, { easing: 'smooth' }).start();
  };
  const onEnded = function () {
    // 执行动画
    Tween.stopAllByTag(0xfd);
    tween(target).tag(0xfd).to(duration, { scale: scaleF }, { easing: 'smooth' }).start();

    // 前置响应
    onResponse?.();

    // 前置校验
    if (validate && !validate()) {
      onValidationFail?.();
      return;
    }

    // 点击回调
    QuickInvoke(press, thisPtr, ...(args ?? []));
  };

  if (items.has(`${alias}onStart`)) {
    // 自动解绑同名回调
    QuickUnbindPress(node, alias);
  }

  items.set(`${alias}#onStart`, onStart);
  items.set(`${alias}#onCancel`, onCancel);
  items.set(`${alias}#onEnded`, onEnded);
  target.on(Node.EventType.TOUCH_START, onStart);
  target.on(Node.EventType.TOUCH_CANCEL, onCancel);
  target.on(Node.EventType.TOUCH_END, onEnded);

  if (!target.__press_unbinder__) {
    const unbinder = (target.__press_unbinder__ = function () {
      delete target.__press_unbinder__;
      QuickUnbindAllPress(node);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑节点的点击动作
 * @param node 节点
 * @param alias 动作别名
 */
export function QuickUnbindPress(node: Button | Node, alias: string) {
  const target = (node instanceof Button ? node.node : node) as PressNode;
  const items = target.__press_items__;
  if (items) {
    if (items.has(`${alias}#onStart`)) {
      target.off(Node.EventType.TOUCH_START, items.get(`${alias}#onStart`));
      target.off(Node.EventType.TOUCH_CANCEL, items.get(`${alias}#onCancel`));
      target.off(Node.EventType.TOUCH_END, items.get(`${alias}#onEnded`));
      items.delete(`${alias}#onStart`);
      items.delete(`${alias}#onCancel`);
      items.delete(`${alias}#onEnded`);
      if (items.size === 0) {
        delete target.__press_items__;
      }
    }
  }
}

/**
 * 快捷解绑节点的所有点击动作
 * @param node 节点
 */
export function QuickUnbindAllPress(node: Button | Node) {
  const target = (node instanceof Button ? node.node : node) as PressNode;
  const items = target.__press_items__;
  if (items) {
    for (const alias in items) {
      QuickUnbindPress(node, alias);
    }
    delete target.__press_items__;
  }
}
