/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Button, Node } from 'cc';

import { QuickInvoke } from './invoker';

/** 点击回调接口 */
export interface Click {
  (...args: any[]): void;
}

/** 点击节点接口 */
interface ClockNode extends Node {
  __click_unbinder__?: Function;
  __click_items__?: Map<string, Function>;
}

/** 点击配置 */
export interface ClickOptions {
  /** 回调别名 */
  alias: string;
  /** 点击回调 */
  clicker: Click;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 入参 */
  args?: any[];
  /** 前置响应（不论校验结果都会先 clicker 执行） */
  onResponse?: Click;
  /** 前置校验 */
  validate?: () => boolean;
  /** 前置校验失败回调 */
  onValidationFail?: Function;
}

/**
 * 快捷绑定按钮点击回调
 * @tip 同名回调将被覆盖
 * @param btn 按钮
 * @param options 配置
 */
export function QuickBindClick(btn: Button | Node, options: ClickOptions) {
  const target = (btn instanceof Button ? btn.node : btn) as ClockNode;
  const clickers = (target.__click_items__ ??= new Map());
  const { alias, thisPtr, clicker, args, validate, onValidationFail, onResponse } = options;

  if (clickers.has(alias)) {
    // 自动解绑同名回调
    QuickUnbindClick(btn, alias);
  }

  const onClick = function () {
    // 前置响应
    onResponse?.();
    // 前置校验
    if (validate && !validate()) {
      onValidationFail?.();
      return;
    }
    // 点击回调
    QuickInvoke(clicker, thisPtr, ...(args ?? []));
  };
  clickers.set(alias, onClick);
  target.on(Button.EventType.CLICK, onClick);

  if (!target.__click_unbinder__) {
    const unbinder = (target.__click_unbinder__ = function () {
      delete target.__click_unbinder__;
      QuickUnbindAllClick(btn);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑按钮点击回调
 * @param btn 按钮
 * @param alias 别名
 */
export function QuickUnbindClick(btn: Button | Node, alias: string) {
  const target = (btn instanceof Button ? btn.node : btn) as ClockNode;
  const clickers = target.__click_items__;
  if (clickers && clickers.has(alias)) {
    target.off(Button.EventType.CLICK, clickers.get(alias));
    clickers.delete(alias);
    if (clickers.size === 0) {
      delete target.__click_items__;
    }
  }
}

/**
 * 快捷解绑按钮所有的点击回调
 * @param btn 按钮
 */
export function QuickUnbindAllClick(btn: Button | Node) {
  const target = (btn instanceof Button ? btn.node : btn) as ClockNode;
  const clickers = target.__click_items__;
  if (clickers) {
    for (const alias in clickers) {
      QuickUnbindClick(target, alias);
    }
    delete target.__click_items__;
  }
}
