/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { _decorator, UITransform } from 'cc';

import { ListItem } from './list-item';

const { ccclass } = _decorator;

/**
 * 水平虚拟列表子项
 */
@ccclass('HorizontalListItem')
export abstract class HorizontalListItem extends ListItem {
  /** 获取真实尺寸 */
  public override getMeasuredSize(): number {
    return this.node.getComponent(UITransform)!.width;
  }
}
