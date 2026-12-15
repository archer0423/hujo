/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Button, Node } from 'cc';

import type { JournalLogger } from '../../core/journal';
import type { ClickOptions } from '../../skill/click';
import type { HoldOptions } from '../../skill/hold';
import type { PressOptions } from '../../skill/press';
import type { CargoGuiURI, GuiLayer } from './gui.typings';

/** 点击组 */
export type OneClick = [
  btn: Button | Node,
  code: string,
  options?: Partial<Pick<ClickOptions, 'onResponse' | 'validate' | 'onValidationFail'>>,
];

/** 按下组 */
export type OnePress = [
  btn: Button | Node,
  code: string,
  options?: Partial<
    Pick<PressOptions, 'duration' | 'zoom' | 'onResponse' | 'validate' | 'onValidationFail'>
  >,
];

/** 长按组 */
export type OneHold = [
  btn: Button | Node,
  code: string,
  options?: Partial<Pick<HoldOptions, 'activation' | 'increment'>>,
];

/** 悬停组 */
export type OneHover = [btn: Button | Node, code: string];

/** Gui 视图接口 */
export interface GuiViewApi {
  /** 视图资产标识 */
  readonly uri: CargoGuiURI;
  /** 视图根节点 */
  readonly root: Node;
  /** 视图所属层级 */
  readonly layer: GuiLayer;
  /** 视图编号（添加到层时由层分配） */
  readonly id: number;
  /** 视图别名 */
  readonly alias: string;
  /** 专属日志记录器 */
  readonly logger: JournalLogger;
  /** 构建视图结构 */
  setup(): void;
  /** 打开视图 */
  open(): Promise<void>;
  /** 尝试关闭视图（自身） */
  close(): Promise<boolean>;
  /** 视图聚焦 */
  focus(): void;
  /** 视图失焦 */
  blur(): void;
  /** 视图进入开始回调 */
  onEnterBegan(): Promise<void>;
  /** 视图进入结束回调 */
  onEnterEnded(): Promise<void>;
  /** 视图退出开始回调 */
  onExitBegan(): Promise<void>;
  /** 视图退出结束回调 */
  onExitEnded(): Promise<void>;
  /** 点击到视图外部回调 */
  onHitOutside(): void;
  /**
   * 批量绑定按钮点击事件
   * @param items 按钮序列
   */
  bindClick(...items: OneClick[]): void;
  /**
   * 批量解绑按钮点击事件
   * @param items 按钮序列
   */
  unbindClick(...items: OneClick[0][]): void;
  /**
   * 批量绑定按钮按下事件
   * @param items 按钮序列
   */
  bindPress(...items: OnePress[]): void;
  /**
   * 批量解绑按钮按下事件
   * @param items 按钮序列
   */
  unbindPress(...items: OnePress[0][]): void;
  /**
   * 批量绑定按钮长按事件
   * @param items 按钮序列
   */
  bindHold(...items: OneHold[]): void;
  /**
   * 批量解绑按钮长按事件
   * @param items 按钮序列
   */
  unbindHold(...items: OneHold[0][]): void;
  /**
   * 批量绑定按钮悬停事件
   * @param items 按钮序列
   */
  bindHover(...items: OneHover[]): void;
  /**
   * 批量解绑按钮悬停事件
   * @param items 按钮序列
   */
  unbindHover(...items: OneHover[0][]): void;
}
