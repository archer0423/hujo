/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import type { WsDecoder, WsEncoder, WsRaw } from '../ws.typings';
import { decodePb, encodePb } from './pb';
import type { PbEndian, PbMessage, PbPacket, PbPacketInput, PbSchema } from './pb.typings';

/** 协议头长度（字节）：消息号 uint16 + 请求号 uint16 + 消息体长度 uint16（默认大端） */
const HEADER_LEN = 6;

/** 协议头字段上限 */
const MAX_UINT16 = 65535;

/** 请求号上限（1..65535 循环） */
const MAX_SEQ = 65535;

/**
 * Protobuf 统一编解码器
 * 自定义 6 字节消息头（默认大端）：消息号 uint16、请求号 uint16、消息体长度 uint16；
 * 按消息号注册/注销 schema，统一处理编解码
 */
export class PbCodec {
  // public
  /**
   * @param endian 消息头字节序（默认 'big' 大端）
   */
  public constructor(endian: PbEndian = 'big') {
    this.__littleEndian = endian === 'little';
  }

  /** 注册消息号的 schema（重复注册覆盖） */
  public register(msgId: number, schema: PbSchema): void {
    this.__assertUint16(msgId, '消息号');
    this.__schemas.set(msgId, schema);
  }

  /** 注销消息号 */
  public unregister(msgId: number): void {
    this.__assertUint16(msgId, '消息号');
    this.__schemas.delete(msgId);
  }

  /** 可直接配给 WsOptions.encoder 的编码函数（收发协议包 { msgId, data, seq? }） */
  public readonly encoder: WsEncoder = (data: unknown) => {
    const packet = data as PbPacketInput;
    return this.__encode(packet.msgId, packet.data, packet.seq);
  };

  /** 可直接配给 WsOptions.decoder 的解码函数（返回协议包 { msgId, seq, data }） */
  public readonly decoder: WsDecoder = (raw: WsRaw) => {
    if (typeof raw === 'string') {
      throw new Error('Protobuf 消息应为二进制数据');
    }
    return this.__decode(raw);
  };

  // private
  private __schemas = new Map<number, PbSchema>();
  private __seq = 0;
  private __littleEndian: boolean;

  /**
   * 编码协议包（6 字节头 + 消息体）
   * @param msgId 消息号
   * @param value 消息体
   * @param seq 请求号（省略时自动分配下一个请求号）
   */
  private __encode(msgId: number, value: PbMessage, seq?: number): ArrayBuffer {
    this.__assertUint16(msgId, '消息号');
    const schema = this.__lookup(msgId);
    if (seq !== undefined && (!Number.isInteger(seq) || seq < 1 || seq > MAX_SEQ)) {
      throw new Error(`请求号应为 1..${MAX_SEQ} 的整数：${seq}`);
    }
    const body = encodePb(schema, value);
    if (body.byteLength > MAX_UINT16) {
      throw new Error(`消息体长度超过 ${MAX_UINT16}：${body.byteLength}`);
    }
    const useSeq = seq === undefined ? this.__nextSeq() : seq;
    const out = new ArrayBuffer(HEADER_LEN + body.byteLength);
    const view = new DataView(out);
    view.setUint16(0, msgId, this.__littleEndian);
    view.setUint16(2, useSeq, this.__littleEndian);
    view.setUint16(4, body.byteLength, this.__littleEndian);
    new Uint8Array(out, HEADER_LEN).set(new Uint8Array(body));
    return out;
  }

  /** 解码协议包：读取消息头并按消息号映射 schema 解码消息体 */
  private __decode(data: ArrayBuffer): PbPacket {
    if (!(data instanceof ArrayBuffer)) {
      throw new Error('Protobuf 消息应为 ArrayBuffer');
    }
    const bytes = new Uint8Array(data);
    if (bytes.byteLength < HEADER_LEN) {
      throw new Error('协议包长度不足 6 字节');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const msgId = view.getUint16(0, this.__littleEndian);
    const seq = view.getUint16(2, this.__littleEndian);
    if (seq < 1 || seq > MAX_SEQ) {
      throw new Error(`请求号应为 1..${MAX_SEQ} 的整数：${seq}`);
    }
    const len = view.getUint16(4, this.__littleEndian);
    if (bytes.byteLength - HEADER_LEN !== len) {
      throw new Error(`消息体长度不匹配：头部 ${len}，实际 ${bytes.byteLength - HEADER_LEN}`);
    }
    return { msgId, seq, data: decodePb(this.__lookup(msgId), bytes.subarray(HEADER_LEN)) };
  }

  /** 获取下一个请求号（从 1 开始，65535 后回到 1 循环） */
  private __nextSeq(): number {
    this.__seq = this.__seq >= MAX_SEQ ? 1 : this.__seq + 1;
    return this.__seq;
  }

  private __lookup(msgId: number): PbSchema {
    const schema = this.__schemas.get(msgId);
    if (schema === undefined) {
      throw new Error(`未知的消息号：${msgId}`);
    }
    return schema;
  }

  private __assertUint16(value: number, name: string): void {
    if (!Number.isInteger(value) || value < 0 || value > MAX_UINT16) {
      throw new Error(`${name}应为 0..${MAX_UINT16} 的整数：${value}`);
    }
  }
}
