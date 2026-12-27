/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Node } from 'cc';
import { _decorator, UITransform } from 'cc';

import { Clamp } from '../../skill/digit';
import { ListView } from './list-view';

const { ccclass } = _decorator;

/**
 * 垂直反向虚拟列表组件
 */
@ccclass('VerticalBackwardListView')
export abstract class VerticalBackwardListView<T = any> extends ListView<T> {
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
    return -this._scrollOffset + this._vui.height;
  }

  protected override _translate(i: number, node: Node): void {
    // content 锚点 y = 0 (底部为 0)，节点向上延伸
    const startY = this._itemLocs[i] + this._scrollOffset;
    const { anchorY, height } = node.getComponent(UITransform)!;
    const posY = startY + (1 - anchorY) * height;
    node.setPosition(0, posY);
  }

  protected override _getMoveDelta(_x: number, y: number): number {
    return this._lastTouch[1] - y;
  }

  protected override _getScrollDelta(_x: number, y: number): number {
    return y * 0.1;
  }

  protected override _clampSrollOffset(offset: number): number {
    return Clamp(-offset, -this._getMaxScrollOffset(), 0);
  }

  protected override _isBounceStart() {
    return this._scrollOffset > 0;
  }

  protected override _isBounceEnd(): boolean {
    return this._scrollOffset < -this._getMaxScrollOffset();
  }

  protected override _onBounceStart(dt: number): void {
    const diff = -this._scrollOffset;
    this._scrollOffset += diff * Math.min(1, this._options.bounce! * dt * 0.1);
    if (Math.abs(this._scrollOffset) < 0.2) {
      this._scrollOffset = 0;
    }
    this._velocity = 0;
  }

  protected override _onBounceEnd(dt: number): void {
    const maxOffset = this._getMaxScrollOffset();
    const diff = -maxOffset - this._scrollOffset;
    this._scrollOffset += diff * Math.min(1, this._options.bounce! * dt * 0.1);
    if (Math.abs(this._scrollOffset + maxOffset) < 0.2) {
      this._scrollOffset = -maxOffset;
    }
    this._velocity = 0;
  }

  public override getViewStartIndex(): number {
    return this._findStartIndex(-this._scrollOffset);
  }
}
