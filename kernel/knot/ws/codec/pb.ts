/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import {
  BI_0,
  BI_1,
  BI_63,
  PbReader,
  PbWriter,
  WIRE_32,
  WIRE_64,
  WIRE_LEN,
  WIRE_VARINT
} from './pb.io';
import type { PbField, PbMessage, PbSchema, PbType } from './pb.typings';

function isPackable(type: PbType): boolean {
  return type !== 'string' && type !== 'bytes' && type !== 'message';
}

function expectedWire(type: PbType): number {
  switch (type) {
    case 'fixed64':
    case 'sfixed64':
    case 'double':
      return WIRE_64;
    case 'fixed32':
    case 'sfixed32':
    case 'float':
      return WIRE_32;
    case 'string':
    case 'bytes':
    case 'message':
      return WIRE_LEN;
    default:
      return WIRE_VARINT;
  }
}

function zigzagEncode32(value: number): number {
  return ((value << 1) ^ (value >> 31)) >>> 0;
}

function zigzagDecode32(value: number): number {
  return (value >>> 1) ^ -(value & 1);
}

function zigzagEncode64(value: bigint): bigint {
  return BigInt.asUintN(64, (value << BI_1) ^ (value >> BI_63));
}

function zigzagDecode64(value: bigint): bigint {
  return BigInt.asIntN(64, (value >> BI_1) ^ -(value & BI_1));
}

/** UTF-8 编码（不依赖 TextEncoder，小游戏环境通用） */
function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

/** UTF-8 解码（校验 continuation 字节与截断序列） */
function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const cont = (): number => {
    if (i >= bytes.length) {
      throw new Error('Protobuf UTF-8 数据被截断');
    }
    const c = bytes[i++];
    if ((c & 0xc0) !== 0x80) {
      throw new Error('Protobuf UTF-8 continuation 字节无效');
    }
    return c & 0x3f;
  };
  while (i < bytes.length) {
    const b = bytes[i++];
    let code: number;
    if (b < 0x80) {
      code = b;
    } else if (b >= 0xc0 && b < 0xe0) {
      code = ((b & 0x1f) << 6) | cont();
    } else if (b >= 0xe0 && b < 0xf0) {
      code = ((b & 0x0f) << 12) | (cont() << 6) | cont();
    } else if (b >= 0xf0 && b < 0xf8) {
      code = ((b & 0x07) << 18) | (cont() << 12) | (cont() << 6) | cont();
    } else {
      throw new Error('Protobuf UTF-8 首字节无效');
    }
    if (code > 0xffff) {
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  throw new Error('Protobuf bytes 字段需要 ArrayBuffer 或 Uint8Array');
}

/** 写入标量值（不含 tag） */
function writeScalar(w: PbWriter, field: PbField, value: unknown): void {
  switch (field.type) {
    case 'int32':
    case 'enum':
      w.varint64(BigInt.asIntN(64, BigInt((value as number) | 0)));
      break;
    case 'int64':
      // 负数按 64 位补码编码（与 protobuf 规范一致）
      w.varint64(BigInt.asIntN(64, BigInt(Math.trunc(value as number))));
      break;
    case 'uint32':
      w.varint64(BigInt((value as number) >>> 0));
      break;
    case 'uint64':
      w.varint64(BigInt.asUintN(64, BigInt(Math.trunc(value as number))));
      break;
    case 'sint32':
      w.varint32(zigzagEncode32(value as number));
      break;
    case 'sint64':
      w.varint64(zigzagEncode64(BigInt(Math.trunc(value as number))));
      break;
    case 'bool':
      w.varint32(value ? 1 : 0);
      break;
    case 'fixed32':
      w.fixed32(value as number);
      break;
    case 'sfixed32':
      w.sfixed32(value as number);
      break;
    case 'float':
      w.float(value as number);
      break;
    case 'fixed64':
      w.fixed64(BigInt.asUintN(64, BigInt(Math.trunc(value as number))));
      break;
    case 'sfixed64':
      w.fixed64(BigInt.asIntN(64, BigInt(Math.trunc(value as number))));
      break;
    case 'double':
      w.double(value as number);
      break;
    default:
      throw new Error(`Protobuf 标量类型不支持：${field.type}`);
  }
}

/** 写入完整字段（tag + 值） */
function writeField(w: PbWriter, field: PbField, value: unknown): void {
  if (field.type === 'string') {
    if (typeof value !== 'string') {
      throw new Error(`Protobuf 字段 ${field.name} 应为字符串`);
    }
    const bytes = utf8Encode(value);
    w.tag(field.id, WIRE_LEN);
    w.varint32(bytes.length);
    w.raw(bytes);
    return;
  }
  if (field.type === 'bytes') {
    const bytes = toBytes(value);
    w.tag(field.id, WIRE_LEN);
    w.varint32(bytes.length);
    w.raw(bytes);
    return;
  }
  if (field.type === 'message') {
    if (field.message === undefined) {
      throw new Error(`Protobuf 字段 ${field.name} 缺少 message schema`);
    }
    const bytes = new Uint8Array(encodePb(field.message, value as PbMessage));
    w.tag(field.id, WIRE_LEN);
    w.varint32(bytes.length);
    w.raw(bytes);
    return;
  }
  w.tag(field.id, expectedWire(field.type));
  writeScalar(w, field, value);
}

/** 读取标量值（不含 tag，用于非 packed 与 packed 段） */
function readScalar(r: PbReader, field: PbField): unknown {
  switch (field.type) {
    case 'int32':
      return Number(BigInt.asIntN(32, r.varint64()));
    case 'int64':
      return Number(BigInt.asIntN(64, r.varint64()));
    case 'uint32':
      return Number(BigInt.asUintN(32, r.varint64()));
    case 'uint64':
      return Number(BigInt.asUintN(64, r.varint64()));
    case 'sint32':
      return zigzagDecode32(r.varint32());
    case 'sint64':
      return Number(zigzagDecode64(r.varint64()));
    case 'bool':
      return r.varint64() !== BI_0;
    case 'enum':
      return Number(BigInt.asIntN(32, r.varint64()));
    case 'fixed32':
      return r.fixed32();
    case 'sfixed32':
      return r.sfixed32();
    case 'float':
      return r.float();
    case 'fixed64':
      return Number(r.fixed64());
    case 'sfixed64':
      return Number(BigInt.asIntN(64, r.fixed64()));
    case 'double':
      return r.double();
    default:
      throw new Error(`Protobuf 标量类型不支持：${field.type}`);
  }
}

/** 读取完整字段值（已确认 wire 类型匹配） */
function readFieldValue(r: PbReader, wire: number, field: PbField, depth: number): unknown {
  if (wire !== expectedWire(field.type)) {
    throw new Error(`Protobuf 字段 ${field.name} 的 wire 类型不匹配：${wire}`);
  }
  if (field.type === 'string') {
    return utf8Decode(r.bytes());
  }
  if (field.type === 'bytes') {
    const bytes = r.bytes();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  if (field.type === 'message') {
    if (field.message === undefined) {
      throw new Error(`Protobuf 字段 ${field.name} 缺少 message schema`);
    }
    return decodePb(field.message, r.bytes(), depth + 1);
  }
  return readScalar(r, field);
}

/**
 * 编码消息为 protobuf 二进制
 * @param schema 消息 schema
 * @param value 消息对象（按字段名取值，undefined/null 字段跳过）
 */
export function encodePb(schema: PbSchema, value: PbMessage): ArrayBuffer {
  if (value === null || value === undefined) {
    throw new Error('Protobuf 消息体不能为空');
  }
  const w = new PbWriter();
  for (const field of schema) {
    const v = value[field.name];
    if (v === undefined || v === null) {
      continue;
    }
    if (field.repeated === true) {
      if (!Array.isArray(v)) {
        throw new Error(`Protobuf 字段 ${field.name} 应为数组`);
      }
      if (v.length === 0) {
        continue;
      }
      if (isPackable(field.type)) {
        const payload = new PbWriter();
        for (const item of v) {
          writeScalar(payload, field, item);
        }
        w.tag(field.id, WIRE_LEN);
        w.varint32(payload.length());
        w.raw(payload.bytes());
      } else {
        for (const item of v) {
          writeField(w, field, item);
        }
      }
      continue;
    }
    writeField(w, field, v);
  }
  return w.finish();
}

const MAX_DEPTH = 100;
const MAX_TAG = BigInt(Number.MAX_SAFE_INTEGER);
const fieldsCache = new WeakMap<PbSchema, Map<number, PbField>>();

function buildFields(schema: PbSchema): Map<number, PbField> {
  let fields = fieldsCache.get(schema);
  if (fields === undefined) {
    fields = new Map<number, PbField>();
    for (const field of schema) {
      fields.set(field.id, field);
    }
    fieldsCache.set(schema, fields);
  }
  return fields;
}

/**
 * 解码 protobuf 二进制为消息对象
 * @param schema 消息 schema
 * @param data 二进制数据
 * @param depth 当前嵌套深度（内部递归用）
 */
export function decodePb(schema: PbSchema, data: ArrayBuffer | Uint8Array, depth = 0): PbMessage {
  if (depth > MAX_DEPTH) {
    throw new Error('Protobuf 嵌套层级过深');
  }
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const r = new PbReader(bytes);
  const fields = buildFields(schema);
  const out: PbMessage = {};
  while (r.pos < r.len) {
    const rawTag = r.varint64();
    if (rawTag > MAX_TAG) {
      throw new Error('Protobuf tag 过大');
    }
    const tag = Number(rawTag);
    const id = Math.floor(tag / 8);
    const wire = tag % 8;
    const field = fields.get(id);
    if (field === undefined) {
      // 未知字段按 wire 类型跳过（兼容服务端新增字段）
      r.skip(wire);
      continue;
    }
    if (field.repeated === true) {
      let list = out[field.name] as unknown[] | undefined;
      if (list === undefined) {
        list = [];
        out[field.name] = list;
      }
      if (wire === WIRE_LEN && isPackable(field.type)) {
        const sub = new PbReader(r.bytes());
        while (sub.pos < sub.len) {
          list.push(readScalar(sub, field));
        }
      } else {
        list.push(readFieldValue(r, wire, field, depth));
      }
      continue;
    }
    // shortcut: 同一非 repeated 字段重复出现时后者覆盖（不合并 message），需要合并语义时升级
    out[field.name] = readFieldValue(r, wire, field, depth);
  }
  return out;
}
