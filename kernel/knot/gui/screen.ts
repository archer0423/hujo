/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import { tween, UIOpacity, Vec3, Widget } from 'cc';

import { AttachComp } from '../../skill/nood';
import { GuiLayerApsect } from './aspect';
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiScreenApi, GuiScreenOptions } from './screen.typings';
import type { GuiView } from './view';
import type { GuiViewApi } from './view.typings';

/** 全屏窗口层结点 */
export class GuiScreen extends GuiLayerApsect<GuiScreenOptions> implements GuiScreenApi {
  // public

  public override get trait(): string {
    return 'screen';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Screen;
  }

  public override async preOpen(uri: CargoGuiURI): Promise<boolean> {
    if (this.isOpen(uri)) {
      return Promise.resolve(false);
    }

    // 同时只能存在一个全屏窗口
    await this.top?.close();

    return Promise.resolve(true);
  }

  public override async preClose(_view: GuiViewApi): Promise<boolean> {
    return Promise.resolve(true);
  }

  public onEnter(view: GuiView): Promise<void> {
    return new Promise<void>((resolve) => {
      const root = view.root;
      const opa = AttachComp(root, UIOpacity);
      root.setScale(0.8, 0.8, 1);
      opa.opacity = 0;
      tween({})
        .parallel(
          tween(root).to(0.25, { scale: new Vec3(1.0, 1.0, 1) }, { easing: 'backOut' }),
          tween(opa).to(0.25, { opacity: 255 }, { easing: 'smooth' }),
        )
        .call(() => resolve())
        .start();
    });
  }

  public onExit(view: GuiView): Promise<void> {
    return new Promise<void>((resolve) => {
      const root = view.root;
      const opa = AttachComp(root, UIOpacity);
      root.setScale(1.0, 1.0, 1);
      opa.opacity = 255;
      tween({})
        .parallel(
          tween(root).to(0.25, { scale: new Vec3(0.8, 0.8, 1) }, { easing: 'backIn' }),
          tween(opa).to(0.25, { opacity: 0 }, { easing: 'smooth' }),
        )
        .call(() => resolve())
        .start();
    });
  }

  // protected

  protected override _onDidAttach(): void {
    const wid = this._root.addComponent(Widget);
    wid.target = this._root.parent;
    wid.left = wid.top = wid.right = wid.bottom = 0;
    wid.isAlignLeft = wid.isAlignTop = wid.isAlignBottom = wid.isAlignRight = true;
    wid.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
    wid.updateAlignment();
  }

  protected override async _onDidOpenBegan(_view: GuiViewApi): Promise<void> {
    await this.gui.closeLayer(GuiLayer.Dialog);
    await this.gui.closeLayer(GuiLayer.Popup);
  }

  // private
}
