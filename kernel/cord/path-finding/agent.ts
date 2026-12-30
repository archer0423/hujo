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

export type PF_AgentConfig = Pick<
  PF_MapConfig,
  'rows' | 'cols' | 'grids' | 'directional'
>;

/** 索引小顶堆, 按 (f, h) 排序, f 相同优先 h 小, 支持 decrease-key */
class PFHeap {
  private readonly _keys: number[] = [];
  private readonly _fs: number[] = [];
  private readonly _hs: number[] = [];

  public constructor(private readonly _pos: Int32Array) {}

  public get size(): number {
    return this._keys.length;
  }

  public topF(): number {
    return this._fs.length ? this._fs[0] : Infinity;
  }

  public push(k: number, f: number, h: number, inHeap: boolean): void {
    if (inHeap) {
      const i = this._pos[k];
      this._fs[i] = f;
      this._hs[i] = h;
      this.__siftUp(i);
      return;
    }
    const i = this._keys.length;
    this._keys.push(k);
    this._fs.push(f);
    this._hs.push(h);
    this.__siftUp(i);
  }

  public pop(): number {
    const keys = this._keys;
    const fs = this._fs;
    const hs = this._hs;
    const pos = this._pos;
    const top = keys[0];
    const last = keys.length - 1;
    keys[0] = keys[last];
    fs[0] = fs[last];
    hs[0] = hs[last];
    keys.pop();
    fs.pop();
    hs.pop();
    pos[top] = -1;
    const n = keys.length;
    if (n > 0) {
      const k = keys[0];
      const f = fs[0];
      const h = hs[0];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = l;
        if (r < n) {
          const lf = fs[l];
          const rf = fs[r];
          if (rf < lf || (rf === lf && hs[r] < hs[l])) s = r;
        }
        if (s >= n) break;
        const sf = fs[s];
        if (f < sf || (f === sf && h <= hs[s])) break;
        keys[i] = keys[s];
        fs[i] = sf;
        hs[i] = hs[s];
        pos[keys[i]] = i;
        i = s;
      }
      keys[i] = k;
      fs[i] = f;
      hs[i] = h;
      pos[k] = i;
    }
    return top;
  }

  private __siftUp(i: number): void {
    const keys = this._keys;
    const fs = this._fs;
    const hs = this._hs;
    const pos = this._pos;
    const k = keys[i];
    const f = fs[i];
    const h = hs[i];
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fs[p] < f || (fs[p] === f && hs[p] <= h)) break;
      keys[i] = keys[p];
      fs[i] = fs[p];
      hs[i] = hs[p];
      pos[keys[i]] = i;
      i = p;
    }
    keys[i] = k;
    fs[i] = f;
    hs[i] = h;
    pos[k] = i;
  }
}

/**
 * 寻路代理基类, 负责地图访问、启发函数与公共校验; 具体算法由子类实现
 */
export abstract class PFAgent {
  /** 启发函数的对角折扣系数, 构造时算一次, 避免每节点分支 */
  protected readonly _diagonalFactor: number;
  /** 全图最小格子权重, 用于缩放启发值; 权重变动后需重新构造 */
  protected readonly _minWeight: number;
  /** 邻居方向偏移, 构造时按方向数固定 */
  protected readonly _offsets: [number, number][];
  protected _queryId = 0;

  public constructor(protected readonly _cfg: PF_AgentConfig) {
    this._diagonalFactor = _cfg.directional === 4 ? 0 : Math.SQRT2 - 2;
    this._offsets =
      _cfg.directional === 4
        ? [[0, 1], [0, -1], [-1, 0], [1, 0]]
        : [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
    // 非正数或非法权重按普通地面 1 处理, 避免零权重把全图启发值打成 0
    let minWeight = Infinity;
    for (const grid of _cfg.grids) {
      if (grid[2] !== 1) continue;
      const w = this._normalizeWeight(grid[4]);
      if (w < minWeight) minWeight = w;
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

  public find(start: PF_Grid, end: PF_Grid): PF_Grid[] | null {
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

  protected abstract _search(
    start: PF_Grid,
    end: PF_Grid,
    startKey: number,
    endKey: number
  ): PF_Grid[] | null;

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
   */
  protected heuristic(row: number, col: number, end: PF_Grid, minWeight = 1): number {
    const dr = Math.abs(row - end[0]);
    const dc = Math.abs(col - end[1]);
    const diagonal = dr < dc ? dr : dc;
    return (dr + dc + this._diagonalFactor * diagonal) * minWeight;
  }

  /** 非正数或非法权重按普通地面 1 处理 */
  protected _normalizeWeight(raw: number): number {
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  }

  private __neighbours(row: number, col: number, grids: PF_Grid[]) {
    if (!this.contains(row, col)) {
      grids.push(this.gridAt(row, col));
    }
  }
}

/** 常规 A* */
export class PFAStarAgent extends PFAgent {
  private readonly _g: Float64Array;
  private readonly _parent: Int32Array;
  private readonly _gStamp: Uint32Array;
  private readonly _closedStamp: Uint32Array;
  private readonly _pos: Int32Array;

  public constructor(cfg: PF_AgentConfig) {
    super(cfg);
    const size = cfg.rows * cfg.cols;
    this._g = new Float64Array(size);
    this._parent = new Int32Array(size);
    this._gStamp = new Uint32Array(size);
    this._closedStamp = new Uint32Array(size);
    this._pos = new Int32Array(size);
  }

  protected _search(
    start: PF_Grid,
    end: PF_Grid,
    startKey: number,
    endKey: number
  ): PF_Grid[] | null {
    const { rows, cols, grids } = this._cfg;
    const minWeight = this._minWeight;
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
    const offsets = this._offsets;
    const heap = new PFHeap(this._pos);

    g[startKey] = 0;
    parent[startKey] = -1;
    gStamp[startKey] = stamp;
    const h0 = this.heuristic(start[0], start[1], end, minWeight);
    heap.push(startKey, h0, h0, false);
    while (heap.size) {
      const cur = heap.pop();
      closedStamp[cur] = stamp;
      if (cur === endKey) {
        const path: PF_Grid[] = [];
        for (let k = cur; k !== -1; k = parent[k]) path.push(grids[k]);
        return path.reverse();
      }
      const cr = (cur / cols) | 0;
      const cc = cur % cols;
      for (let oi = 0; oi < offsets.length; oi++) {
        const dr = offsets[oi][0];
        const dc = offsets[oi][1];
        const nr = cr + dr;
        const nc = cc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nk = nr * cols + nc;
        const nb = grids[nk];
        if (nb[2] !== 1 || closedStamp[nk] === stamp) continue;
        const diagonal = dr !== 0 && dc !== 0;
        if (diagonal && (grids[cr * cols + nc][2] !== 1 || grids[nr * cols + cc][2] !== 1)) {
          continue;
        }
        const weight = this._normalizeWeight(nb[4]);
        const ng = g[cur] + (diagonal ? Math.SQRT2 : 1) * weight;
        const seen = gStamp[nk] === stamp;
        if (!seen || ng < g[nk]) {
          gStamp[nk] = stamp;
          g[nk] = ng;
          parent[nk] = cur;
          const nh = this.heuristic(nr, nc, end, minWeight);
          heap.push(nk, ng + nh, nh, seen);
        }
      }
    }
    return null;
  }
}

/** 双向 A*: 起点与终点同时搜索, 步代价按前向边计算 (进入目标格时乘目标格权重) */
export class PFBidirectionalAgent extends PFAgent {
  private readonly _gF: Float64Array;
  private readonly _pF: Int32Array;
  private readonly _gsF: Uint32Array;
  private readonly _csF: Uint32Array;
  private readonly _posF: Int32Array;
  private readonly _gB: Float64Array;
  private readonly _pB: Int32Array;
  private readonly _gsB: Uint32Array;
  private readonly _csB: Uint32Array;
  private readonly _posB: Int32Array;

  public constructor(cfg: PF_AgentConfig) {
    super(cfg);
    const size = cfg.rows * cfg.cols;
    this._gF = new Float64Array(size);
    this._pF = new Int32Array(size);
    this._gsF = new Uint32Array(size);
    this._csF = new Uint32Array(size);
    this._posF = new Int32Array(size);
    this._gB = new Float64Array(size);
    this._pB = new Int32Array(size);
    this._gsB = new Uint32Array(size);
    this._csB = new Uint32Array(size);
    this._posB = new Int32Array(size);
  }

  protected _search(
    start: PF_Grid,
    end: PF_Grid,
    startKey: number,
    endKey: number
  ): PF_Grid[] | null {
    const { rows, cols, grids } = this._cfg;
    const minWeight = this._minWeight;
    let stamp = ++this._queryId;
    if (stamp >= 0xffffffff) {
      this._gsF.fill(0);
      this._csF.fill(0);
      this._gsB.fill(0);
      this._csB.fill(0);
      stamp = this._queryId = 1;
    }
    const gF = this._gF;
    const pF = this._pF;
    const gsF = this._gsF;
    const csF = this._csF;
    const gB = this._gB;
    const pB = this._pB;
    const gsB = this._gsB;
    const csB = this._csB;
    const offsets = this._offsets;
    const hF = new PFHeap(this._posF);
    const hB = new PFHeap(this._posB);

    gF[startKey] = 0;
    pF[startKey] = -1;
    gsF[startKey] = stamp;
    gB[endKey] = 0;
    pB[endKey] = -1;
    gsB[endKey] = stamp;
    const h0 = this.heuristic(start[0], start[1], end, minWeight);
    hF.push(startKey, h0, h0, false);
    const b0 = this.heuristic(end[0], end[1], start, minWeight);
    hB.push(endKey, b0, b0, false);
    let mu = Infinity;
    let meet = -1;

    while (hF.size && hB.size) {
      const topF = hF.topF();
      const topB = hB.topF();
      if (mu < Infinity && (topF >= mu || topB >= mu)) break;
      const forward = topF <= topB;
      const cur = forward ? hF.pop() : hB.pop();
      const cr = (cur / cols) | 0;
      const cc = cur % cols;
      if (forward) {
        csF[cur] = stamp;
        if (gsB[cur] === stamp) {
          const cand = gF[cur] + gB[cur];
          if (cand < mu) {
            mu = cand;
            meet = cur;
          }
        }
      } else {
        csB[cur] = stamp;
        if (gsF[cur] === stamp) {
          const cand = gF[cur] + gB[cur];
          if (cand < mu) {
            mu = cand;
            meet = cur;
          }
        }
      }
      const backWeight = forward ? 1 : this._normalizeWeight(grids[cur][4]);
      for (let oi = 0; oi < offsets.length; oi++) {
        const dr = offsets[oi][0];
        const dc = offsets[oi][1];
        const nr = cr + dr;
        const nc = cc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nk = nr * cols + nc;
        const nb = grids[nk];
        if (nb[2] !== 1) continue;
        if (forward ? csF[nk] === stamp : csB[nk] === stamp) continue;
        const diagonal = dr !== 0 && dc !== 0;
        if (diagonal && (grids[cr * cols + nc][2] !== 1 || grids[nr * cols + cc][2] !== 1)) {
          continue;
        }
        const base = diagonal ? Math.SQRT2 : 1;
        if (forward) {
          const ng = gF[cur] + base * this._normalizeWeight(nb[4]);
          const seen = gsF[nk] === stamp;
          if (!seen || ng < gF[nk]) {
            gsF[nk] = stamp;
            gF[nk] = ng;
            pF[nk] = cur;
            const nh = this.heuristic(nr, nc, end, minWeight);
            hF.push(nk, ng + nh, nh, seen);
            if (gsB[nk] === stamp) {
              const cand = ng + gB[nk];
              if (cand < mu) {
                mu = cand;
                meet = nk;
              }
            }
          }
        } else {
          const ng = gB[cur] + base * backWeight;
          const seen = gsB[nk] === stamp;
          if (!seen || ng < gB[nk]) {
            gsB[nk] = stamp;
            gB[nk] = ng;
            pB[nk] = cur;
            const nh = this.heuristic(nr, nc, start, minWeight);
            hB.push(nk, ng + nh, nh, seen);
            if (gsF[nk] === stamp) {
              const cand = gF[nk] + ng;
              if (cand < mu) {
                mu = cand;
                meet = nk;
              }
            }
          }
        }
      }
    }
    if (meet === -1) return null;
    const path: PF_Grid[] = [];
    for (let k = meet; k !== -1; k = pF[k]) path.push(grids[k]);
    path.reverse();
    for (let k = pB[meet]; k !== -1; k = pB[k]) path.push(grids[k]);
    return path;
  }
}
