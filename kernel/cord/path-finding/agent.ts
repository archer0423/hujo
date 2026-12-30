/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { PF_Grid, PF_MapConfig } from './typings';

/**
 * 寻路代理
 */
export abstract class PFAgent {
  /** 启发函数的对角折扣系数, 构造时算一次, 避免每节点分支 */
  protected readonly _diagonalFactor: number;
  /** 全图最小格子权重, 用于缩放启发值; 权重变动后需重新构造 */
  protected readonly _minWeight: number;
  /** 寻路缓冲区, 用查询编号标记本次访问, 避免每次 find 重新分配和清空全图数组 */
  protected _g: Float64Array;
  protected _parent: Int32Array;
  protected _gStamp: Uint32Array;
  protected _closedStamp: Uint32Array;
  protected _pos: Int32Array;
  /** 邻居方向偏移, 构造时按方向数固定 */
  protected readonly _offsets: [number, number][];
  protected _queryId = 0;

  public constructor(
    protected readonly _cfg: Pick<PF_MapConfig, 'rows' | 'cols' | 'grids' | 'directional'>
  ) {
    this._diagonalFactor = _cfg.directional === 4 ? 0 : Math.SQRT2 - 2;
    this._offsets =
      _cfg.directional === 4
        ? [[0, 1], [0, -1], [-1, 0], [1, 0]]
        : [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
    const size = _cfg.rows * _cfg.cols;
    this._g = new Float64Array(size);
    this._parent = new Int32Array(size);
    this._gStamp = new Uint32Array(size);
    this._closedStamp = new Uint32Array(size);
    this._pos = new Int32Array(size);
    // 非正数或非法权重按普通地面 1 处理, 避免零权重把全图启发值打成 0
    let minWeight = Infinity;
    for (const grid of _cfg.grids) {
      const w = grid[4];
      if (grid[2] === 1 && Number.isFinite(w) && w > 0 && w < minWeight) minWeight = w;
    }
    this._minWeight = isFinite(minWeight) ? minWeight : 1;
  }

  public contains(row: number, col: number): boolean {
    return row < 0 || row >= this._cfg.rows || col < 0 || col >= this._cfg.cols;
  }

  public gridAt(row: number, col: number): PF_Grid {
    if (this.contains(row, col)) {
      throw new Error('超出边界啦~');
    }
    return this._cfg.grids[row * this._cfg.cols + col];
  }

  public passable(row: number, col: number) {
    return this.gridAt(row, col)[2] === 1;
  }

  public hidden(row: number, col: number) {
    return this.gridAt(row, col)[3] === 0;
  }

  public transparent(row: number, col: number) {
    return this.gridAt(row, col)[3] === 1;
  }

  public visible(row: number, col: number) {
    return this.gridAt(row, col)[3] === 2;
  }

  public weight(row: number, col: number) {
    return this.gridAt(row, col)[4];
  }

  public neighbours(row: number, col: number): PF_Grid[] {
    const grids: PF_Grid[] = [];
    switch (this._cfg.directional) {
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

  public canArrive(start: PF_Grid, end: PF_Grid): boolean {
    return this.find(start, end) !== null;
  }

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
   * 权重 >= 1 时实际步代价不低于上述下界, 可采纳 → 保证最优。
   */
  protected heuristic(row: number, col: number, end: PF_Grid, minWeight = 1): number {
    const dr = Math.abs(row - end[0]);
    const dc = Math.abs(col - end[1]);
    const diagonal = dr < dc ? dr : dc;
    return (dr + dc + this._diagonalFactor * diagonal) * minWeight;
  }

  public find(start: PF_Grid, end: PF_Grid): PF_Grid[] | null {
    if (!this.passable(start[0], start[1]) || !this.passable(end[0], end[1])) {
      return null;
    }

    const { rows, cols, grids } = this._cfg;
    const minWeight = this._minWeight;
    const startKey = start[0] * cols + start[1];
    const endKey = end[0] * cols + end[1];
    if (startKey === endKey) {
      return [grids[startKey]];
    }

    // 查询编号递增; 接近溢出时清零标记数组重来
    let stamp = ++this._queryId;
    if (stamp >= 0xffffffff) {
      this._gStamp.fill(0);
      this._closedStamp.fill(0);
      stamp = this._queryId = 1;
    }
    const g = this._g;
    const parent = this._parent;
    const gStamp = this._gStamp;
    const closedStamp = this._closedStamp;
    const pos = this._pos;
    // 开放列表: 按 (f, h) 小顶堆排序, f 相同优先 h 小(更靠近终点), 索引堆支持 decrease-key
    const hk: number[] = [];
    const hf: number[] = [];
    const hh: number[] = [];
    const siftUp = (i: number) => {
      const k = hk[i];
      const f = hf[i];
      const h = hh[i];
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (hf[p] < f || (hf[p] === f && hh[p] <= h)) break;
        hk[i] = hk[p];
        hf[i] = hf[p];
        hh[i] = hh[p];
        pos[hk[i]] = i;
        i = p;
      }
      hk[i] = k;
      hf[i] = f;
      hh[i] = h;
      pos[k] = i;
    };
    const push = (k: number, f: number, h: number, inHeap: boolean) => {
      if (inHeap) {
        const i = pos[k];
        hf[i] = f; // h 不变, 只需重排上浮
        hh[i] = h;
        siftUp(i);
        return;
      }
      const i = hk.length;
      hk.push(k);
      hf.push(f);
      hh.push(h);
      siftUp(i);
    };
    const pop = (): number => {
      const top = hk[0];
      const last = hk.length - 1;
      hk[0] = hk[last];
      hf[0] = hf[last];
      hh[0] = hh[last];
      hk.pop();
      hf.pop();
      hh.pop();
      pos[top] = -1;
      const n = hk.length;
      if (n > 0) {
        pos[hk[0]] = 0;
        const k = hk[0];
        const f = hf[0];
        const h = hh[0];
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let s = l;
          if (r < n) {
            const lf = hf[l];
            const rf = hf[r];
            if (rf < lf || (rf === lf && hh[r] < hh[l])) s = r;
          }
          if (s >= n) break;
          const sf = hf[s];
          if (f < sf || (f === sf && h <= hh[s])) break;
          hk[i] = hk[s];
          hf[i] = sf;
          hh[i] = hh[s];
          pos[hk[i]] = i;
          i = s;
        }
        hk[i] = k;
        hf[i] = f;
        hh[i] = h;
        pos[k] = i;
      }
      return top;
    };

    g[startKey] = 0;
    parent[startKey] = -1;
    gStamp[startKey] = stamp;
    const h0 = this.heuristic(start[0], start[1], end, minWeight);
    push(startKey, h0, h0, false);
    while (hk.length) {
      const cur = pop();
      if (closedStamp[cur] === stamp) continue;
      closedStamp[cur] = stamp;
      if (cur === endKey) {
        const path: PF_Grid[] = [];
        for (let k = cur; k !== -1; k = parent[k]) {
          path.push(grids[k]);
        }
        return path.reverse();
      }
      const cr = (cur / cols) | 0;
      const cc = cur % cols;
      const offsets = this._offsets;
      // 内联生成邻居, 避免每节点分配 neighbours() 临时数组
      for (let oi = 0; oi < offsets.length; oi++) {
        const dr = offsets[oi][0];
        const dc = offsets[oi][1];
        const nr = cr + dr;
        const nc = cc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nb = grids[nr * cols + nc];
        const nk = nr * cols + nc;
        if (nb[2] !== 1 || closedStamp[nk] === stamp) continue; // 不可通行 / 已在关闭列表
        const diagonal = dr !== 0 && dc !== 0;
        // 禁止贴墙角斜穿: 对角步要求两个相邻直角格都可通行
        if (diagonal && (grids[cr * cols + nc][2] !== 1 || grids[nr * cols + cc][2] !== 1)) {
          continue;
        }
        // 权重为格子代价倍率, 非正数或非法值按普通地面 1
        const weight = Number.isFinite(nb[4]) && nb[4] > 0 ? nb[4] : 1;
        const stepCost = (diagonal ? Math.SQRT2 : 1) * weight;
        const ng = g[cur] + stepCost;
        const seen = gStamp[nk] === stamp;
        if (!seen || ng < g[nk]) {
          gStamp[nk] = stamp;
          g[nk] = ng;
          parent[nk] = cur;
          const nh = this.heuristic(nr, nc, end, minWeight);
          push(nk, ng + nh, nh, seen);
        }
      }
    }
    return null; // 不可达
  }

  private __neighbours(row: number, col: number, grids: PF_Grid[]) {
    if (!this.contains(row, col)) {
      grids.push(this.gridAt(row, col));
    }
  }
}
