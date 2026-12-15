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
import type { GuiView } from './view';

/** 非模态弹窗层配置 */
export interface GuiPopupOptions extends KnotOptions {}

/** 非模态弹窗层接口 */
export interface GuiPopupApi extends GuiApsectApi<GuiPopupOptions> {
  /** 基础视图进入动画 */
  onEnter: (view: GuiView) => Promise<void>;
  /** 基础视图退出动画 */
  onExit: (view: GuiView) => Promise<void>;
}
