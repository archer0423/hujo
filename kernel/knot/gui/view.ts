/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { type Constructor, Node } from 'cc';

import { ioc } from '../../core/ioc';
import type { JournalLogger } from '../../core/journal';
import { journal } from '../../core/journal';
import { QuickBindClick, QuickUnbindAllClick } from '../../skill/click';
import { QuickBindHold, QuickUnbindAllHold } from '../../skill/hold';
import { BuildSchema } from '../../skill/nood';
import { QuickBindPress, QuickUnbindAllPress } from '../../skill/press';
import { Gui } from './gui';
import type { CargoGuiURI, GuiLayer, GuiSchema, GuiStructSchema } from './gui.typings';
import type { GuiViewApi, OneClick, OneHold, OneHover, OnePress } from './view.typings';
import { Hovering } from '../hovering/hovering';

/**
 * Presenter (MVP:P)
 * @tip 视图呈现器生命周期: `init` > `_doEnter` > `_didEnter` > `_doExit` > `_didExit` > `deinit`
 */
export abstract class GuiPresenter<V extends GuiViewApi> {
  // public

  /**
   * 构造
   * @param view 视图
   */
  public constructor(public readonly view: V) {}

  /** 日志记录器 */
  public get logger(): JournalLogger {
    return journal.acquire('gui');
  }

  /** 初始化 */
  public abstract init(): void;

  /** 反初始化 */
  public abstract deinit(): void;

  /** 视图聚焦 */
  public focus() {}

  /** 视图失焦 */
  public blur() {}

  // protected

  /**
   * 按钮点击
   * @param code 代码
   */
  protected _onClick(code: string): void {
    this.logger.debug(`click: ${this.view.alias} -> ${code}`);
  }

  /**
   * 按钮按下
   * @param code 代码
   */
  protected _onPress(code: string): void {
    this.logger.debug(`press: ${this.view.alias} -> ${code}`);
  }

  /**
   * 按钮长按
   * @param code 代码
   */
  protected _onHold(count: number, code: string) {
    this.logger.debug(`hold: ${this.view.alias} -> ${code} | ${count}`);
  }

  /**
   * 按钮悬停
   * @param code 代码
   */
  protected _onHover(hoverIn: boolean, code: string): void {
    this.logger.debug(`hover: ${this.view.alias} -> ${code} | ${hoverIn}`);
  }

  /** 视图进入开始 */
  protected _doEnter() {}

  /** 视图进入结束 */
  protected _didEnter() {}

  /** 视图退出开始 */
  protected _doExit() {}

  /** 视图退出结束 */
  protected _didExit() {}
}

/**
 * View (MVP:V)
 *
 * @tip 视图打开流程: `setup` > `_init` > `_prepare` > `onEnterBegan` > `onEnterEnded` -> `open`
 * @tip 视图关闭流程: `close` > `onExitBegan` > `onExitEnded` > `_deinit`
 */
export abstract class GuiView<S extends GuiSchema = GuiSchema> implements GuiViewApi {
  // public
  declare public readonly uri: CargoGuiURI;
  declare public readonly root: Node;
  declare public readonly layer: GuiLayer;
  declare public readonly id: number;
  declare public readonly alias: string;

  public constructor(
    node: Node,
    struct: GuiStructSchema,
    presenter: Constructor<GuiPresenter<GuiView>>,
  ) {
    this.root = node;
    this.__struct = struct;
    this._presenter = new presenter(this) as GuiPresenter<this>;
  }

  public get logger(): JournalLogger {
    return journal.acquire('gui');
  }

  public bindClick(...items: OneClick[]) {
    const presenter = this._presenter as unknown as { _onClick: GuiPresenter<GuiView>['_onClick'] };
    items.forEach(([btn, code, options]) => {
      options ??= {};
      QuickBindClick(btn, {
        alias: code,
        clicker: presenter._onClick,
        thisPtr: presenter,
        args: [code],
        ...options,
      });
    });
  }

  public unbindClick(...items: OneClick[0][]) {
    items.forEach(QuickUnbindAllClick);
  }

  public bindPress(...items: OnePress[]) {
    const presenter = this._presenter as unknown as { _onPress: GuiPresenter<GuiView>['_onPress'] };
    items.forEach(([btn, code, options]) => {
      options ??= {};
      QuickBindPress(btn, {
        alias: code,
        press: presenter._onPress,
        thisPtr: presenter,
        args: [code],
        ...options,
      });
    });
  }

  public unbindPress(...items: OnePress[0][]) {
    items.forEach(QuickUnbindAllPress);
  }

  public bindHold(...items: OneHold[]) {
    const presenter = this._presenter as unknown as { _onHold: GuiPresenter<GuiView>['_onHold'] };
    items.forEach(([btn, code, options]) => {
      options ??= {};
      QuickBindHold(btn, {
        alias: code,
        holder: presenter._onHold,
        thisPtr: presenter,
        args: [code],
        ...options,
      });
    });
  }

  public unbindHold(...items: OneHold[0][]) {
    items.forEach(QuickUnbindAllHold);
  }

  public bindHover(...items: OneHover[]) {
    const hovering = ioc.resolve(Hovering);
    const presenter = this._presenter as unknown as { _onHover: GuiPresenter<GuiView>['_onHover'] };
    items.forEach(([btn, code]) => {
      const target = btn instanceof Node ? btn : btn.node;
      hovering.addTarget(target, {
        alias: code,
        onHover: presenter._onHover,
        thisPtr: presenter,
      });
    });
  }

  public unbindHover(...items: OneHover[0][]) {
    const hovering = ioc.resolve(Hovering);
    items.forEach((btn) => {
      hovering.removeTarget(btn instanceof Node ? btn : btn.node);
    });
  }

  public setup(): void {
    if (!this._schema) {
      this._schema = BuildSchema(this.root, this.__struct) as S;
      this._init();
    }
    this._prepare();
  }

  public async open(): Promise<void> {}

  public async close(): Promise<boolean> {
    const promise = ioc.resolve(Gui).close(this);
    promise.then(() => this._deinit());
    return promise;
  }

  public focus(): void {
    this._presenter.focus();
  }

  public blur(): void {
    this._presenter.blur();
  }

  public async onEnterBegan(): Promise<void> {
    // @ts-expect-error
    this._presenter?._doEnter();
  }

  public async onEnterEnded(): Promise<void> {
    // @ts-expect-error
    this._presenter?._didEnter();
  }

  public async onExitBegan(): Promise<void> {
    // @ts-expect-error
    this._presenter?._doExit();
  }

  public async onExitEnded(): Promise<void> {
    // @ts-expect-error
    this._presenter?._didExit();
  }

  public onHitOutside(): void {}

  // protected

  /** 视图结构 */
  protected _schema!: S;
  /** 视图呈现器 */
  protected _presenter!: GuiPresenter<this>;
  /** 入参 */
  protected _args?: any;

  /** 初始化 */
  protected _init(): void {
    this._presenter.init();
  }

  /** 预热 */
  protected _prepare(): void {}

  /** 反初始化 */
  protected _deinit(): void {
    this._presenter.deinit();
  }

  // private

  /** 视图结构 */
  declare private readonly __struct: GuiStructSchema;
}
