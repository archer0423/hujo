/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import type { PFGrid } from '../path-finding/typings';
import { AVGridStrategy, AVLocalStrategy, AVStrategy } from './strategy';
import type { AVLocalAgent, AVLocalOptions, AVStrategyKind, AVVec2 } from './typings';

/** 避障统筹类：注册、选择并调用当前避障策略 */
export class AVManager {
    // public
    /** 注册策略；名称重复时抛错 */
    public register(strategy: AVStrategy): this {
        if (!(strategy instanceof AVStrategy)) throw new TypeError('避障策略必须是 AVStrategy 实例');
        if (this.__strategies.has(strategy.name)) throw new Error(`避障策略已注册: ${strategy.name}`);
        this.__strategies.set(strategy.name, strategy);
        if (this.__activeName === null) this.__activeName = strategy.name;
        return this;
    }

    /** 选择当前生效的策略 */
    public use(name: string): this {
        if (!this.__strategies.has(name)) throw new Error(`未找到避障策略: ${name}`);
        this.__activeName = name;
        return this;
    }

    /** 移除已注册策略；若移除的是当前策略，则当前策略置空 */
    public unregister(name: string): boolean {
        if (!this.__strategies.delete(name)) return false;
        if (this.__activeName === name) this.__activeName = null;
        return true;
    }

    public has(name: string): boolean {
        return this.__strategies.has(name);
    }

    public get<T extends AVStrategy = AVStrategy>(name: string): T | undefined {
        return this.__strategies.get(name) as T | undefined;
    }

    /** 已注册策略名称，按注册顺序排列 */
    public names(): string[] {
        return Array.from(this.__strategies.keys());
    }

    /** 已注册策略实例，按注册顺序排列 */
    public list(): AVStrategy[] {
        return Array.from(this.__strategies.values());
    }

    public clear(): void {
        this.__strategies.clear();
        this.__activeName = null;
    }

    /** 重置所有已注册策略的内部状态 */
    public reset(): void {
        for (const strategy of this.__strategies.values()) strategy.reset();
    }

    public get activeName(): string | null {
        return this.__activeName;
    }

    public get active(): AVStrategy | null {
        return this.__activeName === null ? null : this.__strategies.get(this.__activeName) ?? null;
    }

    /** 使用当前网格策略寻路；当前策略不是网格策略时抛错 */
    public findPath(start: PFGrid, end: PFGrid): PFGrid[] | null {
        const strategy = this.__require('grid') as AVGridStrategy;
        return strategy.find(start, end);
    }

    /** 使用当前局部策略计算单个角色的下一步速度；当前策略不是局部策略时抛错 */
    public computeVelocity(
        agent: AVLocalAgent,
        neighbors: readonly AVLocalAgent[],
        options?: AVLocalOptions,
    ): AVVec2 {
        const strategy = this.__require('local') as AVLocalStrategy;
        return strategy.computeVelocity(agent, neighbors, options);
    }

    /** 使用当前局部策略推进所有角色；当前策略不是局部策略时抛错 */
    public step(agents: AVLocalAgent[], dt: number, options?: AVLocalOptions): void {
        const strategy = this.__require('local') as AVLocalStrategy;
        strategy.step(agents, dt, options);
    }

    // private
    private __require(kind: AVStrategyKind): AVStrategy {
        const strategy = this.active;
        if (strategy === null) throw new Error('未选择避障策略');
        if (strategy.kind !== kind) {
            const expected = kind === 'grid' ? '网格' : '局部';
            throw new Error(`当前避障策略不是${expected}策略: ${strategy.name}`);
        }
        return strategy;
    }

    private readonly __strategies = new Map<string, AVStrategy>();
    private __activeName: string | null = null;
}
