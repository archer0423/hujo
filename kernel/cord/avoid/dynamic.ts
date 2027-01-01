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

/** 方案一：动态障碍 + 重新寻路 */
export class AVDynamicStrategy extends AVGridStrategy {
    public readonly name = 'dynamic';

    public constructor(map: PFMap) {
        super(map);
    }

    // public
    public block(row: number, col: number): this {
        this.__blocked.add(this.__key(row, col));
        return this;
    }

    public unblock(row: number, col: number): this {
        this.__blocked.delete(this.__key(row, col));
        return this;
    }

    public isBlocked(row: number, col: number): boolean {
        return this.__blocked.has(this.__key(row, col));
    }

    public clearObstacles(): this {
        this.__blocked.clear();
        return this;
    }

    public override reset(): void {
        this.__blocked.clear();
    }

    public find(start: PFGrid, end: PFGrid): PFGrid[] | null {
        const grids = this._map.cfg.grids;
        const touched: Array<{ grid: PFGrid; pass: PFGrid[2] }> = [];
        try {
            for (const key of this.__blocked) {
                const grid = grids[key];
                if (!grid) continue;
                touched.push({ grid, pass: grid[2] });
                grid[2] = 0;
            }
            return this._map.find(start, end);
        } finally {
            for (let i = touched.length - 1; i >= 0; i--) {
                touched[i].grid[2] = touched[i].pass;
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

    private readonly __blocked = new Set<number>();
}
