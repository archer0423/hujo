/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Constructor } from 'cc';

import type { CargoGuiURI } from '../../knot/gui/gui.typings';
import type { ListBoxOptions } from './list-box.typings';
import type { ListItem } from './list-item';
import type { TreeView } from './tree-view';

/** 树节点 */
export interface TreeNode<T = any> {
  /** 唯一键（缺省时使用节点对象引用） */
  key?: string | number;
  /** 子节点 */
  children?: TreeNode[];
  /** 业务数据 */
  data?: T;
  /**
   * 初始展开状态
   * @tip 未设置时按 TreeBoxOptions.initExpandDepth 判断
   */
  expanded?: boolean;
}

/** 树行（扁平化后的可见节点） */
export interface TreeRow {
  /** 节点 */
  node: TreeNode;
  /** 节点键 */
  key: unknown;
  /** 深度（根为 0） */
  depth: number;
  /** 在兄弟节点中的位置 */
  siblingIndex: number;
  /** 父行（根为 null） */
  parent: TreeRow | null;
  /** 是否有子节点 */
  hasChildren: boolean;
  /** 是否已展开 */
  expanded: boolean;
}

/** 虚拟树形配置 */
export interface TreeBoxOptions<V extends TreeView> extends Omit<
  ListBoxOptions<V>,
  'listview' | 'templates' | 'type' | 'direction'
> {
  /** 虚拟树形组件 */
  treeview: Constructor<V>;
  /**
   * 模板
   * @tip 行通过 template 选择模板，未提供 template 时使用第一个键
   */
  templates: Record<CargoGuiURI, Constructor<ListItem>>;
  /** 行 → 模板资源标识 */
  template?: (row: TreeRow) => CargoGuiURI;
  /** 行高预估 */
  estimate?: (row: TreeRow) => number;
  /**
   * 默认行高
   * @tip 未提供 estimate 或 estimate 返回空时使用（默认 60），真实高度会在绑定后回填
   */
  estimatedItemSize?: number;
  /**
   * 初始展开深度
   * @tip 深度小于该值的节点默认展开（默认 0，即仅显示根行）；节点显式设置的 expanded 优先
   */
  initExpandDepth?: number;
  /** 类型（树形视图仅支持垂直） */
  type?: 'vertical';
  /** 方向（树形视图仅支持正向） */
  direction?: 'forward';
}
