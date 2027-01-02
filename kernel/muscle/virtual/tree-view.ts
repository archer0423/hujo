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
import { _decorator } from 'cc';

import type { CargoGuiURI } from '../../knot/gui/gui.typings';
import { GetOwnKeys } from '../../skill/dict';
import { RemoveDuplicates, RemoveIndices } from '../../skill/list';
import { VerticalForwardListView } from './list-view-vf.impl';
import type { TreeBoxOptions, TreeNode, TreeRow } from './tree-box.typings';
import { TreeItem } from './tree-item';

const { ccclass } = _decorator;

/**
 * 虚拟树形视图组件
 * @tip 将树的可见部分扁平化为行数组，复用虚拟列表的滚动、复用与测量能力
 */
@ccclass('TreeView')
export class TreeView<T = any> extends VerticalForwardListView<any> {
  // public

  /** 根节点 */
  public get roots(): readonly TreeNode<T>[] {
    return this._roots;
  }

  /**
   * 同步树数据
   * @param data 根节点
   * @param keepScroll 是否保持滚动位置
   */
  public override sync(data: TreeNode<T>[], keepScroll: boolean = false): void {
    // 基类加载完成后会以当前行数据回灌 sync，此时按行同步，避免把行当作树节点
    if ((data as unknown) === this._data) {
      super.sync(data, keepScroll);
      return;
    }

    this._roots = data ?? [];
    this._initExpand(this._roots, 0);
    this._applyRows(keepScroll);
  }

  /**
   * 追加根节点
   * @param items 节点
   */
  public override append(...items: TreeNode<T>[]): void {
    this._roots.push(...items);
    this._initExpand(items, 0);
    this._applyRows(true);
  }

  /**
   * 移除根节点
   * @param items 根节点索引
   */
  public override remove(...items: number[]): void {
    const indices = RemoveDuplicates(items) as number[];
    const removed = indices
      .filter((i) => i >= 0 && i < this._roots.length)
      .map((i) => this._roots[i]);
    RemoveIndices(this._roots, indices);
    removed.forEach((node) => {
      this._forget(node);
    });
    this._applyRows(true);
  }

  /**
   * 插入根节点
   * @param index 插入索引
   * @param items 节点
   */
  public override insert(index: number, ...items: TreeNode<T>[]): void {
    this._roots.splice(index, 0, ...items);
    this._initExpand(items, 0);
    this._applyRows(true);
  }

  /** 清空数据 */
  public override clear(): void {
    this._roots = [];
    this._expanded.clear();
    this._seen.clear();
    this._applyRows(false);
  }

  /** 强制刷新（会重新展开化并同步子节点变更） */
  public override refresh(): void {
    this._initExpand(this._roots, 0);
    this._applyRows(true);
  }

  /**
   * 切换展开状态
   * @param key 节点键
   */
  public toggle(key: unknown): void {
    if (!this._expanded.delete(key)) {
      this._expanded.add(key);
    }
    this._applyRows(true, key);
  }

  /**
   * 展开节点
   * @param key 节点键
   */
  public expand(key: unknown): void {
    if (this._expanded.has(key)) {
      return;
    }
    this._expanded.add(key);
    this._applyRows(true, key);
  }

  /**
   * 收起节点
   * @param key 节点键
   */
  public collapse(key: unknown): void {
    if (!this._expanded.delete(key)) {
      return;
    }
    this._applyRows(true, key);
  }

  /** 展开全部 */
  public expandAll(): void {
    const walk = (nodes: TreeNode<T>[]): void => {
      for (const node of nodes) {
        if (node.children?.length) {
          this._expanded.add(node.key ?? node);
          walk(node.children);
        }
      }
    };
    walk(this._roots);
    this._applyRows(true);
  }

  /** 收起全部 */
  public collapseAll(): void {
    this._expanded.clear();
    this._applyRows(true);
  }

  /**
   * 展开到指定深度
   * @param depth 深度（深度小于该值的节点展开）
   */
  public expandToDepth(depth: number): void {
    this._expanded.clear();
    const walk = (nodes: TreeNode<T>[], d: number): void => {
      for (const node of nodes) {
        if (!node.children?.length) {
          continue;
        }
        if (d < depth) {
          this._expanded.add(node.key ?? node);
        }
        walk(node.children, d + 1);
      }
    };
    walk(this._roots, 0);
    this._applyRows(true);
  }

  /**
   * 是否已展开
   * @param key 节点键
   */
  public isExpanded(key: unknown): boolean {
    return this._expanded.has(key);
  }

  /**
   * 滑动到指定节点
   * @param key 节点键
   * @param duration 用时
   */
  public scrollToKey(key: unknown, duration: number = 0): void {
    const index = this._indexOfKey(key);
    if (index >= 0) {
      this.scrollTo(index, duration);
    }
  }

  // protected

  /** 配置 */
  protected get _treeOptions(): TreeBoxOptions<this, T> {
    return this._options as unknown as TreeBoxOptions<this, T>;
  }

  /** 根节点 */
  protected _roots: TreeNode<T>[] = [];
  /** 可见行数据 */
  protected override _data: TreeRow<T>[] = [];
  /** 已展开的节点键 */
  protected _expanded: Set<unknown> = new Set();
  /** 已初始化过展开状态的节点键 */
  protected _seen: Set<unknown> = new Set();
  /** 行键 → 行索引 */
  protected _indexByKey: Map<unknown, number> = new Map();

  protected override async onLoad() {
    this._treeOptions.estimatedItemSize ??= 60;
    this._treeOptions.initExpandDepth ??= 0;
    return super.onLoad();
  }

  protected override _getEstimatedSize(index: number): number {
    const row = this._data[index];
    const { estimate, estimatedItemSize } = this._treeOptions;
    if (row && estimate) {
      const size = estimate(row);
      if (Number.isFinite(size)) {
        return size;
      }
    }
    return estimatedItemSize ?? 60;
  }

  protected override _obtainNode(index: number): Node {
    const row = this._data[index];
    const node = this._obtainNodeByUri(this._getTemplateUri(row));
    const item = node.getComponent(TreeItem) as TreeItem<T> | null;
    if (item) {
      item.tree = this;
    }
    return node;
  }

  /**
   * 获取行对应的模板资源标识
   * @param row 行
   */
  protected _getTemplateUri(row: TreeRow<T>): CargoGuiURI {
    const { template, templates } = this._treeOptions;
    const uri = template?.(row) ?? (GetOwnKeys(templates)[0] as CargoGuiURI);
    if (!templates[uri]) {
      throw `非法的模板资源标识 >>> ${uri}`;
    }
    return uri;
  }

  /** 将树展开为可见行 */
  protected _flatten(): TreeRow<T>[] {
    const rows: TreeRow<T>[] = [];
    this._indexByKey.clear();

    const walk = (nodes: TreeNode<T>[], depth: number, parent: TreeRow<T> | null): void => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const key = node.key ?? node;
        const children = node.children ?? [];
        const hasChildren = children.length > 0;
        const expanded = hasChildren && this._expanded.has(key);
        const row: TreeRow<T> = {
          node,
          key,
          depth,
          siblingIndex: i,
          parent,
          hasChildren,
          expanded
        };
        this._indexByKey.set(key, rows.length);
        rows.push(row);
        if (expanded) {
          walk(children, depth + 1, row);
        }
      }
    };

    walk(this._roots, 0, null);
    return rows;
  }

  /**
   * 重新扁平化并同步（尽量保持锚点行的屏幕位置不变）
   * @param keepScroll 是否保持滚动位置
   * @param anchorKey 锚点节点键
   */
  protected _applyRows(keepScroll: boolean = true, anchorKey?: unknown): void {
    const prevSizes = new Map<unknown, number>();
    for (let i = 0; i < this._data.length; i++) {
      const row = this._data[i];
      if (row && this._itemSizes[i] !== undefined) {
        prevSizes.set(row.key, this._itemSizes[i]);
      }
    }

    const anchorIndex = anchorKey === undefined ? -1 : this._indexOfKey(anchorKey);
    const anchorPos =
      anchorIndex >= 0 ? (this._itemLocs[anchorIndex] ?? 0) - this._scrollOffset : 0;

    const rows = this._flatten();
    super.sync(rows, keepScroll);

    // 沿用已知行高，避免展开/收起后所有行回退到预估尺寸
    let minChanged = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const size = prevSizes.get(rows[i].key);
      if (size !== undefined && Math.abs(size - this._itemSizes[i]) > 0.5) {
        this._itemSizes[i] = size;
        minChanged = Math.min(minChanged, i);
      }
    }
    if (minChanged < Infinity) {
      this._rebuild(minChanged);
    }

    if (anchorIndex >= 0) {
      const newIndex = this._indexOfKey(anchorKey);
      if (newIndex >= 0) {
        this._scrollOffset = this._clampSrollOffset((this._itemLocs[newIndex] ?? 0) - anchorPos);
      }
    }

    if (minChanged < Infinity || anchorIndex >= 0) {
      this._refreshVisible(false);
    }
  }

  /**
   * 初始化节点展开状态（仅首次见到的节点）
   * @param nodes 节点
   * @param depth 深度
   */
  protected _initExpand(nodes: TreeNode<T>[], depth: number): void {
    const initDepth = this._treeOptions.initExpandDepth ?? 0;
    for (const node of nodes) {
      const key = node.key ?? node;
      if (!this._seen.has(key)) {
        this._seen.add(key);
        if (node.expanded ?? depth < initDepth) {
          this._expanded.add(key);
        }
      }
      if (node.children?.length) {
        this._initExpand(node.children, depth + 1);
      }
    }
  }

  /**
   * 查询节点键对应的行索引
   * @param key 节点键
   */
  protected _indexOfKey(key: unknown): number {
    return this._indexByKey.get(key) ?? -1;
  }

  // private

  /**
   * 遗忘节点及其后代的展开状态
   * @param node 节点
   */
  private _forget(node: TreeNode<T>): void {
    const key = node.key ?? node;
    this._expanded.delete(key);
    this._seen.delete(key);
    node.children?.forEach((child) => {
      this._forget(child);
    });
  }
}
