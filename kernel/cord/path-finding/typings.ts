/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/** 网格坐标 */
export type PFPoint = [row: number, col: number];

/** 网格通行状态 (0:堵塞 1:通畅) */
export type PFPass = 0 | 1;

/** 网格可见性 (0:隐藏 1:半隐 2:显示) */
export type PFVisibility = 0 | 1 | 2;

/** 网格信息 (row, col, 通行状态, 可见性, 权重) */
export type PFGrid = [
  row: number,
  col: number,
  pass: PFPass,
  visibility: PFVisibility,
  weight: number,
];

/** 移动方向 (4:四方向 8:八方向) */
export type PFDirectional = 4 | 8;

/** 寻路算法 (astar: 默认 A*; bidirectional: 双向 A*) */
export type PFAlgorithm = 'astar' | 'bidirectional';

/** 地图配置 */
export interface PFMapConfig {
  /** 网格宽度 */
  cellWidth: number;
  /** 网格高度 */
  cellHeight: number;
  /** 竖向格子数目 */
  rows: number;
  /** 横向格子数目 */
  cols: number;
  /** 网格数据 */
  grids: PFGrid[];
  /** 地图编号 */
  id: number;
  /** 方向 */
  directional: PFDirectional;
  /** 默认寻路算法 (未显式传入 agent 类时生效; 默认 astar, 或双向 A*) */
  algorithm?: PFAlgorithm;
  /** 背景图像 */
  background: {
    /** 图像路径 */
    path: string;
    /** 图像宽度 */
    width: number;
    /** 图像高度 */
    height: number;
    /** 图像偏移 */
    offset: [number, number];
  };
}

/** 寻路代理配置 */
export type PFAgentConfig = Pick<PFMapConfig, 'rows' | 'cols' | 'grids' | 'directional'>;
