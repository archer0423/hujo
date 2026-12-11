import { Button, Constructor, Node } from 'cc';

import { ioc } from '../../core/ioc';
import { journal, JournalLogger } from '../../core/journal';
import {
  BuildSchema,
  Clicker,
  QuickBindClicker,
  QuickUnbindAllClickers,
  QuickUnbindClicker,
} from '../../skill/nood';
import { Gui } from './gui';
import { CargoGuiURI, GuiLayer, GuiSchema, GuiStructSchema } from './gui.typings';
import { GuiViewApi } from './view.typings';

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
    this.logger.debug(`${this.view.alias} -> ${code}`);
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
export abstract class GuiView<S extends GuiSchema = {}> implements GuiViewApi {
  // public
  declare public readonly uri: CargoGuiURI;
  declare public readonly root: Node;
  declare public readonly layer: GuiLayer;
  declare public readonly id: number;
  declare public readonly alias: string;

  public constructor(
    node: Node,
    struct: GuiStructSchema,
    presenter: Constructor<GuiPresenter<GuiView>>
  ) {
    this.root = node;
    this.__struct = struct;
    this._presenter = new presenter(this) as GuiPresenter<this>;
  }

  public get logger(): JournalLogger {
    return journal.acquire('gui');
  }

  public bindClicker(btn: Button | Node, code: string) {
    const presenter = this._presenter;
    QuickBindClicker(btn, {
      alias: code,
      clicker: (presenter as unknown as { _onClick: GuiPresenter<GuiView>['_onClick'] })._onClick,
      thisPtr: presenter,
      args: [code],
    });
  }

  public unbindClicker(btn: Button | Node, code?: string) {
    if (code) {
      QuickUnbindClicker(btn, code);
    } else {
      QuickUnbindAllClickers(btn);
    }
  }

  public bindClickerBatch(items: [Button | Node, string][]) {
    items.forEach((v) => this.bindClicker(...v));
  }

  public unbindClickerBatch(items: (Button | Node)[]) {
    items.forEach((v) => this.unbindClicker(v));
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
    // @ts-ignore
    this._presenter?._doEnter();
  }

  public async onEnterEnded(): Promise<void> {
    // @ts-ignore
    this._presenter?._didEnter();
  }

  public async onExitBegan(): Promise<void> {
    // @ts-ignore
    this._presenter?._doExit();
  }

  public async onExitEnded(): Promise<void> {
    // @ts-ignore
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
