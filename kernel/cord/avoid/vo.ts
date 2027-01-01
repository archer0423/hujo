/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import { avSampleLocalVelocity } from './math';
import { AVLocalStrategy } from './strategy';
import type { AVLocalAgent, AVLocalOptions, AVVec2 } from './typings';

/** 方案三-a：Velocity Obstacles（速度障碍采样，单方承担责任） */
export class AVVOStrategy extends AVLocalStrategy {
    public readonly name = 'vo';

    // public
    public computeVelocity(
        agent: AVLocalAgent,
        neighbors: readonly AVLocalAgent[],
        options?: AVLocalOptions,
    ): AVVec2 {
        return avSampleLocalVelocity(agent, neighbors, options, false);
    }
}
