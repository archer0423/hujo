/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Node, type EventMouse, type Vec2, v2, UITransform } from 'cc';

import { Knot } from '../../core/knot';
import type { HoveringOptions, HoveringKnotApi, HoveringHandler } from './hovering.typings';
import type { LauncherApi } from '../launcher/launcher.typings';
import { QuickInvoke } from '../../skill/invoker';
import { Debounce, type TimeDebounced } from '../../skill/datetime';

/** 节点上有这些监听，说明它会“吃掉”输入，应视为遮挡者 */
const CONSUME_EVENTS = [
  Node.EventType.TOUCH_START,
  Node.EventType.TOUCH_MOVE,
  Node.EventType.TOUCH_END,
  Node.EventType.TOUCH_CANCEL,
  Node.EventType.MOUSE_DOWN,
  Node.EventType.MOUSE_UP,
  Node.EventType.MOUSE_WHEEL,
];

/**
 * 悬停结点
 */
export class Hovering extends Knot<HoveringOptions> implements HoveringKnotApi {
  // public

  declare public launcher: LauncherApi;

  public constructor() {
    super();
    this.__items = new Map();
    this.__debouncer = Debounce(this.__refresh, this, 100);
  }

  public get trait() {
    return 'hovering';
  }

  public override get deps() {
    return ['launcher'];
  }

  public addTarget(node: Node, options: HoveringHandler) {
    this.__items.set(node, options);
    this.__debouncer();
  }

  public removeTarget(node: Node) {
    if (this.__items.has(node)) {
      this.__invokeHoverLeave(node);
      this.__items.delete(node);
    }
  }

  public get enabled() {
    return this.__enabled;
  }

  public set enabled(v: boolean) {
    this.__enabled = v;
  }

  // protected

  protected override async _attach() {
    this.__root = this.launcher.root;
    this.__root.on(Node.EventType.MOUSE_MOVE, this.__onMoved, this, true);
    return true;
  }

  protected override async _detach() {
    this.__root!.off(Node.EventType.MOUSE_MOVE, this.__onMoved, this, true);
    this.__debouncer.cancel();
    this.__items.clear();
    return true;
  }

  // private

  /** 启用状态 */
  private __enabled: boolean = true;
  /** 悬停节点句柄映射容器 */
  private __items: Map<Node, HoveringHandler>;
  /** 当前悬停的节点 */
  private __currentTarget: Node | null = null;
  /** 鼠标位置 */
  private __pointer: Vec2 = v2();
  /** 根节点 */
  private __root: Node | null = null;
  /** 防抖刷新 */
  private __debouncer: TimeDebounced;

  /**
   * 触发悬停进入回调
   * @param node 节点
   */
  private __invokeHoverEnter(node: Node) {
    if (this.__items.has(node)) {
      const { onHover, alias, thisPtr } = this.__items.get(node)!;
      QuickInvoke(onHover, thisPtr, true, alias, node);
    }
  }

  /**
   * 触发悬停离开回调
   * @param node 节点
   */
  private __invokeHoverLeave(node: Node) {
    if (this.__items.has(node)) {
      const { onHover, alias, thisPtr } = this.__items.get(node!)!;
      QuickInvoke(onHover, thisPtr, false, alias, node);
    }
  }

  /**
   * 刷新
   */
  private __refresh() {
    // 1) 收集遮挡者
    const blockers: Node[] = [];
    const collect = (n: Node) => {
      if (CONSUME_EVENTS.some((t) => n.hasEventListener(t))) {
        blockers.push(n);
      }
      for (const c of n.children) {
        collect(c);
      }
    };
    if (this.__root) {
      collect(this.__root);
    }

    // 2) 指针下最上层的目标
    let top: Node | null = null;
    for (const [n] of this.__items.entries()) {
      if (!n.isValid || !n.activeInHierarchy || !this.__hitTest(n)) {
        continue;
      }
      if (!top || this.__isAbove(n, top)) {
        top = n;
      }
    }

    // 3) 若有更上层的遮挡者，则视为没命中
    if (top) {
      for (const b of blockers) {
        if (!b.activeInHierarchy || b === top) {
          continue;
        }
        if (this.__isAncestor(b, top) || this.__isAncestor(top, b)) {
          continue;
        }
        if (this.__hitTest(b) && this.__isAbove(b, top)) {
          top = null;
          break;
        }
      }
    }

    // 4) 只在“最上层目标”变化时派发
    if (top === this.__currentTarget) {
      return;
    }
    const old = this.__currentTarget;
    this.__currentTarget = top;
    if (old && old.isValid) {
      this.__invokeHoverLeave(old);
    }
    if (top) {
      this.__invokeHoverEnter(top);
    }
  }

  /**
   * 鼠标移动回调
   * @param evt 鼠标事件
   */
  private __onMoved(evt: EventMouse) {
    this.__pointer.set(evt.getLocation());
    this.__refresh();
  }

  /**
   * 点击测试
   * @param node 节点
   * @returns 是否被正确点击
   */
  private __hitTest(node: Node): boolean {
    const ut = node.getComponent(UITransform);
    if (!ut || !ut.enabledInHierarchy) {
      return false;
    }
    return ut.hitTest(this.__pointer);
  }

  /**
   * a 是否 b 的父亲节点
   * @param a 节点 a
   * @param b 节点 b
   * @returns a 是否 b 的父亲节点
   */
  private __isAncestor(a: Node, b: Node): boolean {
    for (let p = b.parent; p; p = p.parent) {
      if (p === a) {
        return true;
      }
    }
    return false;
  }

  /**
   * 比较渲染顺序：沿父链逐级比较 siblingIndex
   * @param a 节点 a
   * @param b 节点 b
   * @returns a 是否在 b 之上
   */
  private __isAbove(a: Node, b: Node): boolean {
    const pa = this.__getSiblingPath(a),
      pb = this.__getSiblingPath(b);
    const len = Math.min(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      if (pa[i] !== pb[i]) {
        return pa[i] > pb[i];
      }
    }
    return pa.length > pb.length;
  }

  /**
   * 获取节点 siblingIndex 链
   * @param node 节点
   * @returns 节点 siblingIndex 链
   */
  private __getSiblingPath(node: Node): number[] {
    const p: number[] = [];
    for (let cur: Node | null = node; cur && cur.parent; cur = cur.parent) {
      p.push(cur.getSiblingIndex());
    }
    return p.reverse();
  }
}
