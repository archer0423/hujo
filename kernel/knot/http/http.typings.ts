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

/** 请求方法 */
export type HttpMethod = 'GET' | 'POST';

/**
 * 响应解析器
 * @param text 响应文本
 * @param headers 响应头
 * @returns 解析结果
 */
export type HttpParser<T = unknown> = (text: string, headers: Record<string, string>) => T;

/** 超时信息（逐次触发） */
export interface HttpTimeoutInfo {
  /** 完整地址 */
  url: string;
  /** 当前尝试序号 */
  attempt: number;
  /** 总尝试次数 */
  attempts: number;
}

/** 完成回调（获得响应，含非 2xx） */
export type HttpDoneCallback = (res: HttpResponse) => void;

/** 失败回调（网络错误、解析异常、超时重试耗尽、主动中断） */
export type HttpFailCallback = (err: Error) => void;

/** 超时回调 */
export type HttpTimeoutCallback = (info: HttpTimeoutInfo) => void;

/** 中断信息（abort/abortAll 触发） */
export interface HttpAbortInfo {
  /** 完整地址 */
  url: string;
  /** 被中断的尝试序号 */
  attempt: number;
  /** 总尝试次数 */
  attempts: number;
}

/** 中断回调（abort/abortAll 触发，与超时回调互斥） */
export type HttpAbortCallback = (info: HttpAbortInfo) => void;

/** 发起信息（请求真正发起时触发，重试不再触发） */
export interface HttpStartInfo {
  /** 请求方法 */
  method: HttpMethod;
  /** 完整地址 */
  url: string;
  /** 请求体文本 */
  body: string;
}

/** 发起回调（请求真正发起时触发，复用请求时仅发起方触发） */
export type HttpStartCallback = (info: HttpStartInfo) => void;

/** HTTP 结点配置 */
export interface HttpOptions extends KnotOptions {
  /** 服务器 IP（相对地址的拼接基准） */
  server?: string;
  /** 服务器端口（相对地址的拼接基准） */
  port?: number;
  /** 请求头 */
  headers?: Record<string, string>;
  /** 响应解析器 */
  parser?: HttpParser;
  /** 超时时间（毫秒） */
  timeout?: number;
  /** 超时重试次数 */
  retry?: number;
  /** 请求缓存（命中时先返回缓存内容，真实响应回来后更新缓存并再次返回） */
  cache?: boolean;
  /** 缓存上限（超出丢弃最旧条目，缺省 100） */
  cacheLimit?: number;
  /** 发起回调 */
  onStart?: HttpStartCallback;
  /** 完成回调 */
  onDone?: HttpDoneCallback;
  /** 失败回调 */
  onFail?: HttpFailCallback;
  /** 超时回调 */
  onTimeout?: HttpTimeoutCallback;
  /** 中断回调 */
  onAbort?: HttpAbortCallback;
}

/**
 * 单次请求覆盖项（未提供的字段回退结点配置）
 * @tip 并入已存在请求（复用）时，传输类选项 headers/parser/timeout/retry 不生效（以发起方为准）；仅回调与 cache 生效
 */
export interface HttpRequestOptions {
  /** 请求头（覆盖结点配置） */
  headers?: Record<string, string>;
  /** 响应解析器（覆盖结点配置） */
  parser?: HttpParser;
  /** 超时时间（毫秒，覆盖结点配置） */
  timeout?: number;
  /** 超时重试次数（覆盖结点配置） */
  retry?: number;
  /** 请求缓存（覆盖结点配置） */
  cache?: boolean;
  /** 发起回调（覆盖结点配置；复用请求时仅发起方的回调生效） */
  onStart?: HttpStartCallback;
  /** 完成回调（覆盖结点配置） */
  onDone?: HttpDoneCallback;
  /** 失败回调（覆盖结点配置） */
  onFail?: HttpFailCallback;
  /** 超时回调（覆盖结点配置；复用请求时仅发起方的回调生效） */
  onTimeout?: HttpTimeoutCallback;
  /** 中断回调（覆盖结点配置；复用请求时仅发起方的回调生效） */
  onAbort?: HttpAbortCallback;
}

/** 响应结果 */
export interface HttpResponse<T = unknown> {
  /** 请求是否成功（2xx） */
  ok: boolean;
  /** 状态码 */
  status: number;
  /** 响应头 */
  headers: Record<string, string>;
  /** 解析结果 */
  data: T;
  /** 原始文本 */
  text: string;
}

/** HTTP 结点接口 */
export interface HttpApi extends KnotApi<HttpOptions> {
  /**
   * GET 请求
   * @param url 地址（绝对地址直用，相对地址按 server/port 拼接）
   * @param options 单次覆盖项
   * @returns 响应结果
   */
  get<T = unknown>(url: string, options?: HttpRequestOptions): Promise<HttpResponse<T>>;
  /**
   * POST 请求
   * @param url 地址（绝对地址直用，相对地址按 server/port 拼接）
   * @param body 请求体文本
   * @param options 单次覆盖项
   * @returns 响应结果
   */
  post<T = unknown>(
    url: string,
    body?: string,
    options?: HttpRequestOptions
  ): Promise<HttpResponse<T>>;
  /**
   * 请求（复用入口：同 key 并发共享同一请求）
   * @param method 请求方法
   * @param url 地址（绝对地址直用，相对地址按 server/port 拼接）
   * @param body 请求体文本（仅 POST；GET 统一忽略）
   * @param options 单次覆盖项
   * @returns 响应结果
   */
  request<T = unknown>(
    method: HttpMethod,
    url: string,
    body?: string,
    options?: HttpRequestOptions
  ): Promise<HttpResponse<T>>;
  /**
   * 中断已发起的请求（复用请求时中断同一请求，调用方均收到 AbortError）
   * @param method 请求方法
   * @param url 地址（按结点配置解析为同一 key）
   * @param body 请求体文本（仅 POST）
   * @returns 是否存在被中断的进行中请求
   */
  abort(method: HttpMethod, url: string, body?: string): boolean;
  /** 中断全部进行中的请求 */
  abortAll(): void;
}
