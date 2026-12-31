/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { KnotApi, KnotOptions } from '../../core/knot';

/** 收到的原始数据 */
export type WsRaw = string | ArrayBuffer;

/**
 * 消息编码器
 * @param data 业务数据
 * @returns 待发送的原始数据
 */
export type WsEncoder = (data: unknown) => WsRaw;

/**
 * 消息解码器
 * @param data 原始数据
 * @returns 解码结果
 */
export type WsDecoder = (data: WsRaw) => unknown;

/** 打开信息 */
export interface WsOpenInfo {
  /** 完整地址 */
  url: string;
}

/** 打开回调（连接建立时触发） */
export type WsOpenCallback = (info: WsOpenInfo) => void;

/** 消息回调（参数为解析结果） */
export type WsMessageCallback = (data: unknown) => void;

/** 关闭信息 */
export interface WsCloseInfo {
  /** 完整地址 */
  url: string;
  /** 关闭码 */
  code: number;
  /** 关闭原因 */
  reason: string;
  /** 是否主动关闭（close/detach 触发） */
  manual: boolean;
}

/** 关闭回调（连接关闭时触发，主动关闭亦触发） */
export type WsCloseCallback = (info: WsCloseInfo) => void;

/** 错误回调 */
export type WsErrorCallback = (err: Error) => void;

/** 重连信息 */
export interface WsReconnectInfo {
  /** 完整地址 */
  url: string;
  /** 重连尝试序号（从 1 开始） */
  attempt: number;
  /** 距下次连接的延迟（毫秒） */
  delay: number;
}

/** 重连回调（调度重连时触发） */
export type WsReconnectCallback = (info: WsReconnectInfo) => void;

/** WebSocket 结点配置 */
export interface WsOptions extends KnotOptions {
  /** 服务器 IP */
  server?: string;
  /** 服务器端口（缺省 secure 时 443，否则 80） */
  port?: number;
  /** 是否使用 wss 协议 */
  secure?: boolean;
  /** 连接路径（缺省 '/'） */
  path?: string;
  /** 消息解码器 */
  decoder?: WsDecoder;
  /** 消息编码器（封包，缺省文本/二进制原样发送，其余 JSON 序列化） */
  encoder?: WsEncoder;
  /** 自动重连 */
  reconnect?: boolean;
  /** 重连基础间隔（毫秒，按尝试次数指数退避） */
  reconnectInterval?: number;
  /** 重连最大间隔（毫秒） */
  reconnectMaxInterval?: number;
  /** 最大重连次数（缺省不限制） */
  reconnectMax?: number;
  /** 心跳间隔（毫秒，<= 0 关闭心跳） */
  heartbeatInterval?: number;
  /** 心跳内容（文本或二进制，缺省 'ping'） */
  heartbeatPayload?: WsRaw;
  /** 心跳超时（毫秒，发出心跳后超过该时间未收到任何消息判定断线；<= 0 关闭检测） */
  heartbeatTimeout?: number;
  /** 打开回调 */
  onOpen?: WsOpenCallback;
  /** 消息回调 */
  onMessage?: WsMessageCallback;
  /** 关闭回调 */
  onClose?: WsCloseCallback;
  /** 错误回调 */
  onError?: WsErrorCallback;
  /** 重连回调 */
  onReconnect?: WsReconnectCallback;
}

/** WebSocket 结点接口 */
export interface WsApi extends KnotApi<WsOptions> {
  /** 是否已连接 */
  readonly connected: boolean;
  /** 完整连接地址 */
  readonly url: string;
  /** 主动连接（已连接或连接中时忽略；attach 不自动建连，由业务在鉴权等准备完成后调用） */
  connect(): void;
  /** 主动关闭（不触发自动重连） */
  close(): void;
  /**
   * 发送数据（经 encoder 封包）
   * @param data 业务数据
   * @returns 是否已发送（未连接或编码失败返回 false）
   */
  send(data: unknown): boolean;
}
