/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { PFAgentConfig, PFGrid } from './typings';

/**
 * 寻路代理基类
 *
 * 负责地图访问、启发函数与公共校验; 具体算法由子类实现
 */
export abstract class PFAgent {
  // public

  public constructor(protected readonly _cfg: PFAgentConfig) {
    this.__diagonalFactor = _cfg.directional === 4 ? 0 : Math.SQRT2 - 2;
    this._offsets =
      _cfg.directional === 4
        ? [
            [0, 1],
            [0, -1],
            [-1, 0],
            [1, 0],
          ]
        : [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
            [-1, -1],
            [-1, 1],
            [1, -1],
            [1, 1],
          ];
    // 非正数或非法权重按普通地面 1 处理, 避免零权重把全图启发值打成 0
    let minWeight = Infinity;
    for (const grid of _cfg.grids) {
      if (grid[2] !== 1) continue;
      const w = this._normalizeWeight(grid[4]);
      if (w < minWeight) minWeight = w;
    }
    this._minWeight = isFinite(minWeight) ? minWeight : 1;
  }

  /** 越界检测 (越界返回 true) */
  public isOutOfBounds(row: number, col: number): boolean {
    return row < 0 || row >= this._cfg.rows || col < 0 || col >= this._cfg.cols;
  }

  /** 获取网格信息 */
  public gridAt(row: number, col: number): PFGrid {
    if (this.isOutOfBounds(row, col)) {
      throw new Error('超出边界啦~');
    }
    return this._cfg.grids[row * this._cfg.cols + col];
  }

  /** 是否可通行 */
  public passable(row: number, col: number) {
    return this.gridAt(row, col)[2] === 1;
  }

  /** 是否隐藏 */
  public hidden(row: number, col: number) {
    return this.gridAt(row, col)[3] === 0;
  }

  /** 是否半隐 */
  public transparent(row: number, col: number) {
    return this.gridAt(row, col)[3] === 1;
  }

  /** 是否显示 */
  public visible(row: number, col: number) {
    return this.gridAt(row, col)[3] === 2;
  }

  /** 网格权重 */
  public weight(row: number, col: number) {
    return this.gridAt(row, col)[4];
  }

  /** 相邻网格 */
  public neighbours(row: number, col: number, passableDetection: boolean = false): PFGrid[] {
    const grids: PFGrid[] = [];
    switch (this._cfg.directional) {
      case 4:
        this.__neighbours(row, col + 1, passableDetection, grids); // 上
        this.__neighbours(row, col - 1, passableDetection, grids); // 下
        this.__neighbours(row - 1, col, passableDetection, grids); // 左
        this.__neighbours(row + 1, col, passableDetection, grids); // 右
        break;
      case 8:
        this.__neighbours(row - 1, col, passableDetection, grids); // 上
        this.__neighbours(row + 1, col, passableDetection, grids); // 下
        this.__neighbours(row, col - 1, passableDetection, grids); // 左
        this.__neighbours(row, col + 1, passableDetection, grids); // 右
        this.__neighbours(row - 1, col - 1, passableDetection, grids); // 左上
        this.__neighbours(row - 1, col + 1, passableDetection, grids); // 右上
        this.__neighbours(row + 1, col - 1, passableDetection, grids); // 左下
        this.__neighbours(row + 1, col + 1, passableDetection, grids); // 右下
        break;
    }
    return grids;
  }

  /** 可通过的相邻网格 */
  public neighboursPassable(row: number, col: number) {
    return this.neighbours(row, col, true);
  }

  /** 寻路 */
  public find(start: PFGrid, end: PFGrid): PFGrid[] | null {
    if (!this.passable(start[0], start[1]) || !this.passable(end[0], end[1])) {
      return null;
    }
    const cols = this._cfg.cols;
    const startKey = start[0] * cols + start[1];
    const endKey = end[0] * cols + end[1];
    if (startKey === endKey) {
      return [this._cfg.grids[startKey]];
    }
    return this._search(start, end, startKey, endKey);
  }

  /** 合并路径中的共线中间点 (返回新数组, 不修改入参) */
  public mergeCollinear(path: readonly PFGrid[] | null): PFGrid[] | null {
    if (!path) return null;
    if (path.length < 3) return path.slice();
    const result: PFGrid[] = [path[0]];
    for (let i = 1; i < path.length - 1; i++) {
      const prev = result[result.length - 1];
      const cur = path[i];
      const next = path[i + 1];
      const dr1 = cur[0] - prev[0];
      const dc1 = cur[1] - prev[1];
      const dr2 = next[0] - cur[0];
      const dc2 = next[1] - cur[1];
      // 叉积为 0 且点积为正表示同向共线; 反向折返保留中间点
      if (dr1 * dc2 - dc1 * dr2 === 0 && dr1 * dr2 + dc1 * dc2 > 0) continue;
      result.push(cur);
    }
    result.push(path[path.length - 1]);
    return result;
  }

  /** 能否到达 */
  public canArrive(start: PFGrid, end: PFGrid): boolean {
    return this.find(start, end) !== null;
  }

  // protected

  /** 具体搜索算法 */
  protected abstract _search(
    start: PFGrid,
    end: PFGrid,
    startKey: number,
    endKey: number
  ): PFGrid[] | null;

  /**
   * 启发函数: 到终点的可采纳下界 (不高于实际代价)。
   * 直线步代价 1、对角步代价 √2:
   * - 4 方向: 不能斜走, 对角位移只能拆成两段直步, 最短即 dr + dc,
   *   故取曼哈顿距离, 对角系数 0。
   * - 8 方向: 先斜走 min(dr, dc) 步覆盖对角, 再直走 |dr - dc| 步。
   *   对角若用直步需 2 步, 用斜步仅 √2 步, 每步省 2 - √2,
   *   故在曼哈顿基础上折扣 (2 - √2) * min(dr, dc), 即八度距离。
   * 权重: 每步代价 = 方向基础代价 × 格子权重, 最小权重为 minWeight,
   * 因此实际代价不低于 (无权重下界 × minWeight), 启发值乘上它仍可采纳。
   */
  protected _heuristic(row: number, col: number, end: PFGrid, minWeight = 1): number {
    const dr = Math.abs(row - end[0]);
    const dc = Math.abs(col - end[1]);
    const diagonal = dr < dc ? dr : dc;
    return (dr + dc + this.__diagonalFactor * diagonal) * minWeight;
  }

  /** 非正数或非法权重按普通地面 1 处理 */
  protected _normalizeWeight(raw: number): number {
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  }

  /** 生成查询编号, 溢出时清空所有标记数组 (约 42 亿次查询才会触发) */
  protected _nextStamp(...stamps: Uint32Array[]): number {
    let stamp = ++this._queryId;
    if (stamp >= 0xffffffff) {
      for (const array of stamps) {
        array.fill(0);
      }
      stamp = this._queryId = 1;
    }
    return stamp;
  }

  /** 全图最小格子权重, 用于缩放启发值; 权重变动后需重新构造 */
  protected readonly _minWeight: number;
  /** 邻居方向偏移, 构造时按方向数固定 */
  protected readonly _offsets: [number, number][];
  /** 查询编号 */
  protected _queryId = 0;

  // private

  /** 收集相邻网格 */
  private __neighbours(row: number, col: number, passableDetection: boolean, grids: PFGrid[]) {
    if (this.isOutOfBounds(row, col)) return;
    if (passableDetection && !this.passable(row, col)) return;
    grids.push(this.gridAt(row, col));
  }

  /** 启发函数的对角折扣系数, 构造时算一次, 避免每节点分支 */
  private readonly __diagonalFactor: number;
}
