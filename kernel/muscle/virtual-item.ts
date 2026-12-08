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

import Muscle from './muscle';

const { ccclass } = _decorator;

/** 虚拟列表项 */
@ccclass('VirtualItem')
export abstract class VirtualItem<TData = any> extends Muscle {
  /** 索引 */
  public index: number = -1;

  /**
   * 绑定数据并刷新 UI
   */
  public abstract onBind(data: TData, index: number): void;

  /**
   * 回收前清理（可选）
   */
  public onRecycle(): void {}

  /**
   * 获取当前节点真实高度。
   * 若含动态 Label / Layout，建议由列表在下一帧或布局更新后调用。
   */
  public getMeasuredHeight(): number {
    const ui = this.node.getComponent(UITransform);
    return ui ? Math.max(1, ui.height) : 128;
  }
}
