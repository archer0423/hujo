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
import type { KnotApi, KnotOptions } from '../../core/knot';

/** 悬停句柄 */
export interface HoveringHandler {
  /** 别名 */
  alias: string;
  /** 进入回调 */
  onHover(entered: boolean, alias: string, node: Node): void;
  /** this 指向 */
  thisPtr?: unknown;
}

/** 悬停结点选项 */
export interface HoveringOptions extends KnotOptions {}

/** 悬停结点接口 */
export interface HoveringKnotApi extends KnotApi<HoveringOptions> {
  /** 启用状态 */
  readonly enabled: boolean;
  /**
   * 添加悬停节点
   * @param node 节点
   * @param options 配置
   */
  addTarget(node: Node, options: HoveringHandler): void;
  /**
   * 移除悬停节点
   * @param node 节点
   */
  removeTarget(node: Node): void;
}
