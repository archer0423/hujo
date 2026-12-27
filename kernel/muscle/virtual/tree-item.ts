/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { _decorator } from 'cc';

import { VerticalListItem } from './list-item-v.impl';
import type { TreeRow } from './tree-box.typings';
import type { TreeView } from './tree-view';

const { ccclass } = _decorator;

/**
 * 虚拟树形子项
 * @tip 必须挂在模板根节点上
 */
@ccclass('TreeItem')
export abstract class TreeItem<T = any> extends VerticalListItem<TreeRow<T>> {
  /** 所属树形视图（绑定节点时注入） */
  public tree!: TreeView<T>;
  /** 当前行 */
  public row!: TreeRow<T>;

  public override sync(data: TreeRow<T>, index: number): void {
    this.index = index;
    this.row = data;
    this.onSync(this.row);
  }

  /**
   * 根据行数据刷新表现（缩进、箭头、展开态等）
   * @param row 行
   */
  public abstract onSync(row: TreeRow<T>): void;

  /** 切换展开状态（供模板内按钮直接调用） */
  public toggle(): void {
    this.tree.toggle(this.row.key);
  }
}
