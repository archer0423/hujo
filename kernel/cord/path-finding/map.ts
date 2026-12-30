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
import type { PF_MapConfig } from './typings';
import { PFAgent } from './agent';
import { PFAStarAgent } from './astar';
import { PFBidirectionalAgent } from './bidirectional';

/**
 * 地图
 */
export class PFMap {
  // public

  /** 传入 agent 类时使用该寻路代理; 未传时按 cfg.algorithm 选择默认实现 */
  public constructor(public readonly cfg: PF_MapConfig, agent?: Constructor<PFAgent>) {
    const Agent =
      agent ?? (cfg.algorithm === 'bidirectional' ? PFBidirectionalAgent : PFAStarAgent);
    this.agent = new Agent(cfg);
  }

  /** 寻路代理 */
  public readonly agent: PFAgent;
}
