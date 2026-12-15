/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { EventMouse } from 'cc';
import { Button, Node } from 'cc';

import { QuickInvoke } from './invoker';

/** 悬停回调接口 */
export type Hover = (hoverIn: boolean, ...args: any[]) => void;

/** 悬停节点接口 */
interface HoverNode extends Node {
  __hover_unbinder__?: () => void;
  __hover_items__?: Map<string, () => void>;
}

/** 悬停选项 */
export interface HoverOptions {
  /** 回调别名 */
  alias: string;
  /** 悬停回调 */
  hover: Hover;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 入参 */
  args?: any[];
}

/**
 * 快捷绑定节点的悬停动作
 * @param node 节点
 * @param options 配置
 */
export function QuickBindHover(node: Button | Node, options: HoverOptions) {
  const { alias, hover, thisPtr, args } = options;
  const target = (node instanceof Button ? node.node : node) as HoverNode;
  const items = (target.__hover_items__ ??= new Map());

  if (items.has(`${alias}#onEnter`)) {
    // 自动解绑同名回调
    QuickUnbindHover(target, alias);
  }

  let entered = false;
  function onEnter(event: EventMouse) {
    if (!entered) {
      console.log('enter...', event, event.target === event.currentTarget);
      entered = true;
      QuickInvoke(hover, thisPtr, true, ...(args ?? []));
    }
  }

  function onExit() {
    if (entered) {
      entered = false;
      QuickInvoke(hover, thisPtr, false, ...(args ?? []));
    }
  }

  items.set(`${alias}#onEnter`, onEnter);
  items.set(`${alias}#onExit`, onExit);
  target.on(Node.EventType.MOUSE_ENTER, onEnter);
  target.on(Node.EventType.MOUSE_LEAVE, onExit);

  if (!target.__hover_unbinder__) {
    const unbinder = (target.__hover_unbinder__ = () => {
      delete target.__hover_unbinder__;
      QuickUnbindAllHover(node);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑节点的悬停动作
 * @param node 节点
 * @param alias 动作别名
 */
export function QuickUnbindHover(node: Node, alias: string) {
  const target = (node instanceof Button ? node.node : node) as HoverNode;
  const items = target.__hover_items__;
  if (items) {
    if (items.has(`${alias}#onEnter`)) {
      target.off(Node.EventType.MOUSE_ENTER, items.get(`${alias}#onEnter`));
      target.off(Node.EventType.MOUSE_LEAVE, items.get(`${alias}#onExit`));
      items.delete(`${alias}#onEnter`);
      items.delete(`${alias}#onExit`);
      if (items.size === 0) {
        delete target.__hover_items__;
      }
    }
  }
}

/**
 * 快捷解绑节点的所有悬停动作
 * @param node 节点
 */
export function QuickUnbindAllHover(node: Button | Node) {
  const target = (node instanceof Button ? node.node : node) as HoverNode;
  const items = target.__hover_items__;
  if (items) {
    for (const alias in items) {
      QuickUnbindHover(target, alias);
    }
    delete target.__hover_items__;
  }
}
