/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Widget } from 'cc';

import { GuiLayerApsect } from './aspect';
import type { GuiDialogApi, GuiDialogOptions } from './dialog.typings';
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiViewApi } from './view.typings';

/** 普通模态弹窗层结点 */
export class GuiDialog extends GuiLayerApsect<GuiDialogOptions> implements GuiDialogApi {
  // public

  public override get trait(): string {
    return 'dialog';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Dialog;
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
