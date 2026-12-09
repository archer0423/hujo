/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { _decorator, Node, UITransform } from 'cc';

import { ListView } from './list-view';

const { ccclass } = _decorator;

/**
 * 垂直反向虚拟列表组件
 */
@ccclass('VerticalBackwardListView')
export abstract class VerticalBackwardListView extends ListView {
  protected override _prepare(): void {
    const [ps] = this._options.paddings!;
    const { width: vw, height: vh } = this._vui;
    this._cui.setAnchorPoint(0.5, 0);
    this._cui.width = vw;
    this._content.y = -vh * 0.5 + ps;
  }

  protected override _getMaxScrollOffset(): number {
    return Math.max(0, this._totalSize - this._vui.height);
  }

  protected override _updateContentSize(): void {
    this._cui.height = Math.max(this._vui.height, this._totalSize);
  }

  protected override _getViewEnd(): number {
    return this._scrollOffset + this._vui.height;
  }

  protected override _translate(i: number, node: Node): void {
    // content 锚点 y = 0 (底部为 0)，节点向上延伸
    const startY = this._itemLocs[i] + this._scrollOffset;
    const { anchorY, height } = node.getComponent(UITransform)!;
    const posY = startY + (1 - anchorY) * height;
    node.setPosition(0, posY);
  }

  protected override _getMoveDelta(x: number, y: number): number {
    return this._lastTouch[1] - y;
  }

  protected override _getScrollDelta(x: number, y: number): number {
    return y * 0.1;
  }
}
