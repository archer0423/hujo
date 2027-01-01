/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
/** 二维向量 */
export interface AVVec2 {
    x: number;
    y: number;
}

/** 局部避障角色标识（可选，用于在邻居列表中排除自身） */
export type AVAgentId = string | number;

/** 局部避障角色状态 */
export interface AVLocalAgent {
    /** 角色标识；省略时按对象引用排除自身 */
    id?: AVAgentId;
    position: AVVec2;
    velocity: AVVec2;
    /** 期望速度（通常指向目标，大小不超过 maxSpeed） */
    prefVelocity: AVVec2;
    radius: number;
    maxSpeed: number;
}

/** 局部避障通用选项 */
export interface AVLocalOptions {
    /** 时间步长，默认 0.25 */
    dt?: number;
    /** 碰撞预测时间视野，默认 2 */
    timeHorizon?: number;
    /** VO / RVO2 采样方向数，默认 32 */
    sampleCount?: number;
}

/** 避障策略类别 */
export type AVStrategyKind = 'grid' | 'local';
