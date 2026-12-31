/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/** Protobuf wire 类型 */
export const WIRE_VARINT = 0;
export const WIRE_64 = 1;
export const WIRE_LEN = 2;
export const WIRE_32 = 5;

export const BI_0 = BigInt(0);
export const BI_1 = BigInt(1);
const BI_7 = BigInt(7);
const BI_8 = BigInt(8);
export const BI_63 = BigInt(63);
const BI_7F = BigInt(0x7f);
const BI_FF = BigInt(0xff);

/** Protobuf 写入器 */
export class PbWriter {
  // public
  public byte(value: number): void {
    this.ensure(1);
    this.buf[this.pos++] = value & 0xff;
  }

  public varint32(value: number): void {
    let v = value >>> 0;
    while (v > 0x7f) {
      this.byte((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    this.byte(v);
  }

  public varint64(value: bigint): void {
    let v = BigInt.asUintN(64, value);
    while (v > BI_7F) {
      this.byte(Number(v & BI_7F) | 0x80);
      v >>= BI_7;
    }
    this.byte(Number(v));
  }

  public fixed32(value: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, value >>> 0, true);
    this.pos += 4;
  }

  public sfixed32(value: number): void {
    this.ensure(4);
    this.view.setInt32(this.pos, value | 0, true);
    this.pos += 4;
  }

  public float(value: number): void {
    this.ensure(4);
    this.view.setFloat32(this.pos, value, true);
    this.pos += 4;
  }

  public fixed64(value: bigint): void {
    let v = BigInt.asUintN(64, value);
    this.ensure(8);
    for (let i = 0; i < 8; i++) {
      this.buf[this.pos++] = Number(v & BI_FF);
      v >>= BI_8;
    }
  }

  public double(value: number): void {
    this.ensure(8);
    this.view.setFloat64(this.pos, value, true);
    this.pos += 8;
  }

  public raw(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }

  public tag(id: number, wire: number): void {
    this.varint32(((id << 3) | wire) >>> 0);
  }

  public length(): number {
    return this.pos;
  }

  public bytes(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }

  public finish(): ArrayBuffer {
    return this.buf.buffer.slice(0, this.pos);
  }

  // private
  private buf = new Uint8Array(64);
  private view = new DataView(this.buf.buffer);
  private pos = 0;

  private ensure(size: number): void {
    if (this.pos + size <= this.buf.length) {
      return;
    }
    let cap = this.buf.length * 2;
    while (cap < this.pos + size) {
      cap *= 2;
    }
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
}

/** Protobuf 读取器 */
export class PbReader {
  // public
  public pos = 0;
  public readonly len: number;

  public constructor(buf: Uint8Array) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.len = buf.byteLength;
  }

  public byte(): number {
    if (this.pos >= this.len) {
      throw new Error('Protobuf 数据越界');
    }
    return this.buf[this.pos++];
  }

  public varint32(): number {
    let result = 0;
    let shift = 0;
    while (true) {
      const b = this.byte();
      result = (result | ((b & 0x7f) << shift)) >>> 0;
      if ((b & 0x80) === 0) {
        return result;
      }
      shift += 7;
      if (shift > 28) {
        throw new Error('Protobuf varint32 过长');
      }
    }
  }

  public varint64(): bigint {
    let result = BI_0;
    let shift = BI_0;
    while (true) {
      const b = this.byte();
      if (shift === BI_63 && (b & 0x7e) !== 0) {
        throw new Error('Protobuf varint 过长');
      }
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        return result;
      }
      shift += BI_7;
      if (shift > BI_63) {
        throw new Error('Protobuf varint 过长');
      }
    }
  }

  public fixed32(): number {
    const pos = this.pos;
    this.advance(4);
    return this.view.getUint32(pos, true);
  }

  public sfixed32(): number {
    const pos = this.pos;
    this.advance(4);
    return this.view.getInt32(pos, true);
  }

  public float(): number {
    const pos = this.pos;
    this.advance(4);
    return this.view.getFloat32(pos, true);
  }

  public fixed64(): bigint {
    let v = BI_0;
    for (let i = 0; i < 8; i++) {
      v |= BigInt(this.byte()) << BigInt(i * 8);
    }
    return v;
  }

  public double(): number {
    const pos = this.pos;
    this.advance(8);
    return this.view.getFloat64(pos, true);
  }

  public length(): number {
    const value = Number(this.varint64());
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Protobuf 长度非法');
    }
    return value;
  }

  public bytes(): Uint8Array {
    const len = this.length();
    const end = this.pos + len;
    if (end > this.len) {
      throw new Error('Protobuf 数据越界');
    }
    const out = this.buf.subarray(this.pos, end);
    this.pos = end;
    return out;
  }

  public skip(wire: number): void {
    switch (wire) {
      case WIRE_VARINT:
        this.varint64();
        break;
      case WIRE_64:
        this.advance(8);
        break;
      case WIRE_LEN:
        this.advance(this.length());
        break;
      case WIRE_32:
        this.advance(4);
        break;
      default:
        throw new Error(`Protobuf 未知 wire 类型：${wire}`);
    }
  }

  // private
  private buf: Uint8Array;
  private view: DataView;

  private advance(size: number): void {
    const end = this.pos + size;
    if (end > this.len) {
      throw new Error('Protobuf 数据越界');
    }
    this.pos = end;
  }
}
