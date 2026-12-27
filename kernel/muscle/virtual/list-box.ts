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
import type { ListBoxOptions } from './list-box.typings';
import type { ListView } from './list-view';

/**
 * 创建虚拟列表
 * @param options 配置
 */
export function ListBox<V extends ListView<any>>(options: ListBoxOptions<V>): V {
  const { viewport, listview } = options;
  if (!viewport.getComponent(UITransform)) {
    throw 'viewport 必须挂载 UITransform 组件';
  }

  let view = viewport.getComponent(listview);
  if (!view) {
    viewport.active = false;
    view = viewport.addComponent(listview);
    SetProperty(view, '_options', options);
    viewport.active = true;
  }

  return view;
}
