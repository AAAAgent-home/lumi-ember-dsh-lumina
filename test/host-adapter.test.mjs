// 真实宿主适配层的离线测试：用合成临时目录验证解码/枚举/读取，不依赖日常 .dsh。
// 不从环境或用户目录推断数据源。所有用例各自创建、销毁夹具。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { decodeSessionFile, listSessionsFromHome, readSessionEvents, readWorkspaceIndex } from '../suite/host-adapter.js';

function makeSession(dir, sessionId, events) {
  const sessionDir = join(dir, 'sessions', '--tmp--', sessionId);
  mkdirSync(sessionDir, { recursive: true });
  const jsonl = events.map(e => JSON.stringify(e)).join('\n') + '\n';
  writeFileSync(join(sessionDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(jsonl, 'utf8')));
}

test('decodeSessionFile reads zstd JSONL and tolerates corrupt lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-adapter-'));
  try {
    const events = [
      { type: 'session', version: 4, id: 's1', createdAt: 1700000000000, cwd: 'D:\\x', agentPreset: 'standard' },
      { type: 'user/message', seq: 1, data: { content: [{ type: 'text', text: '你好' }] } },
      null,
    ];
    const path = join(dir, 's.jsonl.zstd');
    const jsonl = events.map(e => e === null ? 'not-json' : JSON.stringify(e)).join('\n');
    writeFileSync(path, zstdCompressSync(Buffer.from(jsonl, 'utf8')));
    const { events: got } = decodeSessionFile(path);
    assert.equal(got.length, 3);
    assert.equal(got[0].type, 'session');
    assert.equal(got[2], null); // 损坏行保留为 null，不崩溃
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('listSessionsFromHome enumerates and builds records from synthetic home', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-home-'));
  try {
    makeSession(dir, 'aaa', [
      { type: 'session', version: 4, id: 'aaa', createdAt: 1700000000000, cwd: 'D:\\proj', parentSession: 'p1', agentPreset: 'standard' },
      { type: 'model/selection', seq: 0, data: { model: 'm-real', provider: 'x' } },
      { type: 'user/message', seq: 1, data: { content: [{ type: 'text', text: '问题' }] } },
    ]);
    makeSession(dir, 'bbb', [
      { type: 'session', version: 4, id: 'bbb', createdAt: 1700000001000, cwd: 'D:\\proj2' },
      { type: 'assistant/message', seq: 1, data: { message: { role: 'assistant', content: [{ type: 'text', text: '回答' }] } } },
    ]);
    mkdirSync(join(dir, 'storages'), { recursive: true });
    writeFileSync(join(dir, 'storages', 'workspace.json'), JSON.stringify({
      global: { archivedSessionIds: ['bbb'] },
      tables: { workspaces: { w1: { title: 'proj' } } },
    }));
    const r = listSessionsFromHome(dir);
    assert.equal(r.scanned, 2);
    assert.equal(r.records.length, 2);
    const a = r.records.find(x => x.id === 'aaa');
    const b = r.records.find(x => x.id === 'bbb');
    assert.equal(a.workingDirectory, 'D:\\proj');
    assert.equal(a.forkedFrom, 'p1');
    assert.equal(a.model, 'm-real');
    assert.equal(a.agentPreset, 'standard');
    assert.equal(b.archived, true);
    assert.equal(a.archived, false);
    assert.equal(r.index.workspaceTitles.get('w1'), 'proj');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('readSessionEvents finds a session by id (read-only)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-read-'));
  try {
    makeSession(dir, 'ccc', [
      { type: 'session', version: 4, id: 'ccc', createdAt: 1700000000000, cwd: 'D:\\z' },
      { type: 'user/message', seq: 1, data: { content: [{ type: 'text', text: '可见消息' }] } },
    ]);
    const e = readSessionEvents(dir, 'ccc');
    assert.equal(e.found, true);
    assert.equal(e.messages.length, 1);
    assert.equal(e.messages[0].text, '可见消息');
    const miss = readSessionEvents(dir, 'nonexistent');
    assert.equal(miss.found, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('readWorkspaceIndex tolerates missing workspace.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-empty-'));
  try {
    const idx = readWorkspaceIndex(dir);
    assert.equal(idx.available, false);
    assert.equal(idx.archivedSessionIds.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('bounded scan reads only the supplied synthetic store', () => {
  const home = mkdtempSync(join(tmpdir(), 'lumina-scan-'));
  try {
    for (let n = 0; n < 10; n++) {
      const id = 'synthetic-' + n;
      makeSession(home, id, [{type:'session', version:4, id, createdAt:1700000000000+n, cwd:home}]);
    }
    const r = listSessionsFromHome(home, {limit:8});
    assert.equal(r.scanned, 8);
    assert.equal(r.records.length, 8);
    assert.ok(r.records.every(rec => rec.id.startsWith('synthetic-') && !rec.archived));
  } finally { rmSync(home, {recursive:true, force:true}); }
});

console.log('HOST_ADAPTER_TESTS_DONE');
