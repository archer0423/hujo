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
  UITransform,
  VideoPlayer,
  WebView,
  Widget,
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
