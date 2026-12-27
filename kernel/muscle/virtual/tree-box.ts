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
import type { TreeBoxOptions } from './tree-box.typings';
import type { TreeView } from './tree-view';

/**
 * 创建虚拟树形视图
 * @param options 配置
 */
export function TreeBox<V extends TreeView<any>>(options: TreeBoxOptions<V>): V {
  const { viewport, treeview } = options;
  if (!viewport.getComponent(UITransform)) {
    throw 'viewport 必须挂载 UITransform 组件';
  }

  let view = viewport.getComponent(treeview);
  if (!view) {
    viewport.active = false;
    view = viewport.addComponent(treeview);
    SetProperty(view, '_options', options);
    viewport.active = true;
  }

  return view;
}
