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
 * 常规 A*
 */
export class PFAStarAgent extends PFAgent {
  // public

  public constructor(cfg: PF_AgentConfig) {
    super(cfg);
    const size = cfg.rows * cfg.cols;
    this.__g = new Float64Array(size);
    this.__parent = new Int32Array(size);
    this.__gStamp = new Uint32Array(size);
    this.__closedStamp = new Uint32Array(size);
    this.__pos = new Int32Array(size);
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
    const stamp = this.__nextStamp(this.__gStamp, this.__closedStamp);
    const g = this.__g;
    const parent = this.__parent;
    const gStamp = this.__gStamp;
    const closedStamp = this.__closedStamp;
    const offsets = this.__offsets;
    const heap = new PFHeap(this.__pos);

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
        const weight = this.__normalizeWeight(nb[4]);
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

  // private

  /** 本次搜索的 g 值 */
  private __g: Float64Array;
  /** 本次搜索的父节点 */
  private __parent: Int32Array;
  /** g 值标记 */
  private __gStamp: Uint32Array;
  /** 关闭标记 */
  private __closedStamp: Uint32Array;
  /** 堆中位置 */
  private __pos: Int32Array;
}
