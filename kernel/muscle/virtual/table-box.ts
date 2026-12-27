/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { UITransform } from 'cc';

import { SetProperty } from '../../skill/dict';
import type { TableBoxOptions } from './table-box.typings';
import type { TableView } from './table-view';

/**
 * 创建虚拟表格
 * @param options 配置
 */
export function TableBox<V extends TableView<any>>(options: TableBoxOptions<V>): V {
  const { viewport, tableview } = options;
  if (!viewport.getComponent(UITransform)) {
    throw 'viewport 必须挂载 UITransform 组件';
  }

  let view = viewport.getComponent(tableview);
  if (!view) {
    viewport.active = false;
    view = viewport.addComponent(tableview);
    SetProperty(view, '_options', options);
    viewport.active = true;
  }

  return view;
}
