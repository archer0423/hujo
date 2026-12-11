/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import {
  dragonBones,
  js,
  sp,
  tween,
  AudioSource,
  BlockInputEvents,
  Button,
  Camera,
  Canvas,
  Component,
  Constructor,
  EditBox,
  Graphics,
  Label,
  Layout,
  Mask,
  Node,
  PageView,
  ParticleSystem2D,
  ProgressBar,
  RichText,
  RigidBody2D,
  ScrollBar,
  ScrollView,
  Slider,
  Sorting2D,
  Sprite,
  TiledMap,
  TiledTile,
  Toggle,
  ToggleContainer,
  Tween,
  UITransform,
  VideoPlayer,
  WebView,
  Widget,
  macro,
  game,
  EventTouch,
  Vec2,
  v2,
} from 'cc';

import { journal } from '../core/journal';
import { QuickInvoke } from './invoker';

/** UI 组件别名 */
const uiPropsAlias: Record<string, string> = {
  Button: 'btn',
  Label: 'text',
  RichText: 'rich',
  UITransform: 'transform',
  Sprite: 'image',
  Mask: 'mask',
  Graphics: 'pen',
  ScrollView: 'sroller',
  ScrollBar: 'srollbar',
  PageView: 'page',
  Slider: 'slider',
  TiledMap: 'tiledmap',
  TiledTile: 'tiledtile',
  Canvas: 'canvas',
  Camera: 'camera',
  Layout: 'layout',
  ProgressBar: 'probar',
  Toggle: 'toggle',
  ToggleContainer: 'toggles',
  VideoPlayer: 'video',
  AudioSource: 'audio',
  WebView: 'web',
  Widget: 'widget',
  ParticleSystem2D: 'particle',
  BlockInputEvents: 'blockie',
  EditBox: 'edit',
  Skeleton: 'spine',
  ArmatureDisplay: 'loong',
  Sorting2D: 'sorting2d',
  RigidBody2D: 'body2d',
} as const;

/** UI 组件 */
export interface UiProps {
  btn: Button;
  text: Label;
  rich: RichText;
  transform: UITransform;
  image: Sprite;
  mask: Mask;
  pen: Graphics;
  sroller: ScrollView;
  srollbar: ScrollBar;
  page: PageView;
  slider: Slider;
  tiledmap: TiledMap;
  tiledtile: TiledTile;
  canvas: Canvas;
  camera: Camera;
  layout: Layout;
  probar: ProgressBar;
  toggle: Toggle;
  toggles: ToggleContainer;
  video: VideoPlayer;
  audio: AudioSource;
  web: WebView;
  widget: Widget;
  particle: ParticleSystem2D;
  blockie: BlockInputEvents;
  edit: EditBox;
  spine: sp.Skeleton;
  dragon: dragonBones.ArmatureDisplay;
  sorting2d: Sorting2D;
  body2d: RigidBody2D;

  [k: string]: Component;
}

/**
 * 附加组件（获取节点上的唯一组件，如果不存在则添加新的实例）
 * @param node 节点
 * @param ctor 组件
 * @returns 组件实例
 */
export function AttachComp<C extends Component>(node: Node, ctor: Constructor<C>) {
  return node.getComponent(ctor) ?? node.addComponent(ctor);
}

/**
 * 获取节点具名的所有组件（UI 属性）
 * @param node 节点
 * @returns UI 属性映射表
 */
export function GetUiProps(node: Node): Partial<UiProps> {
  if (!('props' in node)) {
    const props = Object.create(null);
    for (const com of node.components) {
      const name = js.getClassName(com);
      const dot = name.indexOf('.');
      const key = dot > 0 ? name.slice(dot + 1) : name;
      const ret = key in uiPropsAlias ? uiPropsAlias[key] : key.toLowerCase();
      props[ret] = com;
    }
    Object.defineProperty(node, 'props', { value: props });
  }
  return (<any>node).props!;
}

/** 点击回调接口 */
export interface Clicker {
  (...args: any[]): void;
}

/**
 * 快捷绑定按钮点击回调
 * @tip 同名回调将被覆盖
 * @param btn 按钮
 * @param options 配置
 */
export function QuickBindClicker(
  btn: Button | Node,
  options: {
    /** 回调别名 */
    alias: string;
    /** 点击回调 */
    clicker: Clicker;
    /** 回调 this 指向 */
    thisPtr?: unknown;
    /** 入参 */
    args?: any[];
    /** 前置响应（不论校验结果都会先 clicker 执行） */
    onResponse?: Clicker;
    /** 前置校验 */
    validate?: () => boolean;
    /** 前置校验失败回调 */
    onValidationFail?: Function;
  }
) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = (target.__clickers__ ??= new Map());
  const { alias, thisPtr, clicker, args, validate, onValidationFail, onResponse } = options;

  if (clickers.has(alias)) {
    // 自动解绑同名回调
    QuickUnbindClicker(btn, alias);
  }

  const onClick = function () {
    // 前置响应
    onResponse?.();
    // 前置校验
    if (validate && !validate()) {
      onValidationFail?.();
      return;
    }
    // 点击回调
    QuickInvoke(clicker, thisPtr, ...(args ?? []));
  };
  clickers.set(alias, onClick);
  target.on(Button.EventType.CLICK, onClick);

  if (!target.__auto_unbinder__) {
    const unbinder = (target.__auto_unbinder__ = function () {
      delete target.__auto_unbinder__;
      QuickUnbindAllClickers(btn);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑按钮点击回调
 * @param btn 按钮
 * @param alias 别名
 */
export function QuickUnbindClicker(btn: Button | Node, alias: string) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = target.__clickers__;
  if (clickers && clickers.has(alias)) {
    target.off(Button.EventType.CLICK, clickers.get(alias));
    clickers.delete(alias);
    if (clickers.size === 0) {
      delete target.__clickers__;
    }
  }
}

/**
 * 快捷解绑按钮所有的点击回调
 * @param btn 按钮
 */
export function QuickUnbindAllClickers(btn: Button | Node) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = target.__clickers__;
  if (clickers) {
    for (const alias in clickers) {
      QuickUnbindClicker(target, alias);
    }
    delete target.__clickers__;
  }
}

/** 长按回调接口 */
export interface Holder {
  (count: number, ...args: any[]): void;
}

/**
 * 快捷绑定按钮的长按动作
 * @param btn 按钮
 * @param options 配置
 */
export function QuickBindHoldAction(
  btn: Button | Node,
  options: {
    /** 回调别名 */
    alias: string;
    /** 按住回调 */
    holder: Holder;
    /** 回调 this 指向 */
    thisPtr?: unknown;
    /** 激活延迟 */
    activation?: number;
    /** 增量触发 */
    increment?: number;
    /** 入参 */
    args?: any[];
  }
) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __holders__?: Map<string, Function>;
  };
  const holders = (target.__holders__ ??= new Map());
  const { alias, thisPtr, holder, args, activation, increment } = {
    activation: 0.3,
    increment: 0.1,
    ...options,
  };

  if (holders.has(`${alias}onStart`)) {
    // 自动解绑同名回调
    QuickUnbindHoldAction(btn, alias);
  }

  let elapsed: number = 0;
  let count: number = 0;
  let stopped = false;
  let loc: Vec2 = v2();
  const uit = target.getComponent(UITransform)!;
  const timer = target.components[0];
  function tick() {
    elapsed += game.deltaTime;
    if (elapsed - activation - increment > 0) {
      elapsed -= increment;
      QuickInvoke(holder, thisPtr, ++count, args);
    }
  }
  function startTimer() {
    timer.schedule(tick, 0, macro.REPEAT_FOREVER);
    stopped = false;
  }
  function stopTimer() {
    timer.unschedule(tick);
    stopped = true;
    elapsed = 0;
    count = 0;
  }
  function onMoved(event: EventTouch) {
    if (!stopped && !uit.hitTest(event.getLocation(loc))) {
      stopTimer();
    }
  }

  holders.set(`${alias}#onStart`, startTimer);
  holders.set(`${alias}#onCancel`, stopTimer);
  holders.set(`${alias}#onEnded`, stopTimer);
  holders.set(`${alias}#onMoved`, onMoved);
  holders.set(`${alias}#onLeave`, stopTimer);
  target.on(Node.EventType.TOUCH_START, startTimer);
  target.on(Node.EventType.TOUCH_CANCEL, stopTimer);
  target.on(Node.EventType.TOUCH_END, stopTimer);
  target.on(Node.EventType.TOUCH_MOVE, onMoved);
  // target.on(Node.EventType.MOUSE_LEAVE, stopTimer);

  if (!target.__auto_unbinder__) {
    const unbinder = (target.__auto_unbinder__ = function () {
      stopTimer();
      delete target.__auto_unbinder__;
      QuickUnbindAllHoldActions(target);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑按钮长按回动作
 * @param btn 按钮
 * @param clicker 点击回调
 */
export function QuickUnbindHoldAction(btn: Button | Node, alias: string) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __holders__?: Map<string, Function>;
  };
  const holders = target.__holders__;
  if (holders && holders.has(`${alias}onStart`)) {
    target.off(Node.EventType.TOUCH_START, holders.get(`${alias}#onStart`));
    target.off(Node.EventType.TOUCH_END, holders.get(`${alias}#onEnded`));
    target.off(Node.EventType.TOUCH_CANCEL, holders.get(`${alias}#onCancel`));
    target.off(Node.EventType.TOUCH_MOVE, holders.get(`${alias}##onMoved`));
    target.off(Node.EventType.MOUSE_LEAVE, holders.get(`${alias}#onLeave`));
    holders.delete(alias);
    if (holders.size === 0) {
      delete target.__holders__;
    }
  }
}

/**
 * 快捷解绑按钮所有的长按动作
 * @param btn 按钮
 */
export function QuickUnbindAllHoldActions(btn: Button | Node) {
  const target = (btn instanceof Button ? btn.node : btn) as Node & {
    __auto_unbinder__?: Function;
    __holders__?: Map<string, Function>;
  };
  const holders = target.__holders__;
  if (holders) {
    for (const alias in holders) {
      QuickUnbindHoldAction(target, alias);
    }
    delete target.__holders__;
  }
}

/**
 * 快捷绑定节点的点击动作
 * @param node 节点
 * @param options 配置
 */
export function QuickBindPressAction(
  node: Node,
  options: {
    /** 动作别名 */
    alias: string;
    /** 点击回调 */
    clicker: Clicker;
    /** 回调 this 指向 */
    thisPtr?: unknown;
    /** 入参 */
    args?: any[];
    /** 动作持续间隔 */
    duration?: number;
    /** 缩放系数 */
    zoom?: number;
    /** 前置响应（不论校验结果都会先 clicker 执行） */
    onResponse?: Clicker;
    /** 前置校验 */
    validate?: () => boolean;
    /** 前置校验失败回调 */
    onValidationFail?: Function;
  }
) {
  options.zoom ??= 0.98;
  options.duration ??= 0.1;

  const { zoom, duration, alias, thisPtr, clicker, args, validate, onValidationFail, onResponse } =
    options;
  const target = node as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = (target.__clickers__ ??= new Map());
  const scaleF = node.getScale();
  const scaleT = node.getScale().multiplyScalar(zoom);
  const onStart = function () {
    Tween.stopAllByTag(777);
    tween(node)
      .tag(777)
      .set({ scale: scaleF })
      .to(duration, { scale: scaleT }, { easing: 'smooth' })
      .start();
  };
  const onCancel = function () {
    Tween.stopAllByTag(778);
    tween(node).tag(778).to(duration, { scale: scaleF }, { easing: 'smooth' }).start();
  };
  const onEnded = function () {
    // 执行动画
    Tween.stopAllByTag(778);
    tween(node).tag(778).to(duration, { scale: scaleF }, { easing: 'smooth' }).start();

    // 前置响应
    onResponse?.();

    // 前置校验
    if (validate && !validate()) {
      onValidationFail?.();
      return;
    }

    // 点击回调
    QuickInvoke(clicker, thisPtr, ...(args ?? []));
  };

  if (clickers.has(`${alias}onStart`)) {
    // 自动解绑同名回调
    QuickUnbindPressAction(node, alias);
  }

  clickers.set(`${alias}#onStart`, onStart);
  clickers.set(`${alias}#onCancel`, onCancel);
  clickers.set(`${alias}#onEnded`, onEnded);
  target.on(Node.EventType.TOUCH_START, onStart);
  target.on(Node.EventType.TOUCH_CANCEL, onCancel);
  target.on(Node.EventType.TOUCH_END, onEnded);

  if (!target.__auto_unbinder__) {
    const unbinder = (target.__auto_unbinder__ = function () {
      delete target.__auto_unbinder__;
      QuickUnbindAllPressActions(node);
    });
    target.once(Node.EventType.NODE_DESTROYED, unbinder);
  }
}

/**
 * 快捷解绑节点的点击动作
 * @param node 节点
 * @param alias 动作别名
 */
export function QuickUnbindPressAction(node: Node, alias: string) {
  const target = node as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = target.__clickers__;
  if (clickers) {
    if (clickers.has(`${alias}#onStart`)) {
      target.off(Node.EventType.TOUCH_START, clickers.get(`${alias}#onStart`));
      target.off(Node.EventType.TOUCH_CANCEL, clickers.get(`${alias}#onCancel`));
      target.off(Node.EventType.TOUCH_END, clickers.get(`${alias}#onEnded`));
      clickers.delete(`${alias}#onStart`);
      clickers.delete(`${alias}#onCancel`);
      clickers.delete(`${alias}#onEnded`);
      if (clickers.size === 0) {
        delete target.__clickers__;
      }
    }
  }
}

/**
 * 快捷解绑节点的所有点击动作
 * @param node 节点
 */
export function QuickUnbindAllPressActions(node: Node) {
  const target = node as Node & {
    __auto_unbinder__?: Function;
    __clickers__?: Map<string, Function>;
  };
  const clickers = target.__clickers__;
  if (clickers) {
    for (const alias in clickers) {
      QuickUnbindPressAction(node, alias);
    }
    delete target.__clickers__;
  }
}

/** 按钮状态 */
type State = 'active' | 'inactive' | 'disabled';

/** 状态化按钮接口 */
export interface StatefulWrapper {
  /** 获取当前状态 */
  getState: () => State;
  /** 设置当前状态 */
  setState: (s: State) => void;
  /** 切换状态 */
  nextState: () => void;
  /** 移除状态（解除监听） */
  removeState: () => void;
  /** 当前是否处于指定状态 */
  isState(s: State): boolean;
  /** 索引 */
  index: number;
  /** 节点 */
  node: Node;
}

/** 状态化按钮配置 */
export interface StatefulOptions {
  /** 索引 */
  index: number;
  /** 按钮类型 */
  style: 'radio' | 'checkbox';
  /** 初始状态 */
  initialState?: State;
  /** 状态切换回调 */
  onStateChange?: (curr: State, prev?: State) => void;
  /** 激活回调 */
  onActive?: () => void;
  /** 失活回调 */
  onInactive?: () => void;
  /** 禁用回调 */
  onDisable?: () => void;
  /** 回调 this 指向 */
  thisPtr?: unknown;
  /** 前置响应（不论校验结果都会先 clicker 执行） */
  onResponse?: () => void;
  /** 后置响应 */
  onPostResponse?: () => void;
  /** 前置校验 */
  validate?: () => boolean;
  /** 前置校验失败回调 */
  onValidationFail?: Function;
}

/**
 * 状态化按钮
 * @param node 节点
 * @param options 配置
 * @returns
 */
export function Stateful(node: Node, options: StatefulOptions): StatefulWrapper {
  const {
    index,
    thisPtr,
    initialState,
    onStateChange,
    onActive,
    onInactive,
    onDisable,
    onResponse,
    onPostResponse,
    validate,
    onValidationFail,
    style,
  } = options;
  let state: State = initialState ?? 'inactive';

  function getState() {
    return state;
  }

  function setState(s: State) {
    if (state !== s) {
      const prev = state;
      state = s;
      syncState(s, prev);
      return true;
    }
    return false;
  }

  function isState(s: State) {
    return state === s;
  }

  function syncState(curr: State, prev?: State) {
    QuickInvoke(onStateChange, thisPtr, curr, prev);
    switch (state) {
      case 'active':
        QuickInvoke(onActive, thisPtr);
        break;
      case 'inactive':
        QuickInvoke(onInactive, thisPtr);
        break;
      case 'disabled':
        QuickInvoke(onDisable, thisPtr);
        break;
    }
  }

  function nextState() {
    switch (state) {
      case 'active':
        setState('inactive');
        return true;
      case 'inactive':
        setState('active');
        return true;
      case 'disabled':
        return false;
    }
  }

  function removeState() {
    QuickUnbindClicker(node, 'stateful');
  }

  function onClick() {
    if (isState('disabled')) {
      return;
    }

    if (style === 'radio') {
      // 已经选中时，不会再选中
      if (isState('active')) {
        return;
      }
    }

    if (nextState()) {
      onPostResponse?.();
    }
  }

  QuickBindPressAction(node, {
    alias: 'stateful',
    clicker: onClick,
    thisPtr: undefined,
    onResponse,
    validate,
    onValidationFail,
  });

  syncState(state);

  return { getState, setState, nextState, removeState, isState, index, node };
}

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

/**
 * 构建视图结构
 * @param root 根节点
 * @param struct 结构
 * @returns
 */
export function BuildSchema(
  root: Node,
  struct: Record<string, [path: string, ctor: Constructor<Node | Component>]>
) {
  const schema: Record<string, Node | Component | undefined> = {};
  for (const alias in struct) {
    const [path, ctor] = struct[alias];
    const name = js.getClassName(ctor);
    const node = path === '' || path === '.' ? root : root.getChildByPath(path);
    if (!node) {
      schema[alias] = undefined;
      journal.system.warn(`节点不存在 >>> ${alias} | ${path}`);
      continue;
    }
    if (name === 'cc.Node') {
      schema[alias] = node!;
    } else {
      const comp = node.getComponent(ctor as Constructor<Component>);
      if (!comp) {
        schema[alias] = undefined;
        journal.system.warn(`组件不存在 >>> ${alias} | ${path}@${name}`);
        continue;
      }
      schema[alias] = comp;
    }
  }
  return schema;
}
