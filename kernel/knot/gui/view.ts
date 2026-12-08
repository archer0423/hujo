import { Button, Component, Constructor, js, Node } from 'cc';

import { ioc } from '../../core/ioc';
import { journal, JournalLogger } from '../../core/journal';
import { QuickBindClicker, QuickUnbindAllClickers, QuickUnbindClicker } from '../../skill/nood';
import { Gui } from './gui';
import { CargoGuiURI, GuiLayer, GuiSchema, GuiStructSchema } from './gui.typings';
import { GuiViewApi } from './view.typings';

/** Presenter (MVP:P) */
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

  /** 视图准备就绪 */
  public prepare() {}

  /**
   * 按钮点击
   * @param code 代码
   */
  public onClick(code: string): void {
    this.logger.debug(`${this.view.alias} -> ${code}`);
  }

  /** 视图聚焦 */
  public focus() {}

  /** 视图失焦 */
  public blur() {}

  // protected
}

/**
 * View (MVP:V)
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
    presenter: Constructor<GuiPresenter<GuiView>>,
  ) {
    this.root = node;
    this.__struct = struct;
    this._presenter = new presenter(this) as GuiPresenter<this>;
  }

  public get logger(): JournalLogger {
    return journal.acquire('gui');
  }

  /**
   * 绑定按钮事件
   * @param btn 按钮
   * @param code 代码
   */
  public bindClicker(btn: Button | Node, code: string) {
    QuickBindClicker(btn, {
      alias: code,
      clicker: this._presenter.onClick,
      thisPtr: this._presenter,
      args: [code],
    });
  }

  /**
   * 解绑按钮事件
   * @param btn 按钮
   */
  public unbindClicker(btn: Button | Node, code?: string) {
    if (code) {
      QuickUnbindClicker(btn, code);
    } else {
      QuickUnbindAllClickers(btn);
    }
  }

  /**
   * 批量绑定按钮事件
   * @param items 按钮序列
   */
  public bindClickerBatch(items: [Button | Node, string][]) {
    items.forEach((v) => this.bindClicker(...v));
  }

  /**
   * 批量解绑按钮事件
   * @param items 按钮序列
   */
  public unbindClickerBatch(items: (Button | Node)[]) {
    items.forEach((v) => this.unbindClicker(v));
  }

  public build(): void {
    if (!this._schema) {
      this._schema = this.__buildStruct(this.__struct);
      this._init();
    }
  }

  public prepare(): void {
    this._presenter.prepare();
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

  protected _init(): void {
    this._presenter.init();
  }

  protected _deinit(): void {
    this._presenter.deinit();
  }

  public async onEnterBegan(): Promise<void> {}

  public async onEnterEnded(): Promise<void> {}

  public async onExitBegan(): Promise<void> {}

  public async onExitEnded(): Promise<void> {}

  public onHitOutside(): void {}

  // protected

  /** 视图结构 */
  protected _schema!: S;
  /** 视图呈现器 */
  protected _presenter!: GuiPresenter<this>;
  /** 入参 */
  protected _args?: any;

  // private

  /** 视图结构 */
  declare private readonly __struct: GuiStructSchema;

  /** 构建视图结构 */
  private __buildStruct(struct: GuiStructSchema): S {
    const schema: GuiSchema = {};
    for (const alias in struct) {
      const [path, ctor] = struct[alias];
      const name = js.getClassName(ctor);
      const node = path === '' || path === '.' ? this.root : this.root.getChildByPath(path);
      if (!node) {
        schema[alias] = undefined;
        this.logger.warn(`节点不存在 >>> ${alias} | ${this.uri}/${path}`);
        continue;
      }
      if (name === 'cc.Node') {
        schema[alias] = node!;
      } else {
        const comp = node.getComponent(ctor as Constructor<Component>);
        if (!comp) {
          schema[alias] = undefined;
          this.logger.warn(`组件不存在 >>> ${alias} | ${this.uri}/${path}@${name}`);
          continue;
        }
        schema[alias] = comp;
      }
    }
    return schema as S;
  }
}
