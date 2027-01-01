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

/** 方案三-b：Reciprocal Velocity Obstacles（互惠速度障碍采样，双方各承担一半责任） */
export class AVRVO2Strategy extends AVLocalStrategy {
    public readonly name = 'rvo2';

    // public
    public computeVelocity(
        agent: AVLocalAgent,
        neighbors: readonly AVLocalAgent[],
        options?: AVLocalOptions,
    ): AVVec2 {
        return avSampleLocalVelocity(agent, neighbors, options, true);
    }
}
