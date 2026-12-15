/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Node } from 'cc';

import { QuickUnbindClick } from './click';
import { QuickInvoke } from './invoker';
import { QuickBindPress } from './press';

/** 按钮状态 */
export type TypeState = 'active' | 'inactive' | 'disabled';

/** 状态化按钮接口 */
export interface StatefulWrapper {
  /** 获取当前状态 */
  getState: () => TypeState;
  /** 设置当前状态 */
  setState: (s: TypeState) => void;
  /** 切换状态 */
  nextState: () => void;
  /** 移除状态（解除监听） */
  removeState: () => void;
  /** 当前是否处于指定状态 */
  isState(s: TypeState): boolean;
  /** 索引 */
  index: number;
  /** 节点 */
  node: Node;
}

/** 状态化按钮配置 */
export interface StatefulOptions {
  /** 索引 */
  index: number;
  /** 按钮类型 */
  style: 'radio' | 'checkbox';
  /** 初始状态 */
  initialState?: TypeState;
  /** 状态切换回调 */
  onStateChange?: (curr: TypeState, prev?: TypeState) => void;
  /** 激活回调 */
  onActive?: () => void;
  /** 失活回调 */
  onInactive?: () => void;
  /** 禁用回调 */
  onDisable?: () => void;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 前置响应（不论校验结果都会先 clicker 执行） */
  onResponse?: () => void;
  /** 后置响应 */
  onPostResponse?: () => void;
  /** 前置校验 */
  validate?: () => boolean;
  /** 前置校验失败回调 */
  onValidationFail?: () => void;
}

/**
 * 状态化按钮
 * @param node 节点
 * @param options 配置
 * @returns
 */
export function Stateful(node: Node, options: StatefulOptions): StatefulWrapper {
  const {
    index,
    thisPtr,
    initialState,
    onStateChange,
    onActive,
    onInactive,
    onDisable,
    onResponse,
    onPostResponse,
    validate,
    onValidationFail,
    style,
  } = options;
  let state: TypeState = initialState ?? 'inactive';

  function getState() {
    return state;
  }

  function setState(s: TypeState) {
    if (state !== s) {
      const prev = state;
      state = s;
      syncState(s, prev);
      return true;
    }
    return false;
  }

  function isState(s: TypeState) {
    return state === s;
  }

  function syncState(curr: TypeState, prev?: TypeState) {
    QuickInvoke(onStateChange, thisPtr, curr, prev);
    switch (state) {
      case 'active':
        QuickInvoke(onActive, thisPtr);
        break;
      case 'inactive':
        QuickInvoke(onInactive, thisPtr);
        break;
      case 'disabled':
        QuickInvoke(onDisable, thisPtr);
        break;
    }
  }

  function nextState() {
    switch (state) {
      case 'active':
        setState('inactive');
        return true;
      case 'inactive':
        setState('active');
        return true;
      case 'disabled':
        return false;
      default:
        return false;
    }
  }

  function removeState() {
    QuickUnbindClick(node, 'stateful');
  }

  function onClick() {
    if (isState('disabled')) {
      return;
    }

    if (style === 'radio') {
      // 已经选中时，不会再选中
      if (isState('active')) {
        return;
      }
    }

    if (nextState()) {
      onPostResponse?.();
    }
  }

  QuickBindPress(node, {
    alias: 'stateful',
    press: onClick,
    thisPtr: undefined,
    onResponse,
    validate,
    onValidationFail,
  });

  syncState(state);

  return { getState, setState, nextState, removeState, isState, index, node };
}
