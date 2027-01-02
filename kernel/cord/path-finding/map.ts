/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Constructor } from 'cc';
import type { PFAgent } from './agent';
import { PFAStarAgent } from './astar';
import { PFBidirectionalAgent } from './bidirectional';
import type { PFGrid, PFMapConfig } from './typings';

/**
 * 地图
 */
export class PFMap {
  // public

  /** 传入 agent 类时使用该寻路代理; 未传时按 cfg.algorithm 选择默认实现 */
  public constructor(
    public readonly cfg: PFMapConfig,
    agent?: Constructor<PFAgent>
  ) {
    const Agent =
      agent ?? (cfg.algorithm === 'bidirectional' ? PFBidirectionalAgent : PFAStarAgent);
    this.agent = new Agent(cfg);
  }

  /** 寻路 */
  public find(start: PFGrid, end: PFGrid): PFGrid[] | null {
    return this.agent.find(start, end);
  }

  /** 合并路径中的共线中间点 */
  public mergeCollinear(path: readonly PFGrid[] | null): PFGrid[] | null {
    return this.agent.mergeCollinear(path);
  }

  /** 能否到达 */
  public canArrive(start: PFGrid, end: PFGrid): boolean {
    return this.agent.canArrive(start, end);
  }

  /** 获取网格信息 */
  public gridAt(row: number, col: number): PFGrid {
    return this.agent.gridAt(row, col);
  }

  /** 是否可通行 */
  public passable(row: number, col: number): boolean {
    return this.agent.passable(row, col);
  }

  /** 是否越界 */
  public isOutOfBounds(row: number, col: number): boolean {
    return this.agent.isOutOfBounds(row, col);
  }

  /** 网格权重 */
  public weight(row: number, col: number): number {
    return this.agent.weight(row, col);
  }

  /** 相邻网格 */
  public neighbours(row: number, col: number): PFGrid[] {
    return this.agent.neighbours(row, col);
  }

  /** 可通过的相邻网格 */
  public neighboursPassable(row: number, col: number) {
    return this.agent.neighbours(row, col, true);
  }

  /** 寻路代理 */
  public readonly agent: PFAgent;
}
