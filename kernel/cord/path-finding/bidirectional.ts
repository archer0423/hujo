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
    // 1. 准备本次查询: 取地图配置、全图最小权重与新的查询编号
    //    用查询编号同时标记正反两侧的访问状态, 避免每次寻路都清空整张表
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

    // 2. 初始化两侧搜索:
    //    正向从 start 出发 (gF[start]=0), 反向从 end 出发 (gB[end]=0)
    //    两侧堆各自按 f = g + h 排序, h 分别指向对侧终点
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
    // mu: 当前已找到的最短完整路径代价 (上界); meet: 两侧交汇的格子
    let mu = Infinity;
    let meet = -1;

    // 3. 主循环: 两侧都还有 open 节点才继续
    while (hF.size && hB.size) {
      const topF = hF.topF();
      const topB = hB.topF();
      // 终止判断: 任一侧最小 f 已不小于 mu, 不可能再找到更短路径
      // 注意不能把两侧 f 相加, 两侧 h 各自估计整段剩余路径, 相加会重复计算
      if (mu < Infinity && (topF >= mu || topB >= mu)) break;
      // 每次扩展 f 较小的一侧; 平局时优先正向, 保证行为确定
      const forward = topF <= topB;
      const cur = forward ? hF.pop() : hB.pop();
      const cr = (cur / cols) | 0;
      const cc = cur % cols;
      // 4. 弹出节点即已获得该侧最优 g, 标记对应 closed
      if (forward) {
        csF[cur] = stamp;
        // 若反向也发现了该节点 (gsB), 用 gF+gB 得到完整路径候选并更新 mu
        if (gsB[cur] === stamp) {
          const cand = gF[cur] + gB[cur];
          if (cand < mu) {
            mu = cand;
            meet = cur;
          }
        }
      } else {
        csB[cur] = stamp;
        // 若正向也发现了该节点 (gsF), 用 gF+gB 得到完整路径候选并更新 mu
        if (gsF[cur] === stamp) {
          const cand = gF[cur] + gB[cur];
          if (cand < mu) {
            mu = cand;
            meet = cur;
          }
        }
      }
      // 5. 权重方向: 正向边 cur→nb 的代价乘 nb 的权重 (在下方正向分支计算)
      //    反向扩展从 cur 走反向边到 nb, 对应前向边 nb→cur, 代价应乘 cur 的权重
      //    backWeight 即反向扩展使用的权重; 正向不需要额外权重
      const backWeight = forward ? 1 : this.__normalizeWeight(grids[cur][4]);
      for (let oi = 0; oi < offsets.length; oi++) {
        const dr = offsets[oi][0];
        const dc = offsets[oi][1];
        const nr = cr + dr;
        const nc = cc + dc;
        // 6. 跳过越界、不可通行或该侧已 closed 的邻居
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nk = nr * cols + nc;
        const nb = grids[nk];
        if (nb[2] !== 1) continue;
        if (forward ? csF[nk] === stamp : csB[nk] === stamp) continue;
        // 对角移动禁止切角: 两个正交格都必须可通行 (与单向 A* 规则一致)
        const diagonal = dr !== 0 && dc !== 0;
        if (diagonal && (grids[cr * cols + nc][2] !== 1 || grids[nr * cols + cc][2] !== 1)) {
          continue;
        }
        // 本步基础代价: 直走 1, 斜走 √2
        const base = diagonal ? Math.SQRT2 : 1;
        if (forward) {
          // 7. 正向松弛: 新代价 = gF[cur] + 步长 × 目标格权重
          const ng = gF[cur] + base * this.__normalizeWeight(nb[4]);
          // seen 表示节点已在正向堆中 -> push 内执行 decrease-key
          const seen = gsF[nk] === stamp;
          if (!seen || ng < gF[nk]) {
            gsF[nk] = stamp;
            gF[nk] = ng;
            pF[nk] = cur;
            const nh = this.heuristic(nr, nc, end, minWeight);
            hF.push(nk, ng + nh, nh, seen);
            // 若反向已发现 nk, 用 ng + 反向 g 更新候选解
            if (gsB[nk] === stamp) {
              const cand = ng + gB[nk];
              if (cand < mu) {
                mu = cand;
                meet = nk;
              }
            }
          }
        } else {
          // 8. 反向松弛: 新代价 = gB[cur] + 步长 × 反向边权重 (cur 的权重)
          const ng = gB[cur] + base * backWeight;
          // seen 表示节点已在反向堆中 -> push 内执行 decrease-key
          const seen = gsB[nk] === stamp;
          if (!seen || ng < gB[nk]) {
            gsB[nk] = stamp;
            gB[nk] = ng;
            pB[nk] = cur;
            const nh = this.heuristic(nr, nc, start, minWeight);
            hB.push(nk, ng + nh, nh, seen);
            // 若正向已发现 nk, 用正向 g + ng 更新候选解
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
    // 9. 没有任何交汇节点, 说明不可达
    if (meet === -1) return null;
    // 10. 拼接路径:
    //     正向从 meet 沿 pF 回溯到 start, 反转后得到 start→meet;
    //     反向从 meet 沿 pB 继续走到 end (反向父指针指向更靠近 end 的格子)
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
