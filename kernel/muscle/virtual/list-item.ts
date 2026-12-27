/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { _decorator } from 'cc';

import Muscle from '../muscle';

const { ccclass } = _decorator;

/**
 * 虚拟列表子项
 */
@ccclass('ListItem')
export abstract class ListItem<T = any> extends Muscle {
  /** 索引 */
  public index: number = -1;
  /** 获取真实尺寸 */
  public abstract getMeasuredSize(): number;
  /** 同步数据 */
  public abstract sync(data: T, index: number): void;
  /** 回收清理 */
  public abstract recycle(): void;
}
