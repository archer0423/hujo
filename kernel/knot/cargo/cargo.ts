/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { Node, Prefab, Sprite, SpriteAtlas } from 'cc';
import { Asset, assetManager, instantiate } from 'cc';

import type { KnotApi, KnotOptions } from '../../core/knot';
import { Knot } from '../../core/knot';
import { Now } from '../../skill/datetime';
import type { Dict } from '../../skill/dict';
import type { CargoGuiURI } from '../gui/gui.typings';
import type { CargoDigest, CargoDynamicURI, CargoRemoteURI, CargoURI } from './cargo.typings';
import type { CargoDynamicApi } from './dynamic.typings';
import type { CargoRegistryApi } from './registry.typings';
import type { CargoRemoteApi } from './remote.typings';
import { ParseCargoURI } from './util';

/** 资产管理配置 */
export interface CargoOptions extends KnotOptions {}

/** 资产管理接口 */
export interface CargoApi extends KnotApi<CargoOptions> {
  /** 是否存在资产 */
  has(uri: CargoURI): boolean;
  /** 查询资产 */
  get(uri: CargoURI): CargoDigest | undefined;
  /** 增设资产 */
  set(uri: CargoURI, asset: Asset): void;
  /** 移除资产 */
  delete(uri: string): void;
  /** 获取资源的资产标识 */
  getURI(asset: Asset): string | undefined;
  /** 已缓存的资产标识 */
  keys(): string[];
  /**
   * 设置图片
   * @param img 图片组件
   * @param frameName 精灵帧
   * @param atlasName 图集
   */
  setImage(img: Sprite, frameName: string, atlasName?: CargoURI): void;
  /**
   * 回收图片
   * @param img 图片组件
   */
  unsetImage(img: Sprite): void;
  /**
   * 给宿主分配资产 (增持引用)
   * @param uri 资产标识
   * @param host 宿主
   * @param key 持有资产的键
   */
  alloc<T extends Asset, H extends object, K extends keyof H>(
    uri: CargoURI,
    host: H,
    key: K,
  ): T | null;
  /** 给宿主分配资产 (增持引用)，动态键（任意字符串标签） */
  alloc<T extends Asset>(uri: CargoURI, host: object, key: string): T | null;
  /**
   * 从宿主回收资产 (减持引用)
   * @param host 宿主
   * @param key 持有资产的键
   */
  free<H extends object, K extends keyof H>(host: H, key: K): void;
  /** 从宿主回收资产 (减持引用)，动态键（任意字符串标签） */
  free(host: object, key: string): void;
  /** 实例化 */
  instantiate(uri: CargoGuiURI): Node | null;
  /** 反实例化 */
  deinstantiate(node: Node): void;
  /** 释放过时的资产 */
  releaseExpires(): void;
  /** 加载资产 */
  load(uri: CargoURI): Promise<boolean>;
  /**
   * 批量加载资产
   * @param items 入参资产
   * @param parallels 每批次并发数量
   * @param onprogress 进度更新回调
   */
  loadBatch(
    items: CargoURI[],
    parallels?: number,
    onprogress?: (curr: number, total: number) => void,
  ): Promise<void>;
  /**
   * 批量预热资产（写入引擎缓存，后续 load 秒取；仅动态资产）
   * @param items 入参资产
   */
  preloadBatch(items: CargoURI[]): Promise<void>;
  /** 中断资产加载 */
  abort(uri: CargoURI): void;
  /** 批量中断资产加载 */
  abortBatch(items: CargoURI[]): void;
  removeBundle(name: string): void;
}

/** 资产管理结点 */
export class Cargo extends Knot<CargoOptions> implements CargoApi {
  // public

  declare public readonly registry: CargoRegistryApi;
  declare public readonly remote: CargoRemoteApi;
  declare public readonly dynamic: CargoDynamicApi;

  public constructor() {
    super();

    this.__items = new Map();
    this.__lookup = new Map();
  }

  public get trait(): string {
    return 'cargo';
  }

  public override get deps() {
    return ['registry', 'dynamic', 'remote'];
  }

  public removeBundle(name: string): void {
    const bundle = assetManager.getBundle(name);
    if (bundle) {
      bundle.releaseAll();
      assetManager.removeBundle(bundle);
    }
  }

  public has(uri: CargoURI) {
    return this.__items.has(uri);
  }

  public get(uri: CargoURI) {
    return this.__items.get(uri);
  }

  public set(uri: CargoURI, asset: Asset): void {
    if (!this.registry.has(uri)) {
      this.logger.warn(`资产未注册 >>> ${uri}`);
      return;
    }

    if (asset?.isValid) {
      this.__items.set(uri, {
        asset,
        uri,
        recent: Now(),
        ref: 0,
        ttl: this.registry.get(uri)!.ttl!,
      });
      this.__lookup.set(asset, uri);
    } else {
      this.logger.warn(`无效的资产 >>> ${uri}`);
    }
  }

  public delete(uri: CargoURI): void {
    if (this.__items.has(uri)) {
      this.__lookup.delete(this.__items.get(uri)!.asset);
      this.__items.delete(uri);
      const [protocol] = ParseCargoURI(uri);
      if (protocol === 'remote') {
        this.remote.abort(uri as CargoRemoteURI);
      } else {
        this.dynamic.abort(uri as CargoDynamicURI);
      }
    }
  }

  public getURI(asset: Asset) {
    return this.__lookup.get(asset);
  }

  public keys() {
    return [...this.__items.keys()];
  }

  public setImage(img: Sprite, frameName: string, atlasName?: CargoURI) {
    if (atlasName) {
      if (this.has(atlasName)) {
        const atlas = this.get(atlasName) as CargoDigest;
        const frame = (atlas.asset as SpriteAtlas).getSpriteFrame(frameName);
        if (frame) {
          img.spriteFrame = frame;
          this.alloc(atlasName, img, 'spriteAtlas');
        }
      } else {
        this.load(atlasName).then((ok) => {
          if (!ok) {
            return;
          }
          this.setImage(img, frameName, atlasName);
        });
      }
    } else {
      const frameUri = frameName as CargoURI;
      if (this.has(frameUri)) {
        this.alloc(frameUri, img, 'spriteFrame');
      } else {
        this.load(frameUri).then((ok) => {
          if (!ok) {
            return;
          }
          this.setImage(img, frameName);
        });
      }
    }
  }

  public unsetImage(img: Sprite) {
    if (img.spriteAtlas?.isValid) {
      this.free(img, 'spriteAtlas');
    }
    this.free(img, 'spriteFrame');
    img.spriteFrame = null;
  }

  public alloc<T extends Asset, H extends object, K extends keyof H>(
    uri: CargoURI,
    host: H,
    key: K,
  ): T | null;
  public alloc<T extends Asset>(uri: CargoURI, host: object, key: string): T | null;
  public alloc<T extends Asset>(uri: CargoURI, host: object, key: string): T | null {
    if (this.has(uri)) {
      // 减持旧资产
      this.free(host, key);
      // 增持新资产
      const digest = this.get(uri)!;
      digest.ref++;
      digest.recent = Now();
      (host as Dict)[key] = digest.asset;
      return digest.asset as T;
    }
    return null;
  }

  public free<H extends object, K extends keyof H>(host: H, key: K): void;
  public free(host: object, key: string): void;
  public free(host: object, key: string): void {
    const asset = (host as Dict)[key] as Asset | undefined;
    if (asset && asset instanceof Asset && asset.isValid) {
      const uri = this.getURI(asset);
      if (uri) {
        // 减持引用
        const digest = this.get(uri as CargoURI)!;
        if (digest) {
          const next = digest.ref - 1;
          if (next >= 0) {
            digest.recent = Now();
            digest.ref = next;
          } else {
            this.logger.warn(`不合理的回收 >>> ${uri}`);
          }
        }
        (host as Dict)[key] = null!;
      }
    }
  }

  public instantiate(uri: CargoGuiURI): Node | null {
    if (this.has(uri)) {
      const node = instantiate(this.get(uri)!.asset as Prefab);
      this.alloc(uri, node, '#prefab');
      return node;
    }
    return null;
  }

  public deinstantiate(node: Node): void {
    this.free(node, '#prefab');
  }

  public async load(uri: CargoURI): Promise<boolean> {
    const [protocol] = ParseCargoURI(uri);
    if (protocol === 'remote') {
      await this.remote.load(uri as CargoRemoteURI);
    } else {
      await this.dynamic.load(uri);
    }
    return this.has(uri);
  }

  public async loadBatch(
    items: CargoURI[],
    parallels?: number,
    onprogress?: (curr: number, total: number) => void,
  ) {
    const total = items.length;
    let curr = 0;
    const workerCount = parallels && Number.isInteger(parallels) && parallels > 0 ? parallels : 1;
    const worker = async () => {
      while (curr < total) {
        const index = curr++;
        await this.load(items[index]);
        onprogress?.(index + 1, total);
      }
    };
    return Promise.all(Array.from({ length: workerCount }, worker)).then(() => undefined);
  }

  public async preloadBatch(items: CargoURI[]): Promise<void> {
    // 远程资产无 bundle.preload，仅预热动态资产
    const dynamicItems = items.filter((uri) => ParseCargoURI(uri)[0] !== 'remote');
    await this.dynamic.preloadBatch(dynamicItems as CargoDynamicURI[]);
  }

  public abort(uri: CargoURI): void {
    if (this.dynamic.has(uri as CargoDynamicURI)) {
      this.dynamic.abort(uri as CargoDynamicURI);
    }
    if (this.remote.has(uri as CargoRemoteURI)) {
      this.remote.abort(uri as CargoRemoteURI);
    }
  }

  public abortBatch(items: CargoURI[]): void {
    for (const item of items) {
      this.abort(item);
    }
  }

  public releaseExpires() {
    const now = Now();
    this.__items.forEach((_, uri) => {
      this.__releaseURI(uri, now);
    });
  }

  // protected

  protected _attach(): Promise<boolean> {
    return Promise.resolve(true);
  }

  protected _detach(): Promise<boolean> {
    for (const [uri] of this.__items) {
      this.delete(uri);
    }
    this.__items.clear();

    return Promise.resolve(true);
  }

  // private

  /** 资产概要容器 */
  private __items: Map<CargoURI, CargoDigest>;

  /** 资产与标识映射表 */
  private __lookup: WeakMap<Asset, string>;

  /** 释放资产 */
  private __releaseURI(uri: CargoURI, now?: number): boolean {
    if (this.__items.has(uri)) {
      now ??= Now();
      const digest = this.__items.get(uri)!;
      if (digest.ref === 0 && digest.ttl >= 0 && now - digest.recent >= digest.ttl) {
        this.delete(uri);
        assetManager.releaseAsset(digest.asset);
        this.logger.debug(`释放资产 >>> ${uri}`);
        return true;
      }
    }
    return false;
  }
}
