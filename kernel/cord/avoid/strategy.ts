/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import type { PFMap } from '../path-finding/map';
import type { PFGrid } from '../path-finding/typings';
import type { AVLocalAgent, AVLocalOptions, AVStrategyKind, AVVec2 } from './typings';

/** 避障策略基类 */
export abstract class AVStrategy {
    /** 策略唯一名称，用于统筹类注册与切换 */
    public abstract readonly name: string;
    /** 策略类别 */
    public abstract readonly kind: AVStrategyKind;

    /** 清空策略内部状态 */
    public reset(): void {
        // 默认无状态
    }
}

/** 网格避障策略基类（方案一 / 方案二） */
export abstract class AVGridStrategy extends AVStrategy {
    public readonly kind = 'grid' as const;

    protected constructor(protected readonly _map: PFMap) {
        super();
    }

    // public
    public get map(): PFMap {
        return this._map;
    }

    /** 在当前动态覆盖下寻路；map 本体在调用结束后保持原状 */
    public abstract find(start: PFGrid, end: PFGrid): PFGrid[] | null;

    /** 在当前动态覆盖下判断是否可达 */
    public canArrive(start: PFGrid, end: PFGrid): boolean {
        return this.find(start, end) !== null;
    }
}

/** 局部避障策略基类（方案三） */
export abstract class AVLocalStrategy extends AVStrategy {
    public readonly kind = 'local' as const;

    // public
    /** 为单个角色计算下一步速度；不会修改入参对象 */
    public abstract computeVelocity(
        agent: AVLocalAgent,
        neighbors: readonly AVLocalAgent[],
        options?: AVLocalOptions,
    ): AVVec2;

    /** 同时为所有角色计算速度并推进位置与速度 */
    public step(agents: AVLocalAgent[], dt: number, options?: AVLocalOptions): void {
        if (!Number.isFinite(dt) || dt <= 0) throw new RangeError('时间步长必须为正数');
        const merged: AVLocalOptions = { ...options, dt };
        const nextVelocities = agents.map((agent) => this.computeVelocity(agent, agents, merged));
        for (let i = 0; i < agents.length; i++) {
            const agent = agents[i];
            const velocity = nextVelocities[i];
            agent.velocity = velocity;
            agent.position = {
                x: agent.position.x + velocity.x * dt,
                y: agent.position.y + velocity.y * dt,
            };
        }
    }
}
