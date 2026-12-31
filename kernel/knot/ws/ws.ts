/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { Knot } from '../../core/knot';
import { RunSync } from '../../skill/might';
import type {
  WsApi,
  WsCloseInfo,
  WsOpenInfo,
  WsOptions,
  WsRaw,
  WsReconnectInfo
} from './ws.typings';

/** 默认重连基础间隔（毫秒） */
const DEFAULT_RECONNECT_INTERVAL = 3000;

/** 默认重连最大间隔（毫秒） */
const DEFAULT_RECONNECT_MAX_INTERVAL = 30_000;

/** 默认心跳内容 */
const DEFAULT_HEARTBEAT_PAYLOAD = 'ping';

/** WebSocket readyState：连接中 */
const READY_CONNECTING = 0;

/** WebSocket readyState：已连接 */
const READY_OPEN = 1;

/** WebSocket readyState：已关闭 */
const READY_CLOSED = 3;

/**
 * WebSocket 结点
 */
export class Ws extends Knot<WsOptions> implements WsApi {
  // public

  public constructor() {
    super();

    this.__socket = undefined;
    this.__attempt = 0;
    this.__manual = false;
    this.__reconnectTimer = undefined;
    this.__heartbeatTimer = undefined;
    this.__heartbeatTimeoutTimer = undefined;
  }

  public get trait(): string {
    return 'ws';
  }

  public get connected(): boolean {
    return this.__socket?.readyState === READY_OPEN;
  }

  /** 完整连接地址 */
  public get url(): string {
    const protocol = this.options.secure === true ? 'wss' : 'ws';
    const server = this.options.server ?? '127.0.0.1';
    const port = this.options.port ?? (this.options.secure === true ? 443 : 80);
    const raw = this.options.path ?? '/';
    const path = raw.startsWith('/') ? raw : `/${raw}`;
    return `${protocol}://${server}:${port}${path}`;
  }

  public connect(): void {
    const socket = this.__socket;
    if (socket !== undefined) {
      // 连接中或已连接：忽略
      if (socket.readyState === READY_CONNECTING || socket.readyState === READY_OPEN) {
        return;
      }

      // 正在关闭/已关闭的旧连接：丢弃引用（其 onclose 被守卫忽略）
      this.__socket = undefined;
    }

    // 清理旧连接的挂起定时器（重连与心跳超时）
    this.__clearTimers();
    this.__attempt = 0;
    this.__manual = false;
    this.__open();
  }

  public close(): void {
    this.__manual = true;
    this.__clearTimers();
    const socket = this.__socket;
    if (socket === undefined) {
      return;
    }

    // 已关闭的 socket 不再触发 onclose，直接清理
    if (socket.readyState === READY_CLOSED) {
      this.__socket = undefined;
      return;
    }

    socket.close();
  }

  public send(data: unknown): boolean {
    if (this.__socket?.readyState !== READY_OPEN) {
      return false;
    }

    const encoder = this.options.encoder ?? this.__encode;
    const [raw, encodeErr] = RunSync(encoder, undefined, data);
    if (encodeErr !== undefined || raw === undefined) {
      this.logger.error('消息编码失败', encodeErr);
      return false;
    }

    return this.__rawSend(raw);
  }

  // protected

  protected async _attach(): Promise<boolean> {
    // 建连时机交给业务（如先完成 http 鉴权再调用 connect）
    return Promise.resolve(true);
  }

  protected async _detach(): Promise<boolean> {
    this.close();
    this.__attempt = 0;
    return Promise.resolve(true);
  }

  // private

  /** 当前连接 */
  private __socket: WebSocket | undefined;

  /** 当前重连尝试序号（0 表示首次连接，成功后重置） */
  private __attempt: number;

  /** 是否主动关闭（不触发自动重连） */
  private __manual: boolean;

  /** 重连定时器 */
  private __reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  /** 心跳定时器 */
  private __heartbeatTimer: ReturnType<typeof setInterval> | undefined;

  /** 心跳超时定时器 */
  private __heartbeatTimeoutTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * 建立连接
   * @tip 连接创建失败（环境不支持、地址非法）时按重连配置调度重试
   */
  private __open(): void {
    const url = this.url;
    const safeUrl = this.__safeUrl;
    const [socket, err] = RunSync(() => new WebSocket(url));
    if (err !== undefined || socket === undefined) {
      this.__socket = undefined;
      this.logger.error(`创建连接失败：${safeUrl}`, err);
      this.__emitError(err ?? new Error(`WebSocket 创建失败：${safeUrl}`));
      this.__scheduleReconnect();
      return;
    }

    // 二进制消息统一为 ArrayBuffer，避免浏览器默认的 Blob 无法解析
    socket.binaryType = 'arraybuffer';
    this.__socket = socket;

    socket.onopen = () => {
      if (this.__socket !== socket) {
        return;
      }

      this.__attempt = 0;
      this.__startHeartbeat();
      const info: WsOpenInfo = { url };
      const onOpen = this.options.onOpen;
      if (onOpen !== undefined) {
        this.__invoke(onOpen, info, 'onOpen');
      }
    };

    socket.onmessage = (ev: MessageEvent) => {
      if (this.__socket !== socket) {
        return;
      }

      // 收到任何消息都视为连接存活，重置心跳超时
      this.__clearHeartbeatTimeout();
      const decoder = this.options.decoder ?? this.__decode;
      const [data, decodeErr] = RunSync(decoder, undefined, ev.data as WsRaw);
      if (decodeErr !== undefined) {
        this.logger.error('消息解码失败', decodeErr);
        return;
      }

      const onMessage = this.options.onMessage;
      if (onMessage !== undefined) {
        this.__invoke(onMessage, data, 'onMessage');
      }
    };

    socket.onerror = () => {
      if (this.__socket !== socket) {
        return;
      }

      this.__emitError(new Error(`WebSocket 连接错误：${safeUrl}`));
      // 部分小游戏运行时错误后不触发 onclose，主动关闭以进入重连流程
      if (socket.readyState !== READY_CLOSED) {
        const [, closeErr] = RunSync(socket.close, socket);
        if (closeErr !== undefined) {
          this.logger.warn('错误后关闭连接失败', closeErr);
        }
      }
    };

    socket.onclose = (ev: CloseEvent) => {
      if (this.__socket !== socket) {
        return;
      }

      this.__socket = undefined;
      this.__clearHeartbeat();
      const info: WsCloseInfo = {
        url,
        code: ev?.code ?? 0,
        reason: ev?.reason ?? '',
        manual: this.__manual
      };
      const onClose = this.options.onClose;
      if (onClose !== undefined) {
        this.__invoke(onClose, info, 'onClose');
      }

      if (this.__manual || this.__socket !== undefined) {
        return;
      }

      this.__scheduleReconnect();
    };
  }

  /**
   * 调度自动重连（指数退避）
   */
  private __scheduleReconnect(): void {
    if (this.options.reconnect !== true) {
      return;
    }

    const max = this.options.reconnectMax ?? Infinity;
    if (this.__attempt >= max) {
      this.logger.warn(`重连次数已达上限：${max}`);
      return;
    }

    this.__attempt++;
    const base = this.options.reconnectInterval ?? DEFAULT_RECONNECT_INTERVAL;
    const cap = this.options.reconnectMaxInterval ?? DEFAULT_RECONNECT_MAX_INTERVAL;
    const delay = Math.min(base * 2 ** (this.__attempt - 1), cap);

    // 先设置定时器再回调：回调内 close()/connect() 能取消本次重连
    this.__reconnectTimer = setTimeout(() => {
      this.__reconnectTimer = undefined;
      if (this.__manual || this.__socket !== undefined) {
        return;
      }

      this.__open();
    }, delay);

    const info: WsReconnectInfo = { url: this.url, attempt: this.__attempt, delay };
    const onReconnect = this.options.onReconnect;
    if (onReconnect !== undefined) {
      this.__invoke(onReconnect, info, 'onReconnect');
    }
  }

  /**
   * 启动心跳（仅打开后调用）
   */
  private __startHeartbeat(): void {
    this.__clearHeartbeat();
    const interval = this.options.heartbeatInterval ?? 0;
    if (interval <= 0) {
      return;
    }

    this.__heartbeatTimer = setInterval(() => {
      this.__sendHeartbeat();
    }, interval);
  }

  /**
   * 发送心跳并启动超时检测
   */
  private __sendHeartbeat(): void {
    const payload = this.options.heartbeatPayload ?? DEFAULT_HEARTBEAT_PAYLOAD;
    // 心跳内容属于协议层数据，绕过 encoder 原样发送
    if (!this.__rawSend(payload)) {
      return;
    }

    const timeout = this.options.heartbeatTimeout ?? 0;
    // 已有等待中的超时检测说明上次心跳后未收到任何消息，不重设（否则永远等不到超时）
    if (timeout <= 0 || this.__heartbeatTimeoutTimer !== undefined) {
      return;
    }

    this.__heartbeatTimeoutTimer = setTimeout(() => {
      this.__heartbeatTimeoutTimer = undefined;
      const socket = this.__socket;
      if (socket === undefined) {
        return;
      }

      this.logger.warn('心跳超时，断开并重连');
      this.__clearHeartbeat();
      // 非主动关闭：走 onclose 的自动重连
      socket.close();
    }, timeout);
  }

  /**
   * 原始发送（已通过 encoder 或协议层数据）
   * @param data 原始数据
   * @returns 是否已发送
   */
  private __rawSend(data: WsRaw): boolean {
    const socket = this.__socket;
    if (socket?.readyState !== READY_OPEN) {
      return false;
    }

    const [, err] = RunSync(socket.send, socket, data);
    if (err !== undefined) {
      this.logger.error('发送失败', err);
      return false;
    }

    return true;
  }

  /** 脱敏后的地址（去掉查询串与锚点，避免 token 进入日志） */
  private get __safeUrl(): string {
    return this.url.split(/[?#]/)[0];
  }

  /**
   * 默认解码器：文本尝试 JSON 解析，失败返回原文；二进制原样返回
   * @param data 原始数据
   * @returns 解码结果
   */
  private __decode = (data: WsRaw): unknown => {
    if (typeof data !== 'string') {
      return data;
    }

    try {
      return JSON.parse(data);
    } catch {
      return data;
    }
  };

  /**
   * 默认编码器：文本/二进制原样发送，其余 JSON 序列化
   * @param data 业务数据
   * @returns 原始数据
   */
  private __encode = (data: unknown): WsRaw => {
    if (typeof data === 'string' || data instanceof ArrayBuffer) {
      return data;
    }

    const text = JSON.stringify(data);
    if (text === undefined) {
      throw new Error('无法编码的数据');
    }

    return text;
  };

  /**
   * 停止心跳
   */
  private __clearHeartbeat(): void {
    if (this.__heartbeatTimer !== undefined) {
      clearInterval(this.__heartbeatTimer);
      this.__heartbeatTimer = undefined;
    }

    this.__clearHeartbeatTimeout();
  }

  /**
   * 停止心跳超时检测
   */
  private __clearHeartbeatTimeout(): void {
    if (this.__heartbeatTimeoutTimer !== undefined) {
      clearTimeout(this.__heartbeatTimeoutTimer);
      this.__heartbeatTimeoutTimer = undefined;
    }
  }

  /**
   * 清理全部定时器（重连与心跳）
   */
  private __clearTimers(): void {
    if (this.__reconnectTimer !== undefined) {
      clearTimeout(this.__reconnectTimer);
      this.__reconnectTimer = undefined;
    }

    this.__clearHeartbeat();
  }

  /**
   * 触发错误回调
   * @param err 错误
   */
  private __emitError(err: Error): void {
    const onError = this.options.onError;
    if (onError !== undefined) {
      this.__invoke(onError, err, 'onError');
    }
  }

  /**
   * 隔离执行回调（回调自身异常不得影响连接主流程）
   * @param fn 回调
   * @param arg 回调参数
   * @param name 回调名
   */
  private __invoke<A>(fn: (arg: A) => void, arg: A, name: string): void {
    const [, err] = RunSync(fn, undefined, arg);
    if (err !== undefined) {
      this.logger.error(`回调 ${name} 执行失败`, err);
    }
  }
}
