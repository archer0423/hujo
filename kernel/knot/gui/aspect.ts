/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Layers, Node, UITransform } from 'cc';

import type { KnotOptions } from '../../core/knot';
import { Knot } from '../../core/knot';
import { SetProperty } from '../../skill/dict';
import type { LauncherApi } from '../launcher/launcher.typings';
import type { GuiApsectApi } from './aspect.typings';
import type { CargoGuiURI, GuiApi, GuiLayer } from './gui.typings';
import type { GuiViewApi } from './view.typings';

/**
 * 视图层切片结点
 * @tip 打开视图流程: `preOpen` > `didOpen` -> `_onDidOpenBegan` -> `_onDidOpenEnded`
 * @tip 关闭视图流程: `preClose` > `didClose` -> `_onDidCloseBegan` -> `_onDidCloseEnded`
 */
export abstract class GuiLayerApsect<Options extends KnotOptions>
  extends Knot<Options>
  implements GuiApsectApi<Options>
{
  // public

  declare public readonly launcher: LauncherApi;
  declare public readonly gui: GuiApi;

  public constructor() {
    super();

    this._openList = new Map();
  }

  public abstract get layer(): GuiLayer;

  public override get deps(): string[] {
    return ['gui', 'launcher'];
  }

  public get stack(): GuiViewApi[] {
    return [...this._openList.values()];
  }

  public get top(): GuiViewApi | undefined {
    let top: GuiViewApi | undefined;
    for (const [, view] of this._openList) {
      top = view;
    }
    return top;
  }

  public get depth(): number {
    return this._openList.size;
  }

  public isOpen(uri: CargoGuiURI) {
    for (const [, view] of this._openList) {
      if (view.uri === uri) {
        return true;
      }
    }
    return false;
  }

  public abstract preOpen(uri: CargoGuiURI): Promise<boolean>;
  public abstract preClose(view: GuiViewApi): Promise<boolean>;

  public async didOpen(view: GuiViewApi, args?: any): Promise<void> {
    // 添加视图：视图动画与预备
    const id = ++this.__id;
    SetProperty(view, 'id', id);
    SetProperty(view, '_args', args);
    this._openList.set(id, view);
    this.root.addChild(view.root);
    this.gui.refreshMask();
    view.setup();
    await this._onDidOpenBegan(view);
    await view.onEnterBegan();
    await view.onEnterEnded();
    await this._onDidOpenEnded(view);

    return Promise.resolve();
  }

  public async didClose(view: GuiViewApi) {
    // 移除视图：视图动画与清理
    this._openList.delete(view.id);
    await this._onDidCloseBegan(view);
    await view.onExitBegan();
    await view.onExitEnded();
    await this._onDidCloseEnded(view);
    view.root.removeFromParent();
    this.gui.refreshMask();

    return Promise.resolve(view);
  }

  public async closeAll() {
    await Promise.all(this.stack.map((v) => this.gui.close(v)));
  }

  // protected

  /** 视图根节点 */
  public root!: Node;

  /** 已打开视图列表 */
  protected _openList: Map<number, GuiViewApi>;

  protected _attach(): Promise<boolean> {
    const root = new Node(this.trait);
    root.layer = Layers.BitMask.UI_2D;
    root.addComponent(UITransform);
    this.root = root;
    this.launcher.stage.addChild(root);

    this._onDidAttach();

    return Promise.resolve(true);
  }

  protected async _detach(): Promise<boolean> {
    await this.closeAll();
    this._onDidDetach();
    this.root.destroy();
    return Promise.resolve(true);
  }

  /** 视图层级就绪回调 */
  protected _onDidAttach() {}

  /** 视图层级销毁回调 */
  protected _onDidDetach() {}

  /** 视图打开回调（进入前） */
  protected _onDidOpenBegan(_view: GuiViewApi): Promise<void> {
    return Promise.resolve();
  }
  /** 视图打开回调（进入后） */
  protected _onDidOpenEnded(_view: GuiViewApi): Promise<void> {
    return Promise.resolve();
  }
  /** 视图关闭回调（退出前） */
  protected _onDidCloseBegan(_view: GuiViewApi): Promise<void> {
    return Promise.resolve();
  }
  /** 视图关闭回调（退出后） */
  protected _onDidCloseEnded(_view: GuiViewApi): Promise<void> {
    return Promise.resolve();
  }

  // private

  /** 视图编号自增计数器 */
  private __id: number = 0;
}
