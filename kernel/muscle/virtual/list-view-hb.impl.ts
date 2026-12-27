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
 * 水平反向虚拟列表组件
 */
@ccclass('HorizontalBackwardListView')
export abstract class HorizontalBackwardListView<T = any> extends ListView<T> {
  protected override _prepare(): void {
    const [ps, pe] = this._options.paddings!;
    const { width: vw, height: vh } = this._vui;
    this._cui.setAnchorPoint(1, 0.5);
    this._cui.height = vh - ps - pe;
    this._content.x = vw * 0.5 - pe;
  }

  protected override _getMaxScrollOffset(): number {
    return Math.max(0, this._totalSize - this._vui.width);
  }

  protected override _updateContentSize(): void {
    this._cui.width = Math.max(this._vui.width, this._totalSize);
  }

  protected override _getViewEnd(): number {
    return -this._scrollOffset + this._vui.width;
  }

  protected override _translate(i: number, node: Node): void {
    // content 锚点 x = 1 (右侧为 0)，节点向左延伸
    const startX = -this._itemLocs[i] - this._scrollOffset;
    const { anchorX, width } = node.getComponent(UITransform)!;
    const posX = startX - (1 - anchorX) * width;
    node.setPosition(posX, 0);
  }

  protected override _getMoveDelta(x: number, _y: number): number {
    return x - this._lastTouch[0];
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
