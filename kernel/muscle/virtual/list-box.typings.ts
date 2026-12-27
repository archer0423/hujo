/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Constructor, Node } from 'cc';

import type { CargoGuiURI } from '../../knot/gui/gui.typings';
import type { ListItem } from './list-item';
import type { ListView } from './list-view';

/** 从虚拟列表组件中提取数据类型 */
export type ListViewData<V> = V extends ListView<infer T> ? T : any;

/** 虚拟列表配置 */
export interface ListBoxOptions<V extends ListView<any> = ListView<any>, T = ListViewData<V>> {
  /** 虚拟列表组件 */
  listview: Constructor<V>;
  /** 模板 */
  templates: Record<CargoGuiURI, Constructor<ListItem<T>>>;
  /** 类型 */
  type: 'vertical' | 'horizontal';
  /** 方向 */
  direction: 'forward' | 'backward';
  /** 视窗节点 */
  viewport: Node;
  /** 子项间隔 */
  spacing?: number;
  /** 内边距 */
  paddings?: [number, number];
  /**
   * 缓冲条数
   * @tip 指视图可见区域开始和结束处各自预留的子项数量，因此实际上有 `visibles + 2 * buffer` 个子项 */
  buffer?: number;
  /**
   * 摩擦系数
   * @tip 值越大衰减越快
   */
  friction?: number;
  /**
   * 回弹系数
   * @tip 值越大回弹越厉害
   */
  bounce?: number;
}
