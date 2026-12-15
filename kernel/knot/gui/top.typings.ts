/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { KnotOptions } from '../../core/knot';
import type { GuiApsectApi } from './aspect.typings';

/** 视图顶层配置 */
export interface GuiTopOptions extends KnotOptions {
  /** 判定属于快速连点的时间间隔（在此时间内响应将被排除，默认 300 ms） */
  quickTouchInterval?: number;
}

/** 视图顶层接口 */
export interface GuiTopApi extends GuiApsectApi<GuiTopOptions> {
  /** 是否开启快速连点拦截 */
  quickTouchInterception: boolean;
  /** 判定属于快速连点的时间间隔（在此时间内响应将被排除） */
  quickTouchInterval: number;
}
