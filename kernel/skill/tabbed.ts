/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { QuickInvoke } from './invoker';
import type { StatefulWrapper } from './stateful';

/** 标签页配置 */
export interface TabbedOptions {
  /** 激活的标签页 */
  index: number;
  thisPtr?: unknown;
  onTabChanged: (curr: number, prev?: number) => void;
}

/** 标签页接口 */
export interface TabbedWrapper {
  /** 获取当前标签页索引 */
  getTabIndex: () => number;
  /** 设置当前标签页索引 */
  setTabIndex: (tab: number, force?: boolean) => void;
}

/**
 * 标签页
 * @param items
 * @param options
 * @returns
 */
export function Tabbed(items: StatefulWrapper[], options: TabbedOptions): TabbedWrapper {
  if (items.length === 0) {
    throw '不存在标签页';
  }

  const mappings: Record<number, StatefulWrapper> = items.reduce((acc, curr) => {
    acc[curr.index] = curr;
    return acc;
  }, Object.create(null));
  const tabs = items.map((v) => v.index);
  const compact = new Set(tabs).size;
  if (compact < items.length) {
    throw '请勿添加相同的标签索引';
  }

  const { index, onTabChanged, thisPtr } = options;
  const head = items[0].index;
  let tabIndex = index ? (mappings[index] ? index : head) : head;

  function getTabIndex() {
    return tabIndex;
  }

  function setTabIndex(tab: number, force?: boolean) {
    if (force) {
      changeTab(tab);
    } else {
      if (tabIndex !== tab) {
        changeTab(tab);
      }
    }
  }

  function changeTab(tab: number) {
    if (mappings[tab] && !mappings[tab].isState('disabled')) {
      const prev = tabIndex;
      tabIndex = tab;
      for (const item of items) {
        item.setState(item.index === tab ? 'active' : 'inactive');
      }
      QuickInvoke(onTabChanged, thisPtr, tab, prev);
    }
  }

  return { getTabIndex, setTabIndex };
}
