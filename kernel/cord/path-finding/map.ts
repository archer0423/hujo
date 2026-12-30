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
import { PFAgent } from './agent';
import { PF_Grid, PF_MapConfig } from './typings';

/**
 * 地图
 */
export class PFMap {
  public readonly agent: PFAgent;

  public constructor(
    public readonly cfg: PF_MapConfig,
    agent: Constructor<PFAgent>
  ) {
    this.agent = new agent(cfg);
  }
}
