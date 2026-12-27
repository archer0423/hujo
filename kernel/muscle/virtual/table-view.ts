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
import { ListItem } from './list-item';
import { ListView } from './list-view';
import type { TableBoxOptions } from './table-box.typings';

const { ccclass } = _decorator;

/**
 * 虚拟表格组件
 * @tip 在虚拟列表的基础上按行/列分组，主轴方向排列行/列，交叉轴方向排列行/列内的子项
 */
@ccclass('TableView')
export abstract class TableView<T = any> extends ListView<T> {
  // public

  /** 单行或单列承载的子项数量 */
  public get perLine(): number {
    return this._perLine;
  }
  public set perLine(v: number) {
    const next = Math.max(1, v | 0);
    if (next === this._perLine) {
      return;
    }
    this._perLine = next;
    this._tableOptions.perLine = next;
    if (!this._vui) {
      return;
    }
    this._dirtyLayout = true;
    this._rebuild(0);
    this._refreshVisible(true);
  }

  /** 子项增长方向 */
  public get growth(): 'forward' | 'backward' {
    return this._growth > 0 ? 'forward' : 'backward';
  }
  public set growth(v: 'forward' | 'backward') {
    const next = v === 'backward' ? -1 : 1;
    if (next === this._growth) {
      return;
    }
    this._growth = next;
    this._tableOptions.growth = this.growth;
    this._refreshVisible(false);
  }

  public override getViewStartIndex(): number {
    return this._findStartIndex(this._getViewStart());
  }

  // protected

  /** 配置 */
  protected get _tableOptions(): TableBoxOptions<this, T> {
    return this._options as unknown as TableBoxOptions<this, T>;
  }

  /** 单行或单列承载的子项数量 */
  protected _perLine: number = 1;
  /** 子项增长方向：1 为正方向，-1 为反方向 */
  protected _growth: 1 | -1 = 1;
  /** 行/列尺寸 */
  protected _lineSizes: number[] = [];
  /** 行/列位置 */
  protected _lineLocs: number[] = [];
  /** 行/列数量 */
  protected _lineCount: number = 0;

  protected override async onLoad() {
    const options = this._tableOptions;
    options.growth ??= 'forward';
    options.perLine ??= 1;
    this._growth = options.growth === 'backward' ? -1 : 1;
    this._perLine = Math.max(1, options.perLine | 0);
    return super.onLoad();
  }

  protected override _prepare(): void {
    const [ps, pe] = this._options.paddings!;
    const { width: vw, height: vh } = this._vui;

    if (this._options.type === 'horizontal') {
      this._cui.height = vh - ps - pe;
      if (this._options.direction === 'forward') {
        this._cui.setAnchorPoint(0, 0.5);
        this._content.x = -vw * 0.5 + ps;
      } else {
        this._cui.setAnchorPoint(1, 0.5);
        this._content.x = vw * 0.5 - pe;
      }
    } else {
      this._cui.width = vw;
      if (this._options.direction === 'forward') {
        this._cui.setAnchorPoint(0.5, 1);
        this._content.y = vh * 0.5 - ps;
      } else {
        this._cui.setAnchorPoint(0.5, 0);
        this._content.y = -vh * 0.5 + ps;
      }
    }
  }

  protected override _updateContentSize(): void {
    if (this._options.type === 'horizontal') {
      this._cui.width = Math.max(this._vui.width, this._totalSize);
    } else {
      this._cui.height = Math.max(this._vui.height, this._totalSize);
    }
  }

  protected override _getMaxScrollOffset(): number {
    const viewSize = this._options.type === 'horizontal' ? this._vui.width : this._vui.height;
    return Math.max(0, this._totalSize - viewSize);
  }

  protected override _getViewEnd(): number {
    if (this._options.type === 'horizontal') {
      return -this._scrollOffset + this._vui.width;
    }
    return this._getViewStart() + this._vui.height;
  }

  protected override _clampSrollOffset(offset: number): number {
    const max = this._getMaxScrollOffset();
    const forwardVertical =
      this._options.type === 'vertical' && this._options.direction === 'forward';
    return forwardVertical ? Clamp(offset, 0, max) : Clamp(-offset, -max, 0);
  }

  protected override _isBounceStart(): boolean {
    const forwardVertical =
      this._options.type === 'vertical' && this._options.direction === 'forward';
    return forwardVertical ? this._scrollOffset < 0 : this._scrollOffset > 0;
  }

  protected override _isBounceEnd(): boolean {
    const max = this._getMaxScrollOffset();
    const forwardVertical =
      this._options.type === 'vertical' && this._options.direction === 'forward';
    return forwardVertical ? this._scrollOffset > max : this._scrollOffset < -max;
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
    const max = this._getMaxScrollOffset();
    const target =
      this._options.type === 'vertical' && this._options.direction === 'forward' ? max : -max;
    const diff = target - this._scrollOffset;
    this._scrollOffset += diff * Math.min(1, this._options.bounce! * dt * 0.1);
    if (Math.abs(this._scrollOffset - target) < 0.2) {
      this._scrollOffset = target;
    }
    this._velocity = 0;
  }

  protected override _getMoveDelta(x: number, y: number): number {
    if (this._options.type === 'vertical') {
      return this._lastTouch[1] - y;
    }
    return this._options.direction === 'forward' ? this._lastTouch[0] - x : x - this._lastTouch[0];
  }

  protected override _getScrollDelta(_x: number, y: number): number {
    if (this._options.type === 'vertical') {
      return y * 0.1;
    }
    return this._options.direction === 'forward' ? -y * 0.1 : y * 0.1;
  }

  protected override _translate(i: number, node: Node): void {
    const { width, height, anchorX, anchorY } = node.getComponent(UITransform)!;
    const loc = this._itemLocs[i] ?? 0;
    const forward = this._options.direction === 'forward';
    let x = 0;
    let y = 0;

    if (this._options.type === 'horizontal') {
      const startX = forward ? loc + this._scrollOffset : -loc - this._scrollOffset;
      x = forward ? startX + anchorX * width : startX - (1 - anchorX) * width;
      y = this._getCrossOffset(i, height, anchorY, true);
    } else {
      const startY = forward ? -loc + this._scrollOffset : loc + this._scrollOffset;
      y = forward ? startY - (1 - anchorY) * height : startY + (1 - anchorY) * height;
      x = this._getCrossOffset(i, width, anchorX, false);
    }

    node.setPosition(x, y);
  }

  protected override _rebuild(fromIndex: number): void {
    const len = this._data.length;
    const perLine = this._perLine;

    if (len === 0) {
      this._itemLocs = [];
      this._lineSizes = [];
      this._lineLocs = [];
      this._lineCount = 0;
      this._totalSize = 0;
      this._updateContentSize();
      return;
    }

    const lineCount = Math.ceil(len / perLine);
    this._lineCount = lineCount;
    if (this._lineSizes.length !== lineCount) {
      this._lineSizes.length = lineCount;
    }
    if (this._lineLocs.length !== lineCount) {
      this._lineLocs.length = lineCount;
    }
    if (this._itemLocs.length !== len) {
      this._itemLocs.length = len;
    }

    const { spacing, paddings } = this._options;
    const startLine = Clamp(Math.floor(fromIndex / perLine), 0, lineCount - 1);

    for (let line = startLine; line < lineCount; line++) {
      const from = line * perLine;
      const to = Math.min(from + perLine, len);
      let size = 0;
      for (let i = from; i < to; i++) {
        if (this._itemSizes[i] === undefined) {
          this._itemSizes[i] = this._getEstimatedSize(i);
        }
        size = Math.max(size, this._itemSizes[i]);
      }
      this._lineSizes[line] = size;
    }

    if (startLine === 0) {
      this._lineLocs[0] = paddings![0];
    }
    for (let line = Math.max(1, startLine); line < lineCount; line++) {
      this._lineLocs[line] = this._lineLocs[line - 1] + this._lineSizes[line - 1] + spacing!;
    }

    this._totalSize = this._lineLocs[lineCount - 1] + this._lineSizes[lineCount - 1] + paddings![1];

    for (let i = fromIndex; i < len; i++) {
      this._itemLocs[i] = this._lineLocs[Math.floor(i / perLine)];
    }

    this._updateContentSize();
  }

  protected override _findStartIndex(offset: number): number {
    const len = this._data.length;
    if (len === 0) {
      return 0;
    }
    return Math.min(this._findStartLine(offset) * this._perLine, len - 1);
  }

  protected override _findEndIndex(offset: number): number {
    const len = this._data.length;
    if (len === 0) {
      return 0;
    }
    return Math.min((this._findEndLine(offset) + 1) * this._perLine - 1, len - 1);
  }

  protected override _measureAndAdjustActiveItems(): void {
    if (this._activeNodes.size === 0) {
      return;
    }

    const perLine = this._perLine;
    let minChangedLine = Infinity;

    for (const [idx, node] of this._activeNodes) {
      const itemComp = node.getComponent(ListItem) || node.getComponentInChildren(ListItem);
      if (!itemComp) {
        continue;
      }

      const measured = itemComp.getMeasuredSize();
      if (Math.abs(measured - (this._itemSizes[idx] ?? 0)) > 0.5) {
        this._itemSizes[idx] = measured;
        const line = Math.floor(idx / perLine);
        if (line < minChangedLine) {
          minChangedLine = line;
        }
      }
    }

    if (minChangedLine === Infinity) {
      return;
    }

    const anchorLine = Math.floor(this._findStartIndex(this._getViewStart()) / perLine);
    const oldSizes = this._lineSizes.slice(0, anchorLine);

    this._rebuild(minChangedLine * perLine);

    let anchorDelta = 0;
    const to = Math.min(anchorLine, this._lineSizes.length);
    for (let line = minChangedLine; line < to; line++) {
      anchorDelta += this._lineSizes[line] - (oldSizes[line] ?? 0);
    }

    if (Math.abs(anchorDelta) > 0.5) {
      this._scrollOffset = this._clampSrollOffset(this._scrollOffset + anchorDelta);
    }
    this._refreshVisible(false);
  }

  /** 获取主轴方向视图开始处的偏移 */
  protected _getViewStart(): number {
    if (this._options.type === 'vertical') {
      return this._options.direction === 'forward' ? this._scrollOffset : -this._scrollOffset;
    }
    return -this._scrollOffset;
  }

  /**
   * 获取子项在行/列内的交叉轴偏移
   * @param index 子项索引
   * @param size 子项交叉轴尺寸
   * @param anchor 子项交叉轴锚点
   * @param horizontal 是否为水平组件
   */
  protected _getCrossOffset(
    index: number,
    size: number,
    anchor: number,
    horizontal: boolean
  ): number {
    const perLine = this._perLine;
    // const line = Math.floor(index / perLine);
    const slot = index % perLine;
    // 反方向按满行/满列槽位倒序，末行/末列不满时也保持从远端开始排列
    const order = this._growth > 0 ? slot : perLine - 1 - slot;
    const step = size + this._options.spacing!;

    if (horizontal) {
      const top = this._cui.height * 0.5;
      const edge = top - order * step;
      return edge - (1 - anchor) * size;
    }

    const left = -this._cui.width * 0.5;
    const edge = left + order * step;
    return edge + anchor * size;
  }

  /** 查找可见范围内的开始行/列 */
  protected _findStartLine(offset: number): number {
    const count = this._lineCount;
    if (count === 0) {
      return 0;
    }

    let low = 0;
    let high = count - 1;
    let ans = count - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const bottom = this._lineLocs[mid] + this._lineSizes[mid];
      if (bottom > offset) {
        ans = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return ans;
  }

  /** 查找可见范围内的结束行/列 */
  protected _findEndLine(offset: number): number {
    const count = this._lineCount;
    if (count === 0) {
      return -1;
    }

    let low = 0;
    let high = count - 1;
    let ans = count - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this._lineLocs[mid] >= offset) {
        ans = mid - 1;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return Clamp(ans, 0, count - 1);
  }
}
