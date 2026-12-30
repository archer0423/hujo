/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { PF_AgentConfig, PF_Grid } from './typings';

/**
 * 寻路代理基类
 *
 * 负责地图访问、启发函数与公共校验; 具体算法由子类实现
 */
export abstract class PFAgent {
  // public

  public constructor(protected readonly __cfg: PF_AgentConfig) {
    this.__diagonalFactor = __cfg.directional === 4 ? 0 : Math.SQRT2 - 2;
    this.__offsets =
      __cfg.directional === 4
        ? [[0, 1], [0, -1], [-1, 0], [1, 0]]
        : [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
    // 非正数或非法权重按普通地面 1 处理, 避免零权重把全图启发值打成 0
    let minWeight = Infinity;
    for (const grid of __cfg.grids) {
      if (grid[2] !== 1) continue;
      const w = this.__normalizeWeight(grid[4]);
      if (w < minWeight) minWeight = w;
    }
    this.__minWeight = isFinite(minWeight) ? minWeight : 1;
  }

  /** 越界检测 (越界返回 true) */
  public isOutOfBounds(row: number, col: number): boolean {
    return row < 0 || row >= this.__cfg.rows || col < 0 || col >= this.__cfg.cols;
  }

  /** 获取网格信息 */
  public gridAt(row: number, col: number): PF_Grid {
    if (this.isOutOfBounds(row, col)) {
      throw new Error('超出边界啦~');
    }
    return this.__cfg.grids[row * this.__cfg.cols + col];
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
  public neighbours(row: number, col: number): PF_Grid[] {
    const grids: PF_Grid[] = [];
    switch (this.__cfg.directional) {
      case 4:
        this.__neighbours(row, col + 1, grids); // 上
        this.__neighbours(row, col - 1, grids); // 下
        this.__neighbours(row - 1, col, grids); // 左
        this.__neighbours(row + 1, col, grids); // 右
        break;
      case 8:
        this.__neighbours(row - 1, col, grids); // 上
        this.__neighbours(row + 1, col, grids); // 下
        this.__neighbours(row, col - 1, grids); // 左
        this.__neighbours(row, col + 1, grids); // 右
        this.__neighbours(row - 1, col - 1, grids); // 左上
        this.__neighbours(row - 1, col + 1, grids); // 右上
        this.__neighbours(row + 1, col - 1, grids); // 左下
        this.__neighbours(row + 1, col + 1, grids); // 右下
        break;
    }
    return grids;
  }

  /** 寻路 */
  public find(start: PF_Grid, end: PF_Grid): PF_Grid[] | null {
    if (!this.passable(start[0], start[1]) || !this.passable(end[0], end[1])) {
      return null;
    }
    const cols = this.__cfg.cols;
    const startKey = start[0] * cols + start[1];
    const endKey = end[0] * cols + end[1];
    if (startKey === endKey) {
      return [this.__cfg.grids[startKey]];
    }
    return this.__search(start, end, startKey, endKey);
  }

  /** 能否到达 */
  public canArrive(start: PF_Grid, end: PF_Grid): boolean {
    return this.find(start, end) !== null;
  }

  // protected

  /** 具体搜索算法 */
  protected abstract __search(
    start: PF_Grid,
    end: PF_Grid,
    startKey: number,
    endKey: number
  ): PF_Grid[] | null;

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
  protected heuristic(row: number, col: number, end: PF_Grid, minWeight = 1): number {
    const dr = Math.abs(row - end[0]);
    const dc = Math.abs(col - end[1]);
    const diagonal = dr < dc ? dr : dc;
    return (dr + dc + this.__diagonalFactor * diagonal) * minWeight;
  }

  /** 非正数或非法权重按普通地面 1 处理 */
  protected __normalizeWeight(raw: number): number {
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  }

  /** 生成查询编号, 溢出时清空所有标记数组 (约 42 亿次查询才会触发) */
  protected __nextStamp(...stamps: Uint32Array[]): number {
    let stamp = ++this.__queryId;
    if (stamp >= 0xffffffff) {
      for (const array of stamps) {
        array.fill(0);
      }
      stamp = this.__queryId = 1;
    }
    return stamp;
  }

  /** 全图最小格子权重, 用于缩放启发值; 权重变动后需重新构造 */
  protected readonly __minWeight: number;
  /** 邻居方向偏移, 构造时按方向数固定 */
  protected readonly __offsets: [number, number][];
  /** 查询编号 */
  protected __queryId = 0;

  // private

  /** 收集相邻网格 */
  private __neighbours(row: number, col: number, grids: PF_Grid[]) {
    if (!this.isOutOfBounds(row, col)) {
      grids.push(this.gridAt(row, col));
    }
  }

  /** 启发函数的对角折扣系数, 构造时算一次, 避免每节点分支 */
  private readonly __diagonalFactor: number;
}
