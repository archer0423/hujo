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

import type { ListBoxOptions, ListViewData } from './list-box.typings';
import type { TableView } from './table-view';

/** 虚拟表格配置 */
export interface TableBoxOptions<V extends TableView<any> = TableView<any>, T = ListViewData<V>>
  extends Omit<ListBoxOptions<V, T>, 'listview'> {
  /** 虚拟表格组件 */
  tableview: Constructor<V>;
  /**
   * 子项增长方向
   * @tip 正方向（forward）：水平组件从上到下填满一列，垂直组件从左到右填满一行；反方向（backward）则相反
   */
  growth?: 'forward' | 'backward';
  /**
   * 单行或单列所能承载的子项数量
   * @tip 水平组件表示一列的子项数，垂直组件表示一行的子项数
   */
  perLine?: number;
}
