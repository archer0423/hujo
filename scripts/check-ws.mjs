/**
 * Ws 结点自检（mock 全局 WebSocket）
 *
 * 编译 ws 结点到临时目录后运行断言，覆盖：地址拼接、编解码、心跳超时重连、
 * onClose 内重连、close 后立即 connect、重连等待中手动 connect、onerror 兜底、
 * 重连上限、心跳保活、connect 清理心跳超时、日志脱敏、onReconnect 内 close、onopen 重置重连计数；
 * 以及 Protobuf 编解码（golden 字节、各标量类型、repeated、嵌套消息、未知字段跳过、与 Ws 集成）、
 * proto 文件转 PbSchema。
 *
 * 用法：node scripts/check-ws.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertDirectory, parseProto, renderSchemaModule } from './proto-to-schema.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const hujoDir = resolve(scriptDir, '..');
const repoDir = resolve(hujoDir, '../..');
const outDir = join(tmpdir(), `hujo-ws-check-${process.pid}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class MockWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.closeCalls = 0;
    MockWebSocket.instances.push(this);
  }

  send(data) {
    this.sent.push(data);
  }

  close() {
    this.closeCalls++;
    if (this.readyState === 3) {
      return;
    }
    this.readyState = 3;
    this.onclose?.({ code: 1000, reason: 'bye' });
  }

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  message(data) {
    this.onmessage?.({ data });
  }
}

/** 编译 ws.ts 并加载 */
function loadWs() {
  mkdirSync(outDir, { recursive: true });
  const tsc = resolve(repoDir, 'node_modules/typescript/bin/tsc');
  try {
    execFileSync(
      process.execPath,
      [
        tsc,
        resolve(hujoDir, 'kernel/knot/ws/ws.ts'),
        resolve(hujoDir, 'kernel/knot/ws/codec/pb.io.ts'),
        resolve(hujoDir, 'kernel/knot/ws/codec/pb.ts'),
        resolve(hujoDir, 'kernel/knot/ws/codec/pb.codec.ts'),
        '--outDir',
        outDir,
        '--module',
        'commonjs',
        '--target',
        'es2020',
        '--lib',
        'ES2023,DOM',
        '--skipLibCheck',
        '--esModuleInterop',
        '--strict',
        '--noImplicitOverride'
      ],
      { stdio: 'pipe' }
    );
  } catch (err) {
    // 依赖链中 datetime.ts 引用编辑器类型 'cc'，仅忽略该错误
    const output = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    const errors = output.split('\n').filter((line) => line.includes('error TS'));
    if (errors.some((line) => !line.includes("Cannot find module 'cc'"))) {
      throw new Error(output);
    }
  }

  // journal 依赖链会 require('cc')，提供空桩
  mkdirSync(join(outDir, 'node_modules/cc'), { recursive: true });
  writeFileSync(join(outDir, 'node_modules/cc/index.js'), 'module.exports = {};\n');

  const require = createRequire(import.meta.url);
  return {
    Ws: require(join(outDir, 'knot/ws/ws.js')).Ws,
    Pb: require(join(outDir, 'knot/ws/codec/pb.codec.js'))
  };
}

async function checkBasicAndHeartbeat(Ws) {
  const events = [];
  const ws = new Ws();
  ws.link({
    server: '1.2.3.4',
    port: 9000,
    path: 'chat',
    reconnect: true,
    reconnectInterval: 20,
    reconnectMaxInterval: 80,
    heartbeatInterval: 30,
    heartbeatPayload: 'hb',
    heartbeatTimeout: 80,
    encoder: (data) => `E:${JSON.stringify(data)}`,
    decoder: (raw) => ({ raw: String(raw) }),
    onMessage: (data) => events.push(['message', data]),
    onClose: (info) => events.push(['close', info.manual]),
    onReconnect: (info) => events.push(['reconnect', info.attempt, info.delay])
  });
  await ws.attach();
  assert.equal(ws.url, 'ws://1.2.3.4:9000/chat');
  // attach 不自动建连，连接时机交给业务
  assert.equal(MockWebSocket.instances.length, 0);
  assert.equal(ws.send('early'), false);
  ws.connect();
  assert.equal(MockWebSocket.instances.length, 1);

  const s1 = MockWebSocket.instances[0];
  s1.open();
  assert.equal(ws.connected, true);
  assert.equal(ws.send({ a: 1 }), true);
  assert.equal(s1.sent[0], 'E:{"a":1}');
  s1.message('hello');
  assert.deepEqual(events.filter((e) => e[0] === 'message'), [['message', { raw: 'hello' }]]);

  // 心跳发送
  await sleep(60);
  assert.ok(s1.sent.includes('hb'));
  // 心跳超时 → 非主动关闭 → 自动重连
  await sleep(250);
  assert.ok(MockWebSocket.instances.length >= 2);
  assert.ok(events.some((e) => e[0] === 'close' && e[1] === false));
  assert.ok(events.some((e) => e[0] === 'reconnect' && e[1] === 1 && e[2] === 20));

  ws.close();
  await ws.detach();
}

async function checkReconnectInOnClose(Ws) {
  const base = MockWebSocket.instances.length;
  let reconnectCalls = 0;
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    reconnect: true,
    reconnectInterval: 10,
    onClose: () => ws.connect(),
    onReconnect: () => reconnectCalls++
  });
  await ws.attach();
  ws.connect();

  const a = MockWebSocket.instances[base];
  a.open();
  a.readyState = 3;
  a.onclose?.({ code: 1006, reason: '' });
  // onClose 内 connect() 建新连接，且不再调度重连
  assert.equal(MockWebSocket.instances.length, base + 2);
  assert.equal(reconnectCalls, 0);

  MockWebSocket.instances[base + 1].open();
  ws.close();
  await ws.detach();
}

async function checkConnectAfterClose(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({ server: 'h', port: 1 });
  await ws.attach();
  ws.connect();

  const c = MockWebSocket.instances[base];
  c.open();
  // 模拟真实 CLOSING：close() 不立即触发 onclose
  c.close = () => {
    c.closeCalls++;
    c.readyState = 2;
  };
  ws.close();
  assert.equal(ws.connected, false);
  ws.connect();
  assert.equal(MockWebSocket.instances.length, base + 2);

  const d = MockWebSocket.instances[base + 1];
  d.open();
  // 默认编码器：undefined 编码失败，文本原样发送
  assert.equal(ws.send(undefined), false);
  assert.equal(ws.send('ok'), true);
  assert.equal(d.sent[0], 'ok');
  // 旧连接迟到的 onclose 被守卫忽略
  c.readyState = 3;
  c.onclose?.({ code: 1000, reason: '' });
  assert.equal(ws.connected, true);

  ws.close();
  await ws.detach();
}

async function checkConnectCancelsReconnectTimer(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({ server: 'h', port: 1, reconnect: true, reconnectInterval: 400 });
  await ws.attach();
  ws.connect();

  const e = MockWebSocket.instances[base];
  e.open();
  // 非主动断开 → 挂起 400ms 重连定时器
  e.readyState = 3;
  e.onclose?.({ code: 1006, reason: '' });
  assert.equal(MockWebSocket.instances.length, base + 1);

  ws.connect();
  assert.equal(MockWebSocket.instances.length, base + 2);
  const f = MockWebSocket.instances[base + 1];
  // 新连接在 200ms 后失败 → 新定时器应在 600ms 触发
  await sleep(200);
  f.readyState = 3;
  f.onclose?.({ code: 1006, reason: '' });
  // 500ms 时旧定时器（400ms）若未取消已提前建连
  await sleep(300);
  assert.equal(MockWebSocket.instances.length, base + 2);
  await sleep(200);
  assert.equal(MockWebSocket.instances.length, base + 3);

  ws.close();
  await ws.detach();
}

async function checkReconnectMax(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({ server: 'h', port: 1, reconnect: true, reconnectInterval: 10, reconnectMax: 1 });
  await ws.attach();
  ws.connect();

  const a = MockWebSocket.instances[base];
  a.open();
  // 第一次断开 → 重连一次
  a.readyState = 3;
  a.onclose?.({ code: 1006, reason: '' });
  await sleep(40);
  assert.equal(MockWebSocket.instances.length, base + 2);

  // 重连后的连接再断开 → 达到上限不再重连
  const b = MockWebSocket.instances[base + 1];
  b.readyState = 3;
  b.onclose?.({ code: 1006, reason: '' });
  await sleep(40);
  assert.equal(MockWebSocket.instances.length, base + 2);

  await ws.detach();
}

async function checkHeartbeatAlive(Ws) {
  const base = MockWebSocket.instances.length;
  const payload = new Uint8Array([1, 2, 3]).buffer;
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    heartbeatInterval: 30,
    heartbeatPayload: payload,
    heartbeatTimeout: 80
  });
  await ws.attach();
  ws.connect();

  const s = MockWebSocket.instances[base];
  s.open();
  // 持续回消息：心跳超时不应触发
  for (let i = 0; i < 6; i++) {
    await sleep(25);
    s.message('pong');
  }
  assert.equal(MockWebSocket.instances.length, base + 1);
  assert.equal(ws.connected, true);
  assert.ok(s.sent.includes(payload));

  ws.close();
  await ws.detach();
}

async function checkErrorFallback(Ws) {
  const base = MockWebSocket.instances.length;
  let errorCount = 0;
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    reconnect: true,
    reconnectInterval: 30,
    onError: () => errorCount++
  });
  await ws.attach();
  ws.connect();

  const x = MockWebSocket.instances[base];
  x.open();
  // 模拟只触发 onerror、不自动 onclose 的运行时
  x.onerror?.({});
  assert.equal(errorCount, 1);
  assert.equal(x.closeCalls, 1);
  await sleep(80);
  assert.equal(MockWebSocket.instances.length, base + 2);

  ws.close();
  await ws.detach();
}

async function checkConnectClearsHeartbeatTimeout(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    heartbeatInterval: 20,
    heartbeatPayload: 'hb',
    heartbeatTimeout: 200
  });
  await ws.attach();
  ws.connect();

  const a = MockWebSocket.instances[base];
  a.open();
  // 等心跳发出，超时检测挂起
  await sleep(40);
  // 服务端刚关闭（CLOSING）时手动 connect
  a.readyState = 2;
  ws.connect();
  const b = MockWebSocket.instances[base + 1];
  assert.equal(MockWebSocket.instances.length, base + 2);
  // 超过旧超时窗口，旧定时器不应关闭新连接
  await sleep(250);
  assert.equal(b.closeCalls, 0);
  b.open();
  assert.equal(ws.connected, true);

  ws.close();
  await ws.detach();
}

async function checkSafeUrl(Ws) {
  let message = '';
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    path: '/chat?token=secret',
    onError: (err) => {
      message = err.message;
    }
  });
  await ws.attach();
  ws.connect();

  const s = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  s.open();
  assert.equal(ws.url, 'ws://h:1/chat?token=secret');
  s.onerror?.({});
  assert.ok(message.startsWith('WebSocket 连接错误：ws://h:1/chat'));
  assert.ok(!message.includes('token'));
  assert.ok(!message.includes('secret'));

  ws.close();
  await ws.detach();
}

async function checkCloseInOnReconnect(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({
    server: 'h',
    port: 1,
    reconnect: true,
    reconnectInterval: 30,
    onReconnect: () => ws.close()
  });
  await ws.attach();
  ws.connect();

  const a = MockWebSocket.instances[base];
  a.open();
  a.readyState = 3;
  a.onclose?.({ code: 1006, reason: '' });
  await sleep(80);
  assert.equal(MockWebSocket.instances.length, base + 1);

  await ws.detach();
}

async function checkOpenResetsAttempt(Ws) {
  const base = MockWebSocket.instances.length;
  const ws = new Ws();
  ws.link({ server: 'h', port: 1, reconnect: true, reconnectInterval: 10, reconnectMax: 1 });
  await ws.attach();
  ws.connect();

  const a = MockWebSocket.instances[base];
  a.open();
  a.readyState = 3;
  a.onclose?.({ code: 1006, reason: '' });
  await sleep(40);
  assert.equal(MockWebSocket.instances.length, base + 2);

  // 重连成功 → 计数清零，再断仍可重连
  const b = MockWebSocket.instances[base + 1];
  b.open();
  b.readyState = 3;
  b.onclose?.({ code: 1006, reason: '' });
  await sleep(40);
  assert.equal(MockWebSocket.instances.length, base + 3);

  // 新连接未成功又断 → 达到上限不再重连
  const c = MockWebSocket.instances[base + 2];
  c.readyState = 3;
  c.onclose?.({ code: 1006, reason: '' });
  await sleep(40);
  assert.equal(MockWebSocket.instances.length, base + 3);

  await ws.detach();
}

async function checkPb(Ws, Pb) {
  const hex = (buffer) =>
    Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join(' ');
  // 经 PbCodec 编解码裸消息体（截掉 / 拼上 6 字节消息头）
  const bodyCodec = (schema) => {
    const c = new Pb.PbCodec();
    c.register(1, schema);
    return c;
  };
  const encodeBody = (schema, value) => bodyCodec(schema).encoder({ msgId: 1, data: value, seq: 1 }).slice(6);
  const decodeBody = (schema, data) => {
    const body = new Uint8Array(data);
    const pkt = new ArrayBuffer(6 + body.byteLength);
    const view = new DataView(pkt);
    view.setUint16(0, 1);
    view.setUint16(2, 1);
    view.setUint16(4, body.byteLength);
    new Uint8Array(pkt, 6).set(body);
    return bodyCodec(schema).decoder(pkt).data;
  };
  const simple = [
    { id: 1, name: 'a', type: 'int32' },
    { id: 2, name: 'b', type: 'string' }
  ];

  // golden 字节：int32 150 + string 'hi'
  assert.equal(hex(encodeBody(simple, { a: 150, b: 'hi' })), '08 96 01 12 02 68 69');
  // int32 负数按 64 位补码 10 字节
  assert.equal(hex(encodeBody(simple, { a: -1 })), '08 ff ff ff ff ff ff ff ff ff 01');
  // sint32 -1 → zigzag 1
  assert.equal(hex(encodeBody([{ id: 1, name: 'a', type: 'sint32' }], { a: -1 })), '08 01');
  // packed repeated（protobuf 官方示例：field 4 = [3, 270, 86942]）
  assert.equal(
    hex(encodeBody([{ id: 4, name: 'v', type: 'int32', repeated: true }], { v: [3, 270, 86942] })),
    '22 06 03 8e 02 9e a7 05'
  );
  // double 1.5
  assert.equal(
    hex(encodeBody([{ id: 1, name: 'v', type: 'double' }], { v: 1.5 })),
    '09 00 00 00 00 00 00 f8 3f'
  );

  // repeated 字段传非数组抛错
  assert.throws(() =>
    encodeBody([{ id: 1, name: 'tags', type: 'string', repeated: true }], { tags: 'abc' })
  );
  // 空消息体 / string 字段非字符串抛错
  assert.throws(() => encodeBody([{ id: 1, name: 's', type: 'string' }], null));
  assert.throws(() => encodeBody([{ id: 1, name: 's', type: 'string' }], { s: 123 }));
  // 畸形 UTF-8（截断、非法 continuation）
  assert.throws(() =>
    decodeBody([{ id: 1, name: 's', type: 'string' }], new Uint8Array([0x0a, 0x01, 0xe4]).buffer)
  );
  assert.throws(() =>
    decodeBody(
      [{ id: 1, name: 's', type: 'string' }],
      new Uint8Array([0x0a, 0x02, 0xe4, 0x41]).buffer
    )
  );
  // tag 超出安全整数范围
  assert.throws(() =>
    decodeBody([], new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]).buffer)
  );
  // uint32 / int32 越界值按 32 位截断
  const uint32Schema = [{ id: 1, name: 'v', type: 'uint32' }];
  assert.equal(decodeBody(uint32Schema, encodeBody(uint32Schema, { v: 4294967296 })).v, 0);
  const int32Schema = [{ id: 1, name: 'v', type: 'int32' }];
  assert.equal(decodeBody(int32Schema, encodeBody(int32Schema, { v: 2147483648 })).v, -2147483648);
  // 第 10 字节溢出的非法 64 位 varint
  assert.throws(() =>
    decodeBody(
      [{ id: 1, name: 'v', type: 'int64' }],
      new Uint8Array([0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]).buffer
    )
  );
  // 嵌套层级过深
  const deepSchema = [{ id: 1, name: 'child', type: 'message', message: undefined }];
  deepSchema[0].message = deepSchema;
  let deepValue = {};
  for (let i = 0; i < 102; i++) deepValue = { child: deepValue };
  assert.throws(() => decodeBody(deepSchema, encodeBody(deepSchema, deepValue)));

  const childSchema = [
    { id: 1, name: 'x', type: 'int32' },
    { id: 2, name: 'y', type: 'string' }
  ];
  const schema = [
    { id: 1, name: 'a', type: 'int32' },
    { id: 2, name: 'b', type: 'string' },
    { id: 3, name: 'c', type: 'bool' },
    { id: 4, name: 'd', type: 'sint32' },
    { id: 5, name: 'e', type: 'uint64' },
    { id: 6, name: 'f', type: 'fixed32' },
    { id: 7, name: 'g', type: 'double' },
    { id: 8, name: 'h', type: 'bytes' },
    { id: 9, name: 'i', type: 'int64' },
    { id: 10, name: 'j', type: 'sfixed64' },
    { id: 11, name: 'k', type: 'sint64' },
    { id: 12, name: 'l', type: 'fixed64' },
    { id: 13, name: 'm', type: 'float' },
    { id: 14, name: 'n', type: 'enum' },
    { id: 15, name: 'items', type: 'int32', repeated: true },
    { id: 16, name: 'tags', type: 'string', repeated: true },
    { id: 17, name: 'child', type: 'message', message: childSchema }
  ];
  const value = {
    a: -5,
    b: '你好 😀',
    c: true,
    d: -123456,
    e: 9007199254740991,
    f: 4294967295,
    g: 3.141592653589793,
    h: new Uint8Array([1, 2, 3]).buffer,
    i: -1234567890123,
    j: -42,
    k: -9876543210,
    l: 9007199254740991,
    m: 1.5,
    n: 2,
    items: [-1, 0, 150, 300],
    tags: ['a', '中文'],
    child: { x: 7, y: 'ok' }
  };
  const decoded = decodeBody(schema, encodeBody(schema, value));
  assert.equal(decoded.a, -5);
  assert.equal(decoded.b, '你好 😀');
  assert.equal(decoded.c, true);
  assert.equal(decoded.d, -123456);
  assert.equal(decoded.e, 9007199254740991);
  assert.equal(decoded.f, 4294967295);
  assert.equal(decoded.g, 3.141592653589793);
  assert.deepEqual(new Uint8Array(decoded.h), new Uint8Array([1, 2, 3]));
  assert.equal(decoded.i, -1234567890123);
  assert.equal(decoded.j, -42);
  assert.equal(decoded.k, -9876543210);
  assert.equal(decoded.l, 9007199254740991);
  assert.equal(decoded.m, 1.5);
  assert.equal(decoded.n, 2);
  assert.deepEqual(decoded.items, [-1, 0, 150, 300]);
  assert.deepEqual(decoded.tags, ['a', '中文']);
  assert.deepEqual(decoded.child, { x: 7, y: 'ok' });

  // 未知字段跳过（field 99 varint、field 98 string）后仍能读到已知字段
  const unknown = new Uint8Array([
    0x98, 0x06, 0x2a, 0x92, 0x06, 0x02, 0x68, 0x69, 0x08, 0x07
  ]);
  assert.deepEqual(decodeBody(simple, unknown.buffer), { a: 7 });

  // 非 packed 的 repeated 也能解码
  const unpacked = new Uint8Array([0x08, 0x01, 0x08, 0x02]);
  assert.deepEqual(
    decodeBody([{ id: 1, name: 'v', type: 'int32', repeated: true }], unpacked.buffer),
    { v: [1, 2] }
  );

  // 缺省字段不填充；wire 类型不匹配抛错
  assert.deepEqual(decodeBody(simple, new ArrayBuffer(0)), {});
  assert.throws(() => decodeBody(simple, new Uint8Array([0x0d, 1, 2, 3, 4]).buffer));

  // 与 Ws 集成：encoder/decoder 使用 PbCodec（6 字节消息头 + 消息体）
  const base = MockWebSocket.instances.length;
  const received = [];
  const ws = new Ws();
  const wsCodec = new Pb.PbCodec();
  wsCodec.register(1, simple);
  ws.link({
    server: 'h',
    port: 1,
    encoder: wsCodec.encoder,
    decoder: wsCodec.decoder,
    onMessage: (data) => received.push(data)
  });
  await ws.attach();
  ws.connect();

  const s = MockWebSocket.instances[base];
  s.open();
  assert.equal(ws.send({ msgId: 1, data: { a: 150, b: 'hi' } }), true);
  assert.ok(s.sent[0] instanceof ArrayBuffer);
  assert.equal(hex(new Uint8Array(s.sent[0], 6)), '08 96 01 12 02 68 69');
  s.message(wsCodec.encoder({ msgId: 1, data: { a: 1, b: 'yo' } }));
  assert.deepEqual(received[0].data, { a: 1, b: 'yo' });

  ws.close();
  await ws.detach();

  // 统一编解码器：自定义 6 字节消息头（消息号/请求号/消息体长度，大端）
  const codec = new Pb.PbCodec();
  codec.register(1, [{ id: 1, name: 'uid', type: 'int64' }]);
  codec.register(2, simple);

  const pkt1 = codec.encoder({ msgId: 2, data: { a: 150, b: 'hi' } });
  assert.ok(pkt1 instanceof ArrayBuffer);
  assert.equal(pkt1.byteLength, 6 + 7);
  const v1 = new DataView(pkt1);
  assert.equal(v1.getUint16(0), 2); // 消息号
  assert.equal(v1.getUint16(2), 1); // 请求号从 1 开始
  assert.equal(v1.getUint16(4), 7); // 消息体长度
  assert.deepEqual(codec.decoder(pkt1), { msgId: 2, seq: 1, data: { a: 150, b: 'hi' } });

  const pkt2 = codec.encoder({ msgId: 2, data: { a: 1 }, seq: 100 });
  assert.equal(new DataView(pkt2).getUint16(2), 100);
  // 显式请求号不改变自动序列，下一个自动请求号为 2
  assert.equal(new DataView(codec.encoder({ msgId: 2, data: { a: 1 } })).getUint16(2), 2);
  // 请求号 65535 后回到 1 循环
  const seqCodec = new Pb.PbCodec();
  seqCodec.register(1, []);
  for (let i = 0; i < 65534; i++) seqCodec.encoder({ msgId: 1, data: {} });
  assert.equal(new DataView(seqCodec.encoder({ msgId: 1, data: {} })).getUint16(2), 65535);
  assert.equal(new DataView(seqCodec.encoder({ msgId: 1, data: {} })).getUint16(2), 1);

  // 校验
  assert.throws(() => codec.encoder({ msgId: 99, data: {} })); // 未注册消息号
  assert.throws(() => codec.decoder(new ArrayBuffer(5))); // 头不完整
  const badLen = new Uint8Array(pkt1.slice(0));
  badLen[5] = 0; // 头部长度字段改为 0，与消息体不匹配
  assert.throws(() => codec.decoder(badLen.buffer));
  const badSeq = new Uint8Array(pkt1.slice(0));
  badSeq[3] = 0; // 请求号改为 0
  assert.throws(() => codec.decoder(badSeq.buffer));
  assert.throws(() => codec.encoder({ msgId: 2, data: {}, seq: 0 })); // 请求号越界
  assert.throws(() => codec.encoder({ msgId: 2, data: {}, seq: 65536 })); // 请求号上界
  assert.throws(() => codec.encoder({ msgId: 2, data: { b: 'x'.repeat(65540) } })); // 消息体超 65535
  assert.throws(() => codec.decoder('x')); // 文本数据
  assert.throws(() => codec.decoder({})); // 非 ArrayBuffer
  assert.throws(() => codec.register(70000, simple)); // 消息号越界
  assert.throws(() => codec.unregister(70000)); // 注销消息号越界
  codec.unregister(2);
  assert.throws(() => codec.decoder(pkt1)); // 注销后解码
  codec.register(2, simple);

  // 小端字节序
  const le = new Pb.PbCodec('little');
  le.register(2, simple);
  const lePkt = le.encoder({ msgId: 2, data: { a: 150, b: 'hi' }, seq: 0x0102 });
  const leView = new DataView(lePkt);
  assert.equal(leView.getUint16(0, true), 2);
  assert.equal(leView.getUint16(2, true), 0x0102);
  assert.equal(leView.getUint16(4, true), 7);
  assert.deepEqual(le.decoder(lePkt), { msgId: 2, seq: 0x0102, data: { a: 150, b: 'hi' } });
  assert.throws(() => codec.decoder(lePkt)); // 大端读小端包长度不匹配

  const cbase = MockWebSocket.instances.length;
  const cws = new Ws();
  const creceived = [];
  cws.link({
    server: 'h',
    port: 1,
    encoder: codec.encoder,
    decoder: codec.decoder,
    onMessage: (data) => creceived.push(data)
  });
  await cws.attach();
  cws.connect();
  const cs = MockWebSocket.instances[cbase];
  cs.open();
  assert.equal(cws.send({ msgId: 2, data: { a: 150, b: 'hi' } }), true);
  assert.deepEqual(codec.decoder(cs.sent[0]), { msgId: 2, seq: 3, data: { a: 150, b: 'hi' } });
  cs.message(codec.encoder({ msgId: 1, data: { uid: 42 } }));
  assert.deepEqual(creceived[0], { msgId: 1, seq: 4, data: { uid: 42 } });
  cws.close();
  await cws.detach();

  // 注销后该消息号不可再用
  codec.unregister(1);
  assert.throws(() => codec.encoder({ msgId: 1, data: { uid: 1 } }));
}

function checkProto(Pb) {
  const proto = `
syntax = "proto3";
package demo;

// 坐标
message Pos {
  float x = 1;
  float y = 2;
}

enum Color {
  RED = 0;
  BLUE = 1;
}

message Chat {
  int64 uid = 1;
  string text = 2 [deprecated = true];
  repeated string tags = 3;
  Pos pos = 4;
  Color color = 5;
  repeated int32 nums = 6;
  oneof extra {
    string a = 7;
    bool b = 8;
  }
  message Inner {
    uint32 n = 1;
  }
  Inner inner = 9;
}

service Svc {
  rpc Send (Chat) returns (Chat);
}
`;
  const schemas = parseProto(proto);
  assert.deepEqual(Object.keys(schemas), ['Pos', 'Chat']);
  assert.deepEqual(schemas.Pos, [
    { id: 1, name: 'x', type: 'float' },
    { id: 2, name: 'y', type: 'float' }
  ]);
  assert.deepEqual(schemas.Chat, [
    { id: 1, name: 'uid', type: 'int64' },
    { id: 2, name: 'text', type: 'string' },
    { id: 3, name: 'tags', type: 'string', repeated: true },
    {
      id: 4,
      name: 'pos',
      type: 'message',
      message: [
        { id: 1, name: 'x', type: 'float' },
        { id: 2, name: 'y', type: 'float' }
      ]
    },
    { id: 5, name: 'color', type: 'enum' },
    { id: 6, name: 'nums', type: 'int32', repeated: true },
    { id: 7, name: 'a', type: 'string' },
    { id: 8, name: 'b', type: 'bool' },
    {
      id: 9,
      name: 'inner',
      type: 'message',
      message: [{ id: 1, name: 'n', type: 'uint32' }]
    }
  ]);

  // 生成的 schema 可直接注册到 PbCodec 并 round-trip
  const codec = new Pb.PbCodec();
  codec.register(7, schemas.Chat);
  const bytes = codec.encoder({
    msgId: 7,
    data: {
      uid: 42,
      text: 'hi',
      tags: ['a', 'b'],
      pos: { x: 1.5, y: 2.5 },
      color: 1,
      nums: [1, 2],
      a: 'z',
      b: true,
      inner: { n: 9 }
    },
    seq: 5
  });
  const packet = codec.decoder(bytes);
  assert.equal(packet.msgId, 7);
  assert.equal(packet.seq, 5);
  assert.equal(packet.data.uid, 42);
  assert.equal(packet.data.text, 'hi');
  assert.deepEqual(packet.data.tags, ['a', 'b']);
  assert.deepEqual(packet.data.pos, { x: 1.5, y: 2.5 });
  assert.equal(packet.data.color, 1);
  assert.deepEqual(packet.data.nums, [1, 2]);
  assert.equal(packet.data.a, 'z');
  assert.equal(packet.data.b, true);
  assert.deepEqual(packet.data.inner, { n: 9 });

  // 生成的 TS 模块包含导出与字段
  const code = renderSchemaModule(schemas);
  assert.ok(code.includes('export const Schemas: Record<string, PbSchema>'));
  assert.ok(code.includes("name: 'uid', type: 'int64'"));

  // map 字段转 repeated 的 { key, value } 消息
  const mapSchemas = parseProto('message M { map<string, int32> m = 1; }');
  assert.deepEqual(mapSchemas.M, [
    {
      id: 1,
      name: 'm',
      type: 'message',
      repeated: true,
      message: [
        { id: 1, name: 'key', type: 'string' },
        { id: 2, name: 'value', type: 'int32' }
      ]
    }
  ]);
  const mapCodec = new Pb.PbCodec();
  mapCodec.register(8, mapSchemas.M);
  const mapPacket = mapCodec.decoder(
    mapCodec.encoder({
      msgId: 8,
      data: {
        m: [
          { key: 'a', value: 1 },
          { key: 'b', value: 2 }
        ]
      },
      seq: 1
    })
  );
  assert.deepEqual(mapPacket.data.m, [
    { key: 'a', value: 1 },
    { key: 'b', value: 2 }
  ]);

  // 带嵌套花括号的复杂 option 值（含括号内分号、嵌套数组与字符串）
  const optSchemas = parseProto(`
option (top.opt) = { a: 1; nested { b: [1, 2] } };
message Opt {
  option (msg.opt) = { x { y: "a;b" }; z: 2 };
  int32 v = 1 [(field.opt) = { k { m: 1 }, arr: [1, 2] }, deprecated = true];
  string s = 2;
}
`);
  assert.deepEqual(optSchemas.Opt, [
    { id: 1, name: 'v', type: 'int32' },
    { id: 2, name: 's', type: 'string' }
  ]);

  // 前导点限定类型名
  const dotSchemas = parseProto(
    'message Inner { int32 n = 1; } message Outer { .Inner inner = 1; }'
  );
  assert.deepEqual(dotSchemas.Outer, [
    {
      id: 1,
      name: 'inner',
      type: 'message',
      message: [{ id: 1, name: 'n', type: 'int32' }]
    }
  ]);

  // 顶层孤立 } 不会挂死
  assert.deepEqual(parseProto('}'), {});

  // 跨文件 import 与目录扫描
  const tmp = mkdtempSync(join(tmpdir(), 'hujo-proto-'));
  try {
    const srcDir = join(tmp, 'src');
    const outDir = join(tmp, 'out');
    mkdirSync(srcDir, { recursive: true });
    mkdirSync(join(srcDir, 'sub'), { recursive: true });
    writeFileSync(join(srcDir, 'pos.proto'), 'message Pos { float x = 1; float y = 2; }');
    writeFileSync(
      join(srcDir, 'chat.proto'),
      'import "pos.proto";\nmessage Chat { Pos pos = 1; string text = 2; }'
    );
    writeFileSync(join(srcDir, 'sub', 'nested.proto'), 'message Nested { bool ok = 1; }');
    writeFileSync(join(srcDir, 'a.proto'), 'import public "b.proto";\nmessage A { B b = 1; }');
    writeFileSync(join(srcDir, 'b.proto'), 'import "a.proto";\nmessage B { int32 n = 1; }');
    const chatPath = join(srcDir, 'chat.proto');
    const chatSchemas = parseProto(readFileSync(chatPath, 'utf8'), { file: chatPath });
    assert.deepEqual(Object.keys(chatSchemas), ['Chat']);
    assert.deepEqual(chatSchemas.Chat, [
      {
        id: 1,
        name: 'pos',
        type: 'message',
        message: [
          { id: 1, name: 'x', type: 'float' },
          { id: 2, name: 'y', type: 'float' }
        ]
      },
      { id: 2, name: 'text', type: 'string' }
    ]);

    // import public 与循环 import
    const aPath = join(srcDir, 'a.proto');
    const aSchemas = parseProto(readFileSync(aPath, 'utf8'), { file: aPath });
    assert.deepEqual(aSchemas.A, [
      {
        id: 1,
        name: 'b',
        type: 'message',
        message: [{ id: 1, name: 'n', type: 'int32' }]
      }
    ]);

    const results = convertDirectory(srcDir, outDir);
    assert.equal(results.length, 5);
    const outChat = readFileSync(join(outDir, 'chat.schemas.ts'), 'utf8');
    assert.ok(outChat.includes('export const Schemas'));
    assert.ok(outChat.includes("name: 'text', type: 'string'"));
    const outPos = readFileSync(join(outDir, 'pos.schemas.ts'), 'utf8');
    assert.ok(outPos.includes("name: 'x', type: 'float'"));
    const outNested = readFileSync(join(outDir, 'sub', 'nested.schemas.ts'), 'utf8');
    assert.ok(outNested.includes("name: 'ok', type: 'bool'"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // 循环引用仍报错
  assert.throws(() => parseProto('message A { B b = 1; } message B { A a = 1; }'));
}

async function main() {
  globalThis.WebSocket = MockWebSocket;
  try {
    const { Ws, Pb } = loadWs();
    await checkBasicAndHeartbeat(Ws);
    await checkReconnectInOnClose(Ws);
    await checkConnectAfterClose(Ws);
    await checkConnectCancelsReconnectTimer(Ws);
    await checkErrorFallback(Ws);
    await checkReconnectMax(Ws);
    await checkHeartbeatAlive(Ws);
    await checkConnectClearsHeartbeatTimeout(Ws);
    await checkSafeUrl(Ws);
    await checkCloseInOnReconnect(Ws);
    await checkOpenResetsAttempt(Ws);
    await checkPb(Ws, Pb);
    checkProto(Pb);
    console.log('ws check OK');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
