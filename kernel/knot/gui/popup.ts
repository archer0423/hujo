/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import { tween, Vec3, Widget } from 'cc';

import { GuiLayerApsect } from './aspect';
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiPopupApi, GuiPopupOptions } from './popup.typings';
import type { GuiView } from './view';
import type { GuiViewApi } from './view.typings';

/** 非模态弹窗层结点 */
export class GuiPopup extends GuiLayerApsect<GuiPopupOptions> implements GuiPopupApi {
  // public

  public override get trait(): string {
    return 'popup';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Popup;
  }

  public onEnter(view: GuiView): Promise<void> {
    return new Promise<void>((resolve) => {
      const root = view.root;
      root.setScale(0.8, 0.8, 1);
      tween(root)
        .to(0.25, { scale: new Vec3(1.0, 1.0, 1) }, { easing: 'backOut' })
        .call(() => resolve())
        .start();
    });
  }

  public onExit(view: GuiView): Promise<void> {
    return new Promise<void>((resolve) => {
      const root = view.root;
      root.setScale(1.0, 1.0, 1);
      tween(root)
        .to(0.25, { scale: new Vec3(0.8, 0.8, 1) }, { easing: 'backIn' })
        .call(() => resolve())
        .start();
    });
  }

  public override async preOpen(uri: CargoGuiURI): Promise<boolean> {
    if (this.isOpen(uri)) {
      return Promise.resolve(false);
    }

    return Promise.resolve(true);
  }

  public override async preClose(_view: GuiViewApi): Promise<boolean> {
    return Promise.resolve(true);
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

  // private
}
