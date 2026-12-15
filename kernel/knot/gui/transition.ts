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
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiTransitionApi, GuiTransitionOptions } from './transition.typings';
import type { GuiViewApi } from './view.typings';

/** 场景过渡层结点 */
export class GuiTransition
  extends GuiLayerApsect<GuiTransitionOptions>
  implements GuiTransitionApi
{
  // public

  public override get trait(): string {
    return 'transition';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Transition;
  }

  public override async preOpen(uri: CargoGuiURI): Promise<boolean> {
    if (this.isOpen(uri)) {
      return Promise.resolve(false);
    }

    // 同时只能存在一个场景过渡视图
    await this.top?.close();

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
