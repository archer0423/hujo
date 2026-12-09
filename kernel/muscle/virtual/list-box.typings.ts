/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Constructor, Node } from 'cc';

import { CargoGuiURI } from '../../knot/gui/gui.typings';
import { ListItem } from './list-item';
import { ListView } from './list-view';

/** 虚拟列表配置 */
export interface ListBoxOptions<V extends ListView> {
  /** 虚拟列表组件 */
  listview: Constructor<V>;
  /** 模板 */
  templates: Record<CargoGuiURI, Constructor<ListItem>>;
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
  /** 缓冲条数 */
  buffer?: number;
  /** 阻尼系数 (值越大衰减越快) */
  friction?: number;
  /** 回弹系数（值越大回弹越大） */
  bounce?: number;
}
