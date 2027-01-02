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
  HttpAbortCallback,
  HttpApi,
  HttpMethod,
  HttpOptions,
  HttpParser,
  HttpRequestOptions,
  HttpResponse,
  HttpStartInfo,
  HttpTimeoutInfo
} from './http.typings';

/** 默认超时时间（毫秒） */
const DEFAULT_TIMEOUT = 8000;

/** 缓存上限（超出丢弃最旧条目） */
const CACHE_LIMIT = 100;

/** 绝对地址前缀 */
const ABSOLUTE = /^https?:\/\//i;

/**
 * HTTP 结点
 */
export class Http extends Knot<HttpOptions> implements HttpApi {
  // public

  public constructor() {
    super();

    this.__inflight = new Map();
    this.__cache = new Map();
  }

  // private

  /** 进行中的请求（请求复用与中断） */
  private __inflight: Map<
    string,
    { promise: Promise<HttpResponse<unknown>> | undefined; cacheWanted: boolean; cancel(): void }
  >;

  /** 已完成的响应缓存（请求缓存） */
  private __cache: Map<string, HttpResponse>;

  public get trait(): string {
    return 'http';
  }

  /** 服务器 IP（相对地址的拼接基准） */
  public get server(): string {
    return this.options.server ?? '127.0.0.1';
  }

  /** 服务器端口（相对地址的拼接基准） */
  public get port(): number {
    return this.options.port ?? 80;
  }

  public async get<T = unknown>(
    url: string,
    options?: HttpRequestOptions
  ): Promise<HttpResponse<T>> {
    return this.request<T>('GET', url, undefined, options);
  }

  public async post<T = unknown>(
    url: string,
    body?: string,
    options?: HttpRequestOptions
  ): Promise<HttpResponse<T>> {
    return this.request<T>('POST', url, body, options);
  }

  public async request<T = unknown>(
    method: HttpMethod,
    url: string,
    body?: string,
    options?: HttpRequestOptions
  ): Promise<HttpResponse<T>> {
    // GET 无请求体：XHR 规范虽忽略，但小游戏适配层行为不一，统一丢弃
    if (method === 'GET') {
      body = undefined;
    }

    const full = this.__resolve(url);
    const key = `${method} ${full} ${body ?? ''}`;

    // 缓存命中：先返回缓存内容，真实响应回来后再更新并再次返回
    const cached = this.__hit(key, options);
    if (cached !== undefined) {
      this.__done(cached, options);
    }

    // 请求复用：同 key 并发共享同一请求，避免重复发起
    const inflight = this.__inflight.get(key);
    if (inflight?.promise) {
      // 复用方要求缓存时并入发起方的写入意图
      if (this.__cacheOn(options)) {
        inflight.cacheWanted = true;
      }
      this.__notify(inflight.promise as Promise<HttpResponse<T>>, options);
      return inflight.promise as Promise<HttpResponse<T>>;
    }

    const ctl = { aborted: false, xhr: undefined as XMLHttpRequest | undefined };
    const cacheWanted = this.__cacheOn(options);
    const item = {
      promise: undefined as Promise<HttpResponse<unknown>> | undefined,
      cacheWanted,
      cancel: () => {
        ctl.aborted = true;
        ctl.xhr?.abort();
      }
    };
    this.__inflight.set(key, item);
    item.promise = this.__send<T>(method, full, body, options, ctl).finally(() => {
      this.__inflight.delete(key);
    });
    item.promise.then(
      (res) => {
        this.__store(key, res, item.cacheWanted);
      },
      () => undefined
    );
    // onStart：仅发起方触发（请求真正发起时，重试不再触发）；置于 promise 注册后，避免回调内同步重入同 key 导致去重失效
    const onStart = options?.onStart ?? this.options.onStart;
    if (onStart !== undefined) {
      this.__invoke(
        onStart,
        { method, url: full, body: body ?? '' } satisfies HttpStartInfo,
        'onStart'
      );
    }
    this.__notify(item.promise as Promise<HttpResponse<T>>, options);
    return item.promise as Promise<HttpResponse<T>>;
  }

  public abort(method: HttpMethod, url: string, body?: string): boolean {
    // 与 request 的键规则一致：GET 无请求体
    if (method === 'GET') {
      body = undefined;
    }

    const key = `${method} ${this.__resolve(url)} ${body ?? ''}`;
    const item = this.__inflight.get(key);
    if (item === undefined) {
      return false;
    }

    item.cancel();
    return true;
  }

  public abortAll(): void {
    this.__inflight.forEach((item) => {
      item.cancel();
    });
  }

  // protected

  protected async _attach(): Promise<boolean> {
    return Promise.resolve(true);
  }

  protected async _detach(): Promise<boolean> {
    this.abortAll();
    this.__inflight.clear();
    this.__cache.clear();
    return Promise.resolve(true);
  }

  // private

  /**
   * 发起请求（仅超时重试，其余错误直接上抛）
   * @tip 超时错误名为 TimeoutError；主动中断名为 AbortError（不重试）
   * @param method 请求方法
   * @param full 完整地址
   * @param body 请求体文本
   * @param options 单次覆盖项
   * @param ctl 中断控制器（abort/abortAll 写入，重试间隙亦检查）
   * @returns 响应结果
   */
  private async __send<T>(
    method: HttpMethod,
    full: string,
    body: string | undefined,
    options: HttpRequestOptions | undefined,
    ctl: { aborted: boolean; xhr: XMLHttpRequest | undefined }
  ) {
    const rawTimeout = options?.timeout ?? this.options.timeout ?? DEFAULT_TIMEOUT;
    // 边界收口：非法值（<=0/NaN）回退缺省，避免立即超时空转
    const timeout = rawTimeout > 0 && Number.isFinite(rawTimeout) ? rawTimeout : DEFAULT_TIMEOUT;
    const retry = options?.retry ?? this.options.retry ?? 0;
    const parser = options?.parser ?? this.options.parser;
    const onTimeout = options?.onTimeout ?? this.options.onTimeout;
    const onAbort = options?.onAbort ?? this.options.onAbort;
    const headers: Record<string, string> = { ...this.options.headers, ...options?.headers };
    // 边界收口：非法 retry（负数/NaN）回退单次尝试，避免循环不执行而抛出 undefined
    const attempts = retry > 0 ? Math.floor(retry) + 1 : 1;

    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      // 重试间隙收到中断指令，不再发起下一次尝试
      if (ctl.aborted) {
        this.__invokeAbort(onAbort, full, attempt, attempts);
        throw this.__err('AbortError', `请求已中断 >>> ${full}`);
      }
      try {
        return await this.__once<T>(
          method,
          full,
          body,
          headers,
          timeout,
          parser,
          ctl,
          onAbort,
          attempt,
          attempts
        );
      } catch (err) {
        // 仅超时触发重试，其余错误（含主动中断）按原样上抛
        if (!(err instanceof Error && err.name === 'TimeoutError')) {
          throw err;
        }
        lastError = err;
        this.logger.warn(`请求超时 >>> ${full}（第 ${attempt}/${attempts} 次）`);
        if (onTimeout !== undefined) {
          this.__invoke(
            onTimeout,
            { url: full, attempt, attempts } satisfies HttpTimeoutInfo,
            'onTimeout'
          );
        }
      }
    }

    throw lastError;
  }

  /**
   * 单次请求（超时由定时器驱动 xhr.abort 中断；XHR 无 AbortController 依赖，小游戏环境由引擎适配层提供）
   * @param method 请求方法
   * @param full 完整地址
   * @param body 请求体文本
   * @param headers 请求头
   * @param timeout 超时时间（毫秒）
   * @param parser 响应解析器（缺省按 JSON 优先解析）
   * @param ctl 中断控制器
   * @param onAbort 中断回调
   * @param attempt 当前尝试序号
   * @param attempts 总尝试次数
   * @returns 响应结果
   */
  private __once<T>(
    method: HttpMethod,
    full: string,
    body: string | undefined,
    headers: Record<string, string>,
    timeout: number,
    parser: HttpParser<unknown> | undefined,
    ctl: { aborted: boolean; xhr: XMLHttpRequest | undefined },
    onAbort: HttpAbortCallback | undefined,
    attempt: number,
    attempts: number
  ): Promise<HttpResponse<T>> {
    return new Promise<HttpResponse<T>>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      ctl.xhr = xhr;
      xhr.open(method, full);
      Object.entries(headers).forEach(([name, value]) => {
        xhr.setRequestHeader(name, value);
      });

      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        xhr.abort();
      }, timeout);

      xhr.onload = () => {
        clearTimeout(timer);
        const text = xhr.responseText ?? '';
        const respHeaders = this.__headerMap(xhr.getAllResponseHeaders());
        try {
          const data = (parser ? parser(text, respHeaders) : this.__defaultParser(text)) as T;
          resolve({
            ok: xhr.status >= 200 && xhr.status < 300,
            status: xhr.status,
            headers: respHeaders,
            data,
            text
          });
        } catch (err) {
          // 解析异常按请求失败处理，不写缓存、不重试
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };
      xhr.ontimeout = () => {
        // 未使用 xhr.timeout，超时统一走 abort 分支，此回调仅防止原生实现自行触发时双重报错
        clearTimeout(timer);
        if (!timedOut) {
          reject(this.__err('TimeoutError', `请求超时 >>> ${full}`));
        }
      };
      xhr.onerror = () => {
        clearTimeout(timer);
        reject(new Error(`请求失败 >>> ${full}（${xhr.status}）`));
      };
      xhr.onabort = () => {
        clearTimeout(timer);
        if (timedOut) {
          // 命名与重试判定契约一致：仅 TimeoutError 触发重试
          reject(this.__err('TimeoutError', `请求超时 >>> ${full}`));
          return;
        }
        // 非超时即主动中断（abort/abortAll），不重试
        this.__invokeAbort(onAbort, full, attempt, attempts);
        reject(this.__err('AbortError', `请求已中断 >>> ${full}`));
      };

      xhr.send(body);
    });
  }

  /**
   * 拼接完整地址（绝对地址直用，相对地址按 server/port 拼接）
   * @param url 地址
   * @returns 完整地址
   */
  private __resolve(url: string) {
    if (ABSOLUTE.test(url)) {
      return url;
    }

    const path = url.startsWith('/') ? url : `/${url}`;
    return `http://${this.server}:${this.port}${path}`;
  }

  /**
   * 提取响应头（getAllResponseHeaders 文本解析）
   * @param raw 原始响应头文本
   * @returns 响应头映射
   */
  private __headerMap(raw: string): Record<string, string> {
    const headers: Record<string, string> = {};
    raw.split(/\r?\n/).forEach((line) => {
      const i = line.indexOf(':');
      if (i > 0) {
        headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
    });
    return headers;
  }

  /**
   * 构造带 name 的错误（超时/中断契约区分）
   * @param name 错误名
   * @param message 错误信息
   * @returns 错误
   */
  private __err(name: string, message: string) {
    const err = new Error(message);
    err.name = name;
    return err;
  }

  /**
   * 触发中断回调（回调自身异常不影响请求主流程）
   * @param onAbort 中断回调
   * @param full 完整地址
   * @param attempt 当前尝试序号
   * @param attempts 总尝试次数
   */
  private __invokeAbort(
    onAbort: HttpAbortCallback | undefined,
    full: string,
    attempt: number,
    attempts: number
  ) {
    if (onAbort === undefined) {
      return;
    }

    this.__invoke(onAbort, { url: full, attempt, attempts }, 'onAbort');
  }

  /**
   * 查询缓存（cache 开启且命中）
   * @param key 请求键
   * @param options 单次覆盖项
   * @returns 缓存响应（未命中返回 undefined）
   */
  private __hit(key: string, options?: HttpRequestOptions) {
    if (!this.__cacheOn(options)) {
      return undefined;
    }

    return this.__cache.get(key);
  }

  /**
   * 写入缓存（2xx 成功时写入；超出上限丢弃最旧条目）
   * @param key 请求键
   * @param res 响应结果
   * @param cacheWanted 是否应写入缓存（发起方或任一复用方要求）
   */
  private __store(key: string, res: HttpResponse<unknown>, cacheWanted: boolean) {
    if (!cacheWanted || !res.ok) {
      return;
    }

    this.__cache.set(key, res);
    const limit = this.options.cacheLimit;
    const max = typeof limit === 'number' && Number.isFinite(limit) ? limit : CACHE_LIMIT;
    if (this.__cache.size > max) {
      // Map 迭代序即插入序，首个键即最旧条目；cacheLimit <= 0 会使缓存立即失效，等效关闭
      const oldest = this.__cache.keys().next().value;
      this.__cache.delete(oldest!);
    }
  }

  /**
   * 缓存开关（请求级覆盖结点级）
   * @param options 单次覆盖项
   * @returns 是否开启缓存
   */
  private __cacheOn(options?: HttpRequestOptions) {
    return (options?.cache ?? this.options.cache) === true;
  }

  /**
   * 缺省解析器：优先 JSON，失败回退原始文本
   * @param text 响应文本
   * @returns 解析结果
   */
  private __defaultParser(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /**
   * 触发完成回调（缓存命中时同步先行触发；请求完成时经 __notify 触发）
   * @param res 响应结果
   * @param options 单次覆盖项
   */
  private __done(res: HttpResponse<unknown>, options?: HttpRequestOptions) {
    const done = options?.onDone ?? this.options.onDone;
    if (done !== undefined) {
      this.__invoke(done, res, 'onDone');
    }
  }

  /**
   * 挂载完成/失败回调（复用请求时各调用方独立触发；Promise 结果不受影响）
   * @param promise 请求 Promise
   * @param options 单次覆盖项
   */
  private __notify<T>(promise: Promise<HttpResponse<T>>, options?: HttpRequestOptions) {
    const done = options?.onDone ?? this.options.onDone;
    const fail = options?.onFail ?? this.options.onFail;
    if (done === undefined && fail === undefined) {
      return;
    }

    promise.then(
      (res) => {
        this.__done(res, options);
      },
      (err) => {
        if (fail !== undefined) {
          this.__invoke(fail, err as Error, 'onFail');
        }
      }
    );
  }

  /**
   * 隔离执行回调（回调自身异常不得影响请求主流程）
   * @param fn 回调
   * @param arg 回调参数
   * @param name 回调名
   */
  private __invoke<A>(fn: (arg: A) => void, arg: A, name: string) {
    const [, err] = RunSync(fn, undefined, arg);
    if (err !== undefined) {
      this.logger.error(`回调 ${name} 执行失败`);
    }
  }
}
