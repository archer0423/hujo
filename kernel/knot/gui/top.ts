/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import type { EventTouch } from 'cc';
import { Node, Widget } from 'cc';

import { GuiLayerApsect } from './aspect';
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiTopApi, GuiTopOptions } from './top.typings';
import type { GuiViewApi } from './view.typings';

/** 视图顶层结点 */
export class GuiTop extends GuiLayerApsect<GuiTopOptions> implements GuiTopApi {
  // public

  public constructor() {
    super();

    this.__activeTouchId = null;
    this.__quickTouchInterval = 0;
    this.__lastTouchTime = 0;
    this.__activeTouchId = null;
    this.__quickTouchInterception = false;
  }

  private __quickTouchInterception: boolean;

  public get quickTouchInterception() {
    return this.__quickTouchInterception;
  }
  public set quickTouchInterception(v: boolean) {
    if (this.__quickTouchInterception !== v) {
      this.__quickTouchInterception = v;
      if (v) {
        this._root.on(Node.EventType.TOUCH_START, this.__onTouchCapture, this, true);
        this._root.on(Node.EventType.TOUCH_MOVE, this.__onTouchCapture, this, true);
        this._root.on(Node.EventType.TOUCH_CANCEL, this.__onTouchCapture, this, true);
        this._root.on(Node.EventType.TOUCH_END, this.__onTouchCapture, this, true);
      } else {
        this._root.off(Node.EventType.TOUCH_START, this.__onTouchCapture, this, true);
        this._root.off(Node.EventType.TOUCH_MOVE, this.__onTouchCapture, this, true);
        this._root.off(Node.EventType.TOUCH_CANCEL, this.__onTouchCapture, this, true);
        this._root.off(Node.EventType.TOUCH_END, this.__onTouchCapture, this, true);
      }
    }
  }

  public get quickTouchInterval(): number {
    return this.__quickTouchInterval;
  }
  public set quickTouchInterval(v: number) {
    this.__quickTouchInterval = Math.max(0, v);
  }

  public override get trait(): string {
    return 'top';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Top;
  }

  public override async preOpen(_uri: CargoGuiURI): Promise<boolean> {
    // Top 不允许添加任意视图
    return Promise.resolve(false);
  }

  public override async preClose(_view: GuiViewApi): Promise<boolean> {
    return Promise.resolve(true);
  }

  // protected

  protected override _attach(): Promise<boolean> {
    this.options.quickTouchInterval ??= 300;
    this.__quickTouchInterval = this.options.quickTouchInterval!;

    return super._attach();
  }

  protected override _onDidAttach(): void {
    const wid = this._root.addComponent(Widget);
    wid.target = this._root.parent;
    wid.left = wid.top = wid.right = wid.bottom = 0;
    wid.isAlignLeft = wid.isAlignTop = wid.isAlignBottom = wid.isAlignRight = true;
    wid.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
    wid.updateAlignment();

    super._onDidAttach();
  }

  protected override _onDidDetach(): void {
    this.__quickTouchInterception = false;

    super._onDidDetach();
  }

  // private

  /** 快速连接时间间隔 */
  private __quickTouchInterval: number;
  /** 当前激活的触摸点 */
  private __activeTouchId: number | null;
  /** 上次触摸时间 */
  private __lastTouchTime: number;

  /**
   * 触摸捕获
   * @param event 触摸事件
   * @returns
   */
  private __onTouchCapture(event: EventTouch) {
    if (!this.quickTouchInterception || this.__quickTouchInterval === 0) {
      event.preventSwallow = true;
      return;
    }

    const touchId = event.getID();

    if (event.type === Node.EventType.TOUCH_START) {
      const now = performance.now();
      // 1. 处于冷却期内，或当前已有正在按下的手指（顺带防多指同时乱点）
      if (this.__activeTouchId !== null || now - this.__lastTouchTime < this.__quickTouchInterval) {
        event.preventSwallow = false;
        event.propagationStopped = true;
        return;
      }

      // 2. 放行本次触摸，记录时间和触点 ID
      this.__lastTouchTime = now;
      this.__activeTouchId = touchId;
      event.preventSwallow = true;
      event.propagationStopped = false;
      return;
    }

    // 3. 对于 MOVE / END / CANCEL：只放行当前合法触点，其余一律拦截
    if (touchId !== this.__activeTouchId) {
      event.preventSwallow = false;
      event.propagationStopped = true;
      return;
    }

    // 4. 手指抬起或取消时，释放触点锁
    if (event.type === Node.EventType.TOUCH_END || event.type === Node.EventType.TOUCH_CANCEL) {
      this.__activeTouchId = null;
      event.preventSwallow = true;
      event.propagationStopped = false;
    }
  }
}
