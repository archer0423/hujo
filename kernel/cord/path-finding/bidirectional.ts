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
import { PFAgent } from './agent';
import { PFHeap } from './heap';

/**
 * 双向 A*
 *
 * 起点与终点同时搜索; 步代价按前向边计算 (进入目标格时乘目标格权重)
 */
export class PFBidirectionalAgent extends PFAgent {
  // public

  public constructor(cfg: PF_AgentConfig) {
    super(cfg);
    const size = cfg.rows * cfg.cols;
    this.__gF = new Float64Array(size);
    this.__pF = new Int32Array(size);
    this.__gsF = new Uint32Array(size);
    this.__csF = new Uint32Array(size);
    this.__posF = new Int32Array(size);
    this.__gB = new Float64Array(size);
    this.__pB = new Int32Array(size);
    this.__gsB = new Uint32Array(size);
    this.__csB = new Uint32Array(size);
    this.__posB = new Int32Array(size);
  }

  // protected

  protected __search(
    start: PF_Grid,
    end: PF_Grid,
    startKey: number,
    endKey: number
  ): PF_Grid[] | null {
    const { rows, cols, grids } = this.__cfg;
    const minWeight = this.__minWeight;
    const stamp = this.__nextStamp(this.__gsF, this.__csF, this.__gsB, this.__csB);
    const gF = this.__gF;
    const pF = this.__pF;
    const gsF = this.__gsF;
    const csF = this.__csF;
    const gB = this.__gB;
    const pB = this.__pB;
    const gsB = this.__gsB;
    const csB = this.__csB;
    const offsets = this.__offsets;
    const hF = new PFHeap(this.__posF);
    const hB = new PFHeap(this.__posB);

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
      const backWeight = forward ? 1 : this.__normalizeWeight(grids[cur][4]);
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
          const ng = gF[cur] + base * this.__normalizeWeight(nb[4]);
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

  // private

  /** 正向 g 值 */
  private __gF: Float64Array;
  /** 正向父节点 */
  private __pF: Int32Array;
  /** 正向 g 值标记 */
  private __gsF: Uint32Array;
  /** 正向关闭标记 */
  private __csF: Uint32Array;
  /** 正向堆中位置 */
  private __posF: Int32Array;
  /** 反向 g 值 */
  private __gB: Float64Array;
  /** 反向父节点 */
  private __pB: Int32Array;
  /** 反向 g 值标记 */
  private __gsB: Uint32Array;
  /** 反向关闭标记 */
  private __csB: Uint32Array;
  /** 反向堆中位置 */
  private __posB: Int32Array;
}
