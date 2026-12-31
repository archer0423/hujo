/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/** Protobuf 字段类型 */
export type PbType =
  | 'int32'
  | 'int64'
  | 'uint32'
  | 'uint64'
  | 'sint32'
  | 'sint64'
  | 'bool'
  | 'string'
  | 'bytes'
  | 'fixed32'
  | 'sfixed32'
  | 'float'
  | 'fixed64'
  | 'sfixed64'
  | 'double'
  | 'enum'
  | 'message';

/** Protobuf 字段定义 */
export interface PbField {
  /** 字段号（>= 1） */
  id: number;
  /** 字段名（对应业务对象的 key） */
  name: string;
  /** 字段类型 */
  type: PbType;
  /** 嵌套消息 schema（type 为 'message' 时必填） */
  message?: PbSchema;
  /** 是否重复（repeated） */
  repeated?: boolean;
}

/** Protobuf 消息 schema（字段定义列表） */
export type PbSchema = PbField[];

/** Protobuf 消息对象（字段名 → 值） */
export type PbMessage = Record<string, unknown>;

/** 消息头字节序 */
export type PbEndian = 'big' | 'little';

/** 协议包（解码后的消息） */
export interface PbPacket {
  /** 消息号（uint16） */
  msgId: number;
  /** 请求号（1..65535） */
  seq: number;
  /** 按消息号对应 schema 解码后的消息体 */
  data: PbMessage;
}

/** 协议包输入（编码时请求号可省略，自动分配） */
export interface PbPacketInput {
  /** 消息号（uint16） */
  msgId: number;
  /** 消息体 */
  data: PbMessage;
  /** 请求号（1..65535，省略时自动分配） */
  seq?: number;
}
