/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { EventMouse, EventTouch } from 'cc';
import { _decorator, game, Layers, Node, Tween, tween, UITransform } from 'cc';

import { ioc } from '../../core/ioc';
import { Cargo } from '../../knot/cargo/cargo';
import type { CargoGuiURI } from '../../knot/gui/gui.typings';
import { GetOwnKeys, GetProperty, SetProperty } from '../../skill/dict';
import { Clamp } from '../../skill/digit';
import { RemoveDuplicates, RemoveIndices } from '../../skill/list';
import { AttachComp } from '../../skill/nood';
import Muscle from '../muscle';
import type { ListBoxOptions } from './list-box.typings';
import { ListItem } from './list-item';

const { ccclass } = _decorator;

/**
 * 虚拟列表组件
 */
@ccclass('ListView')
export abstract class ListView<T = any> extends Muscle {
  // public

  /**
   * 同步数据
   * @param data 数据
   */
  public sync(data: T[], keepScroll: boolean = false): void {
    this._prepare();

    const prevOffset = this._scrollOffset;
    this._data = data ?? [];
    const len = this._data.length;

    this._itemSizes = Array.from<number>({ length: len });
    for (let i = 0; i < len; i++) {
      this._itemSizes[i] = this._getEstimatedSize(i);
    }

    this._rebuild(0);

    if (keepScroll) {
      this._scrollOffset = this._clampSrollOffset(prevOffset);
    } else {
      this._scrollOffset = 0;
      this._velocity = 0;
    }

    this._dirtyLayout = true;
    this._recycleAll();
    this._refreshVisible(true);
  }

  /**
   * 添加数据
   * @param items 数据
   */
  public append(...items: T[]) {
    this._data.push(...items);
    this.refresh();
  }

  /**
   * 添加数据
   * @param items 数据项
   */
  public remove(...items: number[]) {
    RemoveIndices(this._data, RemoveDuplicates(items) as number[]);
    this.refresh();
  }

  /**
   * 插入数据
   * @param index 插入索引
   * @param items 数据项
   */
  public insert(index: number, ...items: T[]) {
    this._data.splice(index, 0, ...items);
    this.refresh();
  }

  /**
   * 清空数据
   */
  public clear() {
    this._data = [];
    this._recycleAll();
    this.refresh();
  }

  /** 强制刷新 */
  public refresh() {
    this._rebuild(0);
    this._dirtyLayout = true;
    this._refreshVisible(true);
  }

  /**
   * 滑动到指定索引
   * @param index 索引
   * @param duration 用时
   */
  public scrollTo(index: number, duration: number = 0) {
    if (!this.__loaded) {
      return;
    }
    if (this._data.length === 0) {
      return;
    }

    if (duration === 0) {
      const clamped = Clamp(index, 0, this._data.length - 1);
      const target = this._itemLocs[clamped] ?? 0;
      this._scrollOffset = this._clampSrollOffset(target);
      this._velocity = 0;
      this._refreshVisible(false);
    } else {
      const clamped = Clamp(index, 0, this._data.length - 1);
      const target = this._itemLocs[clamped] ?? 0;
      const offset = this._clampSrollOffset(target);
      this._velocity = 0;
      tween({ offset: this._scrollOffset })
        .tag(0xff)
        .to(
          duration,
          { offset },
          {
            easing: 'expoOut',
            onUpdate: (t) => {
              this._scrollOffset = t!.offset;
              this._velocity = 0;
              this._refreshVisible(false);
            }
          }
        )
        .start();
    }
  }

  /**
   * 滑动到头部
   * @param duration 用时
   */
  public scrollToStart(duration: number = 0) {
    this.scrollTo(0, duration);
  }

  /**
   * 滑动到尾部
   * @param duration 用时
   */
  public scrollToEnd(duration: number = 0) {
    this.scrollTo(this._data.length - 1, duration);
  }

  /** 获取视图开始处的子项索引 */
  public abstract getViewStartIndex(): number;

  /** 获取视图结束处的子项索引 */
  public getViewEndIndex(): number {
    return this._findEndIndex(this._getViewEnd());
  }

  /** 摩擦系数 */
  public get friction() {
    return this._options.friction!;
  }
  public set friction(v: number) {
    this._options.friction = Clamp(v, 0, 10);
  }

  /** 缓冲条数 */
  public get buffer() {
    return this._options.buffer!;
  }
  public set buffer(v: number) {
    this._options.buffer = Clamp(v | 0, 0, 4);
  }

  /** 回弹系数 */
  public get bounce() {
    return this._options.bounce!;
  }
  public set bounce(v: number) {
    this._options.bounce = Math.max(v | 0, 0);
  }

  // protected

  /** 配置 */
  protected readonly _options!: ListBoxOptions<this, T>;
  /** 视窗节点 */
  protected _viewport!: Node;
  /** 内容节点 */
  protected _content!: Node;
  /** 视窗变换组件 */
  protected _vui!: UITransform;
  /** 内容变换组件 */
  protected _cui!: UITransform;
  /** 内容尺寸（高度或宽度） */
  protected _totalSize: number = 0;
  /** 当前滚动偏移 */
  protected _scrollOffset: number = 0;
  /** 当前滚动速度 */
  protected _velocity: number = 0;
  /** 是否拖拽中 */
  protected _isDragging: boolean = false;
  /** 布局脏标记 */
  protected _dirtyLayout: boolean = false;
  /** 当前已激活的节点映射：dataIndex -> Node */
  protected _activeNodes: Map<number, Node> = new Map();
  /** 对象池 */
  protected _pools: Map<string, Node[]> = new Map();
  /** 子项尺寸记录 */
  protected _itemSizes: number[] = [];
  /** 子项位置记录 */
  protected _itemLocs: number[] = [];
  /** 数据 */
  protected _data: T[] = [];
  /** 上次触摸点 */
  protected _lastTouch!: [number, number];

  protected override async onLoad() {
    this._options.paddings ??= [0, 0];
    this._options.spacing ??= 10;
    this._options.friction ??= 5;
    this._options.bounce ??= 64;
    this._options.buffer ??= 1;

    this._options.paddings[0] = Math.max(this._options.paddings[0] | 0, 0);
    this._options.paddings[1] = Math.max(this._options.paddings[1] | 0, 0);
    this._options.spacing = Math.max(this._options.spacing | 0, 0);
    this.friction = this._options.friction;
    this.bounce = this._options.bounce;
    this.buffer = this._options.buffer;

    const content = new Node('content');
    const cui = content.addComponent(UITransform);
    content.layer = Layers.BitMask.UI_2D;
    this._viewport = this._options.viewport;
    this._content = content;
    this._cui = cui;
    this._vui = this._viewport.getComponent(UITransform)!;
    this._viewport.addChild(content);

    this.__loaded = false;
    const keys = GetOwnKeys(this._options.templates) as CargoGuiURI[];
    const cargo = ioc.resolve(Cargo);
    await cargo.loadBatch(keys).then(() => {
      this.__loaded = true;
      keys.forEach((key) => {
        const items = [];
        const prefills = this._options.buffer! + 2;
        for (let i = 0; i < prefills; i++) {
          items.push(this._obtainNodeByUri(key, true));
        }
        this._pools.set(key, items);
      });
      this._prepare();
      if (this._data) {
        this.sync(this._data, false);
      }
    });

    return super.onLoad?.();
  }

  protected override onEnable(): void {
    this.__registerEvents();
    super.onEnable?.();
  }

  protected override onDisable(): void {
    this.__unregisterEvents();
    super.onDisable?.();
  }

  protected override onDestroy(): void {
    this.clear();
    this.__clean();
    super.onDestroy?.();
  }

  protected override lateUpdate(dt: number): void {
    if (!this.__loaded) {
      return;
    }

    if (this._dirtyLayout) {
      this._dirtyLayout = false;
      this._measureAndAdjustActiveItems();
    }

    if (!this._isDragging) {
      let moved = false;

      // 超界弹性回弹
      const { friction } = this._options;
      if (this._isBounceStart()) {
        this._onBounceStart(dt);
        moved = true;
      } else if (this._isBounceEnd()) {
        this._onBounceEnd(dt);
        moved = true;
      } else if (Math.abs(this._velocity) > 0.5) {
        this._scrollOffset += this._velocity * dt;
        this._velocity *= Math.exp(-friction! * dt);
        moved = true;
      } else {
        this._velocity = 0;
      }

      if (moved) {
        this._refreshVisible(false);
      }
    }

    super.lateUpdate?.(dt);
  }

  /** 是否符合开始处回弹 */
  protected abstract _isBounceStart(): boolean;

  /** 是否符合结束处回弹 */
  protected abstract _isBounceEnd(): boolean;

  /** 开始处回弹 */
  protected abstract _onBounceStart(dt: number): void;

  /** 结束处回弹 */
  protected abstract _onBounceEnd(dt: number): void;

  /** 回填激活节点的真实高度，并修正后续坐标与视口锚点防跳动 */
  protected _measureAndAdjustActiveItems() {
    let minChangedIndex = Infinity;
    let anchorDelta = 0;
    const anchorIndex = this._findStartIndex(-this._scrollOffset);
    for (const [idx, node] of this._activeNodes.entries()) {
      const itemComp = node.getComponent(ListItem) || node.getComponentInChildren(ListItem);
      if (!itemComp) {
        continue;
      }

      const measured = itemComp.getMeasuredSize();
      const prev = this._itemSizes[idx];
      const delta = measured - prev;

      if (Math.abs(delta) > 0.5) {
        this._itemSizes[idx] = measured;
        if (idx < minChangedIndex) {
          minChangedIndex = idx;
        }
        if (idx < anchorIndex) {
          anchorDelta += delta;
        }
      }
    }

    if (minChangedIndex < Infinity) {
      this._rebuild(minChangedIndex);
      if (Math.abs(anchorDelta) > 0.5) {
        this._scrollOffset = this._clampSrollOffset(this._scrollOffset + anchorDelta);
      }
      this._refreshVisible(false);
    }
  }

  /**
   * 刷新可见区间、复用节点与坐标摆放
   * @param forceBind 是否强制绑定
   */
  protected _refreshVisible(forceBind: boolean) {
    if (!this.__loaded) {
      return;
    }

    const len = this._data.length;
    if (len === 0) {
      this._recycleAll();
      return;
    }

    const rawStart = this.getViewStartIndex();
    const rawEnd = this.getViewEndIndex();
    const startIdx = Math.max(0, rawStart - this._options.buffer!);
    const endIdx = Math.min(len - 1, rawEnd + this._options.buffer!);

    // 1. 回收不在 [startIdx, endIdx] 的节点
    for (const [idx, node] of this._activeNodes.entries()) {
      if (idx < startIdx || idx > endIdx) {
        this._recycleNode(idx, node);
      }
    }

    // 2. 绑定并放置可见节点
    for (let i = startIdx; i <= endIdx; i++) {
      let node = this._activeNodes.get(i);
      let isNewBind = false;

      if (!node) {
        node = this._obtainNode(i);
        this._activeNodes.set(i, node);
        isNewBind = true;
      }

      if (isNewBind || forceBind) {
        const comp = node.getComponent(ListItem) as ListItem<T> | null;
        if (comp) {
          comp.index = i;
          comp.sync(this._data[i], i);
        }
        this._dirtyLayout = true;
      }

      this._translate(i, node);
    }
  }

  /**
   * 从开始索引开始重算累计偏移与总尺寸
   * @param fromIndex 开始索引
   */
  protected _rebuild(fromIndex: number) {
    const len = this._data.length;
    if (len === 0) {
      this._itemLocs = [];
      this._totalSize = 0;
    } else {
      if (this._itemLocs.length !== len) {
        this._itemLocs = Array.from<number>({ length: len });
      }

      const { spacing, paddings } = this._options;
      const start = Clamp(fromIndex, 0, len - 1);

      if (start === 0) {
        this._itemLocs[0] = paddings![0];
      }

      for (let i = Math.max(1, start); i < len; i++) {
        this._itemLocs[i] = this._itemLocs[i - 1] + this._itemSizes[i - 1] + spacing!;
      }

      this._totalSize = this._itemLocs[len - 1] + this._itemSizes[len - 1] + paddings![1];
    }

    this._updateContentSize();
  }

  /** 查找可见范围内的开始索引 */
  protected _findStartIndex(offset: number): number {
    const len = this._data.length;
    if (len === 0) {
      return 0;
    }
    let low = 0;
    let high = len - 1;
    let ans = len - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const bottom = this._itemLocs[mid] + this._itemSizes[mid];
      if (bottom > offset) {
        ans = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return ans;
  }

  /** 查找可见范围内的结束索引 */
  protected _findEndIndex(offset: number): number {
    const len = this._data.length;
    if (len === 0) {
      return 0;
    }
    let low = 0;
    let high = len - 1;
    let ans = len - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this._itemLocs[mid] >= offset) {
        ans = mid - 1;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return Clamp(ans, 0, len - 1);
  }

  /**
   * 根据预制体资源标识获取节点
   * @param uri 预制体资源标识
   * @returns
   */
  protected _obtainNodeByUri(uri: CargoGuiURI, prefill: boolean = false) {
    if (prefill) {
      const node = ioc.resolve(Cargo).instantiate(uri)!;
      AttachComp(node, this._options.templates[uri]);
      SetProperty(node, 'uri', uri);
      node.active = true;
      return node;
    }

    let node = this._pools.get(uri)!.pop();
    if (!node?.isValid) {
      node = ioc.resolve(Cargo).instantiate(uri)!;
      SetProperty(node, 'uri', uri);
      AttachComp(node, this._options.templates[uri]);
    }
    this._content.addChild(node);
    node.active = true;
    return node;
  }

  /**
   * 回收节点
   * @param index 索引
   * @param node 节点
   * @returns
   */
  protected _recycleNode(index: number, node: Node): void {
    this._activeNodes.delete(index);
    if (!node?.isValid) {
      return;
    }

    const uri = GetProperty<CargoGuiURI>(node, 'uri');
    if (!uri) {
      throw `非法的节点`;
    }

    const comp = node.getComponent(ListItem)!;
    comp.recycle();
    node.active = false;
    this._pools.get(uri)!.push(node);
  }

  /** 回收所有节点 */
  protected _recycleAll() {
    for (const [idx, node] of this._activeNodes.entries()) {
      this._recycleNode(idx, node);
    }
    this._activeNodes.clear();
  }

  /**
   * 触摸开始回调
   * @param event 触摸事件
   */
  protected _onTouchStart(event: EventTouch) {
    if (!this.__loaded) {
      return;
    }

    this._isDragging = true;
    this._velocity = 0;
    const { x, y } = event.getUILocation();

    this._lastTouch = [x, y];
  }

  /**
   * 触摸移动回调
   * @param event 触摸事件
   */
  protected _onTouchMove(event: EventTouch) {
    if (!this.__loaded) {
      return;
    }
    if (!this._isDragging) {
      return;
    }

    Tween.stopAllByTag(0xff);
    const { x, y } = event.getUILocation();
    const delta = this._getMoveDelta(x, y);
    this._scrollByDelta(delta);
    this._lastTouch = [x, y];
  }

  /**
   * 触摸结束回调
   * @param event 触摸事件
   */
  protected _onTouchEnd(_event: EventTouch) {
    if (!this.__loaded) {
      return;
    }
    this._isDragging = false;
  }

  /**
   * 鼠标滚轮回调
   * @param event 鼠标事件
   */
  protected _onMouseWheel(event: EventMouse) {
    if (!this.__loaded) {
      return;
    }

    const scrollX = event.getScrollX();
    const scrollY = event.getScrollY();
    const delta = this._getScrollDelta(scrollX, scrollY);
    this._scrollByDelta(delta);
  }

  /**
   * 滑动指定距离
   * @param delta 移动距离
   */
  protected _scrollByDelta(delta: number) {
    const maxOffset = this._getMaxScrollOffset();
    // 边界阻尼
    if ((this._scrollOffset <= 0 && delta < 0) || (this._scrollOffset >= maxOffset && delta > 0)) {
      this._scrollOffset -= delta * 0.35;
    } else {
      this._scrollOffset -= delta;
    }

    const dt = Math.max(game.deltaTime, 1 / this._options.bounce!);
    this._velocity = (-delta / dt) * 0.65 + this._velocity * 0.35;

    this._refreshVisible(false);
  }

  /** 截断偏移值 */
  protected abstract _clampSrollOffset(offset: number): number;

  /**
   * 获取触点移动距离
   * @param x 当前触点坐标 X
   * @param y 当前触点坐标 Y
   */
  protected abstract _getMoveDelta(x: number, y: number): number;

  /**
   * 获取鼠标滚动距离
   * @param x 当前鼠标滚动距离 X
   * @param y 当前鼠标滚动距离 Y
   */
  protected abstract _getScrollDelta(x: number, y: number): number;

  /**
   * 放置节点
   * @param i 索引
   * @param node 节点
   */
  protected abstract _translate(i: number, node: Node): void;

  /** 获取内容节点可见的结束位置 */
  protected abstract _getViewEnd(): number;

  /** 更新内容尺寸 */
  protected abstract _updateContentSize(): void;

  /** 获取最大可滚动距离 */
  protected abstract _getMaxScrollOffset(): number;

  /** 准备 */
  protected abstract _prepare(): void;

  /** 获取子项预估尺寸 */
  protected abstract _getEstimatedSize(index: number): number;

  /**
   * 获取节点
   * @param index 索引
   */
  protected abstract _obtainNode(index: number): Node;

  // private

  /** 是否已加载 */
  private __loaded: boolean = false;

  /** 注册事件 */
  private __registerEvents() {
    this._viewport.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
    this._viewport.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
    this._viewport.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    this._viewport.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    this._viewport.on(Node.EventType.MOUSE_WHEEL, this._onMouseWheel, this);
  }

  /** 注销事件 */
  private __unregisterEvents() {
    this._viewport.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
    this._viewport.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
    this._viewport.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    this._viewport.off(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    this._viewport.off(Node.EventType.MOUSE_WHEEL, this._onMouseWheel, this);
  }

  /** 清理对象池 */
  private __clean() {
    for (const [_, pool] of this._pools.entries()) {
      for (const node of pool) {
        node.destroy();
      }
    }
    this._pools.clear();
  }
}
