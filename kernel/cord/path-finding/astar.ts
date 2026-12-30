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
    // 1. 准备本次查询: 取地图配置、全图最小权重与新的查询编号
    //    用查询编号标记访问状态, 避免每次寻路都清空整张表
    const { rows, cols, grids } = this.__cfg;
    const minWeight = this.__minWeight;
    const stamp = this.__nextStamp(this.__gStamp, this.__closedStamp);
    const g = this.__g;
    const parent = this.__parent;
    const gStamp = this.__gStamp;
    const closedStamp = this.__closedStamp;
    const offsets = this.__offsets;
    const heap = new PFHeap(this.__pos);

    // 2. 初始化起点: g=0, 无父节点, 标记已访问, f = g + h = h0
    g[startKey] = 0;
    parent[startKey] = -1;
    gStamp[startKey] = stamp;
    const h0 = this.heuristic(start[0], start[1], end, minWeight);
    heap.push(startKey, h0, h0, false);

    // 3. 主循环: 每次从 open 表弹出 f 最小 (f 相同取 h 小) 的节点
    while (heap.size) {
      const cur = heap.pop();
      // 4. A* 启发可采纳且一致, 节点首次弹出即已获得最优 g, 标记 closed
      closedStamp[cur] = stamp;
      if (cur === endKey) {
        // 5. 到达终点: 沿父指针回溯得到 start → end 的路径
        const path: PF_Grid[] = [];
        for (let k = cur; k !== -1; k = parent[k]) path.push(grids[k]);
        return path.reverse();
      }
      const cr = (cur / cols) | 0;
      const cc = cur % cols;
      // 6. 枚举当前节点的所有允许移动方向
      for (let oi = 0; oi < offsets.length; oi++) {
        const dr = offsets[oi][0];
        const dc = offsets[oi][1];
        const nr = cr + dr;
        const nc = cc + dc;
        // 7. 跳过越界、不可通行或已 closed 的邻居
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nk = nr * cols + nc;
        const nb = grids[nk];
        if (nb[2] !== 1 || closedStamp[nk] === stamp) continue;
        // 8. 对角移动禁止切角: 两个正交格都必须可通行
        const diagonal = dr !== 0 && dc !== 0;
        if (diagonal && (grids[cr * cols + nc][2] !== 1 || grids[nr * cols + cc][2] !== 1)) {
          continue;
        }
        // 9. 步代价 = 方向基础代价 (直 1 / 斜 √2) × 目标格权重
        //    非法或非正权重按普通地面 1 处理
        const weight = this.__normalizeWeight(nb[4]);
        const ng = g[cur] + (diagonal ? Math.SQRT2 : 1) * weight;
        // 10. 松弛邻居: 首次发现或找到更短路径才更新
        //     seen 表示该节点已在堆中, push 内部会做 decrease-key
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

    // 11. open 表耗尽仍未到达终点, 说明不可达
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
