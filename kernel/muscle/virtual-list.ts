/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import {
  _decorator,
  clamp,
  EventMouse,
  EventTouch,
  game,
  instantiate,
  math,
  Node,
  Prefab,
  tween,
  UITransform,
} from 'cc';

import Muscle from './muscle';
import { VirtualItem } from './virtual-item';

const { ccclass, property } = _decorator;

/** 虚拟列表 */
@ccclass('VirtualList')
export class VirtualList<TData = any> extends Muscle {
  // property

  @property({ type: Node, tooltip: '视口节点 (需带 UITransform，建议带 Mask)' })
  public viewport: Node | null = null;

  @property({ type: Node, tooltip: '内容容器 (需带 UITransform，锚点建议 y=1)' })
  public content: Node | null = null;

  @property({ type: Prefab, tooltip: '列表项预制体 (根节点或子节点需挂载 VirtualItem)' })
  public itemPrefab: Prefab | null = null;

  @property({ tooltip: '预估单条高度 (像素)' })
  public estimatedHeight: number = 120;

  @property({ tooltip: '条目间距 (像素)' })
  public spacing: number = 10;

  @property({ tooltip: '上下缓冲条数' })
  public bufferCount: number = 2;

  @property({ tooltip: '惯性衰减系数 (越大停得越快，建议 4~10)' })
  public friction: number = 6;

  @property({ tooltip: '超界回弹刚度 (建议 120~240)' })
  public bounceStiffness: number = 180;

  // public

  /**
   * 设置全量数据并刷新列表
   */
  public setData(data: TData[], keepScroll: boolean = false): void {
    const prevOffset = this._scrollOffset;
    this._data = data ?? [];
    const len = this._data.length;

    this._itemHeights = new Array<number>(len);
    for (let i = 0; i < len; i++) {
      this._itemHeights[i] = this.estimatedHeight;
    }

    this._rebuildTops(0);

    if (keepScroll) {
      this._scrollOffset = math.clamp(prevOffset, 0, this.getMaxScrollOffset());
    } else {
      this._scrollOffset = 0;
      this._velocity = 0;
    }

    this._recycleAll();
    this._refreshVisible(true);
  }

  /**
   * 滚动到指定索引
   */
  public scrollToIndex(index: number, duration: number = 0): void {
    if (this._data.length === 0) return;

    if (duration === 0) {
      const clamped = clamp(index, 0, this._data.length - 1);
      const target = this._itemTops[clamped] ?? 0;
      this._scrollOffset = clamp(target, 0, this.getMaxScrollOffset());
      this._velocity = 0;
      this._refreshVisible(false);
    } else {
      const clamped = clamp(index, 0, this._data.length - 1);
      const target = this._itemTops[clamped] ?? 0;
      const offset = clamp(target, 0, this.getMaxScrollOffset());
      this._velocity = 0;
      tween({ offset: this._scrollOffset })
        .to(
          duration,
          { offset },
          {
            easing: 'expoOut',
            onUpdate: (target) => {
              this._scrollOffset = target!.offset;
              this._velocity = 0;
              this._refreshVisible(false);
            },
          },
        )
        .start();
    }
  }

  public getMaxScrollOffset(): number {
    return Math.max(0, this._totalHeight - this._viewportHeight);
  }

  public cleanup() {
    this._recycleAll();
    for (const [idx, node] of this._pool.entries()) {
      node.destroy();
    }
    this._pool = [];
  }

  // protected

  protected override onLoad(): void {
    if (!this.viewport || !this.content || !this.itemPrefab) {
      console.error('[VirtualList] 请绑定 viewport、content 和 itemPrefab');
      return;
    }
    const vpUI = this.viewport.getComponent(UITransform);
    if (vpUI) {
      this._viewportHeight = vpUI.height;
    }
    this._registerEvents();
  }

  protected override onDestroy(): void {
    this.cleanup();
    this._unregisterEvents();
  }

  protected override lateUpdate(dt: number): void {
    if (!this.viewport || !this.content) return;

    const vpUI = this.viewport.getComponent(UITransform);
    if (vpUI && vpUI.height > 0) {
      this._viewportHeight = vpUI.height;
    }

    if (this._dirtyLayout) {
      this._dirtyLayout = false;
      this._measureAndAdjustActiveItems();
    }

    if (!this._isDragging) {
      const maxOffset = this.getMaxScrollOffset();
      let moved = false;

      // 超界弹性回弹
      if (this._scrollOffset < 0) {
        const diff = 0 - this._scrollOffset;
        this._scrollOffset += diff * Math.min(1, this.bounceStiffness * dt * 0.1);
        if (Math.abs(this._scrollOffset) < 0.2) this._scrollOffset = 0;
        this._velocity = 0;
        moved = true;
      } else if (this._scrollOffset > maxOffset) {
        const diff = maxOffset - this._scrollOffset;
        this._scrollOffset += diff * Math.min(1, this.bounceStiffness * dt * 0.1);
        if (Math.abs(this._scrollOffset - maxOffset) < 0.2) this._scrollOffset = maxOffset;
        this._velocity = 0;
        moved = true;
      } else if (Math.abs(this._velocity) > 0.5) {
        this._scrollOffset += this._velocity * dt;
        this._velocity *= Math.exp(-this.friction * dt);
        moved = true;
      } else {
        this._velocity = 0;
      }

      if (moved) {
        this._refreshVisible(false);
      }
    }
  }

  // private

  private _data: TData[] = [];
  private _itemHeights: number[] = [];
  private _itemTops: number[] = [];
  private _totalHeight: number = 0;

  /** 当前滚动偏移：0 表示顶部对齐，最大为 maxScrollOffset */
  private _scrollOffset: number = 0;
  /** 惯性速度 (px/s，向下拖动时为负、向上拖动时为正，与 _scrollOffset 变化方向一致) */
  private _velocity: number = 0;
  private _isDragging: boolean = false;
  private _lastTouchY: number = 0;

  /** 当前已激活的节点映射：dataIndex -> Node */
  private _activeNodes: Map<number, Node> = new Map();
  /** 复用池 */
  private _pool: Node[] = [];

  private _viewportHeight: number = 600;
  private _dirtyLayout: boolean = false;

  private _registerEvents(): void {
    if (!this.viewport) return;
    this.viewport.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
    this.viewport.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
    this.viewport.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    this.viewport.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    this.viewport.on(Node.EventType.MOUSE_WHEEL, this._onMouseWheel, this);
  }

  private _unregisterEvents(): void {
    if (!this.viewport || !this.viewport.isValid) return;
    this.viewport.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
    this.viewport.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
    this.viewport.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    this.viewport.off(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    this.viewport.off(Node.EventType.MOUSE_WHEEL, this._onMouseWheel, this);
  }

  private _onTouchStart(event: EventTouch): void {
    this._isDragging = true;
    this._velocity = 0;
    this._lastTouchY = event.getUILocation().y;
  }

  private _onTouchMove(event: EventTouch): void {
    if (!this._isDragging) return;
    const y = event.getUILocation().y;
    // 手指向上滑 (y 增大)，列表向下滚，_scrollOffset 增加
    const deltaY = this._lastTouchY - y;
    this._lastTouchY = y;

    const maxOffset = this.getMaxScrollOffset();
    // 边界阻尼
    if (
      (this._scrollOffset <= 0 && deltaY < 0) ||
      (this._scrollOffset >= maxOffset && deltaY > 0)
    ) {
      this._scrollOffset -= deltaY * 0.35;
    } else {
      this._scrollOffset -= deltaY;
    }

    const dt = Math.max(game.deltaTime, 1 / 120);
    this._velocity = (-deltaY / dt) * 0.65 + this._velocity * 0.35;

    this._refreshVisible(false);
  }

  private _onTouchEnd(_event: EventTouch): void {
    this._isDragging = false;
  }

  private _onMouseWheel(event: EventMouse): void {
    const scrollY = event.getScrollY(); // 向上滚轮通常为正
    this._scrollOffset = math.clamp(
      this._scrollOffset - scrollY * 0.1,
      0,
      this.getMaxScrollOffset(),
    );
    this._velocity = 0.1;
    this._refreshVisible(false);
  }

  /**
   * 从 fromIndex 开始重算累计顶部偏移与总高度
   */
  private _rebuildTops(fromIndex: number): void {
    const len = this._data.length;
    if (len === 0) {
      this._itemTops = [];
      this._totalHeight = 0;
      this._updateContentHeight();
      return;
    }

    if (this._itemTops.length !== len) {
      this._itemTops = new Array<number>(len);
    }

    const start = math.clamp(fromIndex, 0, len - 1);
    if (start === 0) {
      this._itemTops[0] = 0;
    }

    for (let i = Math.max(1, start); i < len; i++) {
      this._itemTops[i] = this._itemTops[i - 1] + this._itemHeights[i - 1] + this.spacing;
    }

    this._totalHeight = this._itemTops[len - 1] + this._itemHeights[len - 1];
    this._updateContentHeight();
  }

  private _updateContentHeight(): void {
    if (!this.content) return;
    const ui = this.content.getComponent(UITransform);
    if (ui) {
      ui.height = Math.max(this._viewportHeight, this._totalHeight);
    }
  }

  /**
   * 二分查找：找到首个 bottom > offset 的条目索引
   */
  private _findStartIndex(offset: number): number {
    const len = this._data.length;
    if (len === 0) return 0;
    let low = 0;
    let high = len - 1;
    let ans = len - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const bottom = this._itemTops[mid] + this._itemHeights[mid];
      if (bottom > offset) {
        ans = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return ans;
  }

  /**
   * 二分查找：找到首个 top >= viewEnd 的前一项索引
   */
  private _findEndIndex(viewEnd: number): number {
    const len = this._data.length;
    if (len === 0) return -1;
    let low = 0;
    let high = len - 1;
    let ans = len - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this._itemTops[mid] >= viewEnd) {
        ans = mid - 1;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return math.clamp(ans, 0, len - 1);
  }

  /**
   * 刷新可见区间、复用节点与坐标摆放
   */
  private _refreshVisible(forceBind: boolean): void {
    if (!this.content) return;
    const len = this._data.length;
    if (len === 0) {
      this._recycleAll();
      return;
    }

    const viewStart = this._scrollOffset;
    const viewEnd = this._scrollOffset + this._viewportHeight;

    const rawStart = this._findStartIndex(viewStart);
    const rawEnd = this._findEndIndex(viewEnd);

    const startIdx = Math.max(0, rawStart - this.bufferCount);
    const endIdx = Math.min(len - 1, rawEnd + this.bufferCount);

    // 1. 回收不在 [startIdx, endIdx] 的节点
    for (const [idx, node] of this._activeNodes.entries()) {
      if (idx < startIdx || idx > endIdx) {
        this._recycleNode(idx, node);
      }
    }

    // 2. 绑定并放置可见节点
    // 假设 content 锚点 y = 1 (顶部为 0)，节点向下延伸故 y 为负值 (以节点中心为锚点时需减一半高)
    const contentUI = this.content.getComponent(UITransform);
    const contentAnchorY = contentUI ? contentUI.anchorY : 1;
    const topOriginY = (1 - contentAnchorY) * (contentUI ? contentUI.height : this._totalHeight);

    for (let i = startIdx; i <= endIdx; i++) {
      let node = this._activeNodes.get(i);
      let isNewBind = false;

      if (!node) {
        node = this._obtainNode();
        this._activeNodes.set(i, node);
        isNewBind = true;
      }

      if (isNewBind || forceBind) {
        const itemComp = node.getComponent(VirtualItem) || node.getComponentInChildren(VirtualItem);
        if (itemComp) {
          itemComp.index = i;
          itemComp.onBind(this._data[i], i);
        }
        this._dirtyLayout = true;
      }

      const nodeUI = node.getComponent(UITransform);
      const nodeH = nodeUI ? nodeUI.height : this._itemHeights[i];
      const nodeAnchorY = nodeUI ? nodeUI.anchorY : 0.5;

      // 条目顶部相对视口顶部的偏移为 (_itemTops[i] - _scrollOffset)
      // 若 content 固定在视口顶部 (y=0)，则条目顶部在 content 坐标系下的 y 为 -(_itemTops[i] - _scrollOffset)
      const itemTopInContent = topOriginY - (this._itemTops[i] - this._scrollOffset);
      const posY = itemTopInContent - (1 - nodeAnchorY) * nodeH;

      node.setPosition(0, posY, 0);
    }
  }

  /**
   * 回填激活节点的真实高度，并修正后续坐标与视口锚点防跳动
   */
  private _measureAndAdjustActiveItems(): void {
    let minChangedIndex = Infinity;
    let anchorDelta = 0;
    const anchorIndex = this._findStartIndex(this._scrollOffset);

    for (const [idx, node] of this._activeNodes.entries()) {
      const itemComp = node.getComponent(VirtualItem) || node.getComponentInChildren(VirtualItem);
      if (!itemComp) continue;

      const measured = itemComp.getMeasuredHeight();
      const oldH = this._itemHeights[idx];
      const delta = measured - oldH;

      if (Math.abs(delta) > 0.5) {
        this._itemHeights[idx] = measured;
        if (idx < minChangedIndex) {
          minChangedIndex = idx;
        }
        // 若变高/变矮发生在当前视口顶部上方，补偿 _scrollOffset 防止画面跳动
        if (idx < anchorIndex) {
          anchorDelta += delta;
        }
      }
    }

    if (minChangedIndex < Infinity) {
      this._rebuildTops(minChangedIndex);
      if (Math.abs(anchorDelta) > 0.5) {
        this._scrollOffset = Math.max(0, this._scrollOffset + anchorDelta);
      }
      this._refreshVisible(false);
    }
  }

  private _obtainNode(): Node {
    let node = this._pool.pop();
    if (!node || !node.isValid) {
      node = instantiate(this.itemPrefab!);
      this.content!.addChild(node);
    }
    node.active = true;
    return node;
  }

  private _recycleNode(index: number, node: Node): void {
    this._activeNodes.delete(index);
    if (!node || !node.isValid) return;
    const itemComp = node.getComponent(VirtualItem) || node.getComponentInChildren(VirtualItem);
    itemComp?.onRecycle();
    node.active = false;
    this._pool.push(node);
  }

  private _recycleAll(): void {
    for (const [idx, node] of this._activeNodes.entries()) {
      this._recycleNode(idx, node);
    }
    this._activeNodes.clear();
  }
}
