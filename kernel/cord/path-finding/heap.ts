/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/**
 * 索引小顶堆
 *
 * 按 (f, h) 排序, f 相同优先 h 小; 支持 decrease-key
 */
export class PFHeap {
  // public

  public constructor(private readonly __pos: Int32Array) {}

  /** 堆大小 */
  public get size(): number {
    return this.__keys.length;
  }

  /** 堆顶 f 值 */
  public topF(): number {
    return this.__fs.length ? this.__fs[0] : Infinity;
  }

  /** 入堆或 decrease-key */
  public push(k: number, f: number, h: number, inHeap: boolean): void {
    if (inHeap) {
      const i = this.__pos[k];
      this.__fs[i] = f;
      this.__hs[i] = h;
      this.__siftUp(i);
      return;
    }
    const i = this.__keys.length;
    this.__keys.push(k);
    this.__fs.push(f);
    this.__hs.push(h);
    this.__siftUp(i);
  }

  /** 弹出堆顶 */
  public pop(): number {
    const keys = this.__keys;
    const fs = this.__fs;
    const hs = this.__hs;
    const pos = this.__pos;
    const top = keys[0];
    const last = keys.length - 1;
    keys[0] = keys[last];
    fs[0] = fs[last];
    hs[0] = hs[last];
    keys.pop();
    fs.pop();
    hs.pop();
    pos[top] = -1;
    const n = keys.length;
    if (n > 0) {
      const k = keys[0];
      const f = fs[0];
      const h = hs[0];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = l;
        if (r < n) {
          const lf = fs[l];
          const rf = fs[r];
          if (rf < lf || (rf === lf && hs[r] < hs[l])) s = r;
        }
        if (s >= n) break;
        const sf = fs[s];
        if (f < sf || (f === sf && h <= hs[s])) break;
        keys[i] = keys[s];
        fs[i] = sf;
        hs[i] = hs[s];
        pos[keys[i]] = i;
        i = s;
      }
      keys[i] = k;
      fs[i] = f;
      hs[i] = h;
      pos[k] = i;
    }
    return top;
  }

  // private

  /** 堆中的格子索引 */
  private __keys: number[] = [];
  /** 堆中的 f 值 */
  private __fs: number[] = [];
  /** 堆中的 h 值 */
  private __hs: number[] = [];

  /** 上浮 */
  private __siftUp(i: number): void {
    const keys = this.__keys;
    const fs = this.__fs;
    const hs = this.__hs;
    const pos = this.__pos;
    const k = keys[i];
    const f = fs[i];
    const h = hs[i];
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fs[p] < f || (fs[p] === f && hs[p] <= h)) break;
      keys[i] = keys[p];
      fs[i] = fs[p];
      hs[i] = hs[p];
      pos[keys[i]] = i;
      i = p;
    }
    keys[i] = k;
    fs[i] = f;
    hs[i] = h;
    pos[k] = i;
  }
}
