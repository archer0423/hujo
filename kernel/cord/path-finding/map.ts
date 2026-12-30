/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Constructor } from 'cc';
import { PFAgent, PFAStarAgent, PFBidirectionalAgent } from './agent';
import { PF_Grid, PF_MapConfig } from './typings';

/**
 * 地图
 */
export class PFMap {
  public readonly agent: PFAgent;

  /**
   * 传入 agent 类时使用该寻路代理; 未传时按 cfg.algorithm 选择默认实现
   */
  public constructor(
    public readonly cfg: PF_MapConfig,
    agent?: Constructor<PFAgent>
  ) {
    const Agent =
      agent ??
      (cfg.algorithm === 'bidirectional' ? PFBidirectionalAgent : PFAStarAgent);
    this.agent = new Agent(cfg);
  }
}
