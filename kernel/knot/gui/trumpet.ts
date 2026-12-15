/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import { GuiLayerApsect } from './aspect';
import type { CargoGuiURI } from './gui.typings';
import { GuiLayer } from './gui.typings';
import type { GuiTrumpetApi, GuiTrumpetOptions } from './trumpet.typings';
import type { GuiViewApi } from './view.typings';

/** 全服通告层结点 */
export class GuiTrumpet extends GuiLayerApsect<GuiTrumpetOptions> implements GuiTrumpetApi {
  // public

  public override get trait(): string {
    return 'trumpet';
  }

  public override get layer(): GuiLayer {
    return GuiLayer.Trumpet;
  }

  public override async preOpen(_uri: CargoGuiURI): Promise<boolean> {
    return Promise.resolve(true);
  }

  public override async preClose(_view: GuiViewApi): Promise<boolean> {
    return Promise.resolve(true);
  }

  // protected

  // private
}
