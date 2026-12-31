/**
 * Ws 结点自检（mock 全局 WebSocket）
 *
 * 编译 ws 结点到临时目录后运行断言，覆盖：地址拼接、编解码、心跳超时重连、
 * onClose 内重连、close 后立即 connect、重连等待中手动 connect、onerror 兜底、
 * 重连上限、心跳保活、connect 清理心跳超时、日志脱敏、onReconnect 内 close、onopen 重置重连计数。
 *
 * 用法：node scripts/check-ws.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  return require(join(outDir, 'knot/ws/ws.js')).Ws;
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
  assert.equal(MockWebSocket.instances.length, 1);

  const s1 = MockWebSocket.instances[0];
  assert.equal(ws.send('early'), false);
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

async function main() {
  globalThis.WebSocket = MockWebSocket;
  try {
    const Ws = loadWs();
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
    console.log('ws check OK');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
