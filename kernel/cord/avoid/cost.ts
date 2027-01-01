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
import { AVGridStrategy } from './strategy';

/** 方案二：动态代价地图 + 惩罚权重寻路（只叠加非负惩罚，不降低原始权重） */
export class AVCostStrategy extends AVGridStrategy {
    public readonly name = 'cost';

    public constructor(map: PFMap) {
        super(map);
    }

    // public
    public setPenalty(row: number, col: number, penalty: number): this {
        if (!Number.isFinite(penalty) || penalty < 0) throw new RangeError('避障代价必须为非负有限数');
        const key = this.__key(row, col);
        if (penalty === 0) this.__penalties.delete(key);
        else this.__penalties.set(key, penalty);
        return this;
    }

    public addPenalty(row: number, col: number, delta: number): this {
        if (!Number.isFinite(delta) || delta < 0) throw new RangeError('避障代价增量必须为非负有限数');
        const key = this.__key(row, col);
        const next = (this.__penalties.get(key) ?? 0) + delta;
        if (!Number.isFinite(next)) throw new RangeError('避障代价溢出');
        if (next === 0) this.__penalties.delete(key);
        else this.__penalties.set(key, next);
        return this;
    }

    public clearPenalty(row: number, col: number): this {
        this.__penalties.delete(this.__key(row, col));
        return this;
    }

    public clearPenalties(): this {
        this.__penalties.clear();
        return this;
    }

    public penaltyAt(row: number, col: number): number {
        return this.__penalties.get(this.__key(row, col)) ?? 0;
    }

    public override reset(): void {
        this.__penalties.clear();
    }

    public find(start: PFGrid, end: PFGrid): PFGrid[] | null {
        const grids = this._map.cfg.grids;
        const touched: Array<{ grid: PFGrid; weight: number }> = [];
        try {
            for (const [key, penalty] of this.__penalties) {
                const grid = grids[key];
                if (!grid) continue;
                touched.push({ grid, weight: grid[4] });
                const base = Number.isFinite(grid[4]) && grid[4] > 0 ? grid[4] : 1;
                const next = base + penalty;
                grid[4] = Number.isFinite(next) ? next : Number.MAX_VALUE;
            }
            return this._map.find(start, end);
        } finally {
            for (let i = touched.length - 1; i >= 0; i--) {
                touched[i].grid[4] = touched[i].weight;
            }
        }
    }

    // private
    private __key(row: number, col: number): number {
        if (!Number.isInteger(row) || !Number.isInteger(col) || this._map.isOutOfBounds(row, col)) {
            throw new Error('超出边界啦~');
        }
        return row * this._map.cfg.cols + col;
    }

    private readonly __penalties = new Map<number, number>();
}
