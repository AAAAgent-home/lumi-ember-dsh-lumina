// Explicit opt-in only. Copies the lab templates to a new private sandbox,
// boots the actual extracted DSH Web Host and repeats readback after restart.
// node test/dsh-fork-host.test.mjs --isolated-host
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createDshFork } from '../suite/dsh-fork.js';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const templates = fs.existsSync(join(src, 'tools/lab/environment.mjs')) ? src : resolve(src, '../../..');

async function experiment(ctx, root) {
  const result = { step: 'boot' };
  try {
    const fixture = JSON.parse(await readFile(join(root, 'seed.json'), 'utf8'));
    const source = fixture.results.find(row => row.n === 7).id;
    const sessionQuery = ctx.get('sessionQuery'), models = ctx.get('llm'), presets = ctx.get('agentPresets');
    models.registerAdapter(['lumina-c2-lab'], {
      providerInfo: id => ({ id, name: id }),
      providerRetryPolicy: () => undefined,
      listModels: async provider => ['alpha', 'beta'].map(id => ({ provider, id, name: id })),
      resolveModel: async (provider, id) => ({ provider, id, name: id }),
      prepareCall() { throw Error('Synthetic Host must never run model inference'); },
    });
    result.step = 'probe';
    result.services = Object.fromEntries(['agents', 'sessions', 'sessionController', 'sessionQuery', 'sessionPersistence',
      'llm', 'agentPresets', 'agentDefaultModel', 'worktrees', 'workingDirectory', 'workspaceRegistry']
      .map(key => [key, !!ctx.get(key)]));
    const obs = await sessionQuery.observeSession(source);
    try {
      const v = obs.projections?.values || {};
      result.projected = { source: obs.source, id: obs.header.id, version: obs.header.version,
        model: v.modelSelection, preset: v.agentPreset, workingDirectory: v.workingDirectory,
        running: v.running, seq: obs.cursor, persisted: obs.persistedEventCount };
    } finally { obs[Symbol.dispose](); }
    result.presets = (await presets.list()).map(p => [p.id, !p.broken]);
    result.models = await models.listModels('lumina-c2-lab');
    result.defaults = ctx.get('agentDefaultModel').currentSelection();
    const registry = ctx.get('workspaceRegistry'), store = ctx.get('sessionPersistence'), controller = ctx.get('sessionController');
    const sourceFor = async id => {
      const obs = await sessionQuery.observeSession(id);
      try {
        const values = obs.projections.values, route = values.modelSelection.next;
        return { id, model: route?.model, modelProvider: route?.provider, agentPreset: values.agentPreset,
          workingDirectory: values.workingDirectory, projectId: registry.list().find(ws => ws.accounts(id))?.id,
          archived: registry.archivedSessionIds.includes(id), running: ctx.get('agents').get(id)?.status === 'running' };
      } finally { obs[Symbol.dispose](); }
    };
    const api = createDshFork(ctx, { sourceFor });
    const read = async id => {
      const h = await store.open(id, 'read');
      try { return { events: (await h.read(0)).events, count: h.inheritedEventCount, header: h.header }; }
      finally { await h.close(); }
    };
    const checked = async (id, child) => {
      const actual = await sourceFor(child.sessionId), agent = (await controller.resolveAgent(child.sessionId)).agent;
      assert.equal(actual.model, child.model);
      assert.equal(actual.agentPreset, child.agentPreset);
      assert.equal(actual.workingDirectory, child.workingDirectory);
      assert.equal(actual.projectId, child.projectId);
      assert.equal(agent.model.current().model, child.model);
      assert.equal(presets.composedPreset(agent.ctx), child.agentPreset);
      const raw = await read(child.sessionId);
      assert.equal(raw.count, child.cutoffSeq + 1);
      assert.deepEqual(raw.events.slice(0, raw.count), (await read(id)).events.slice(0, raw.count));
      assert.equal(raw.events[raw.count].type, 'session/end-seed');
      assert.equal(raw.events.slice(raw.count).some(e => e.type === 'assistant/message' ||
        e.type === 'user/message' && e.data.source.kind === 'user'), false);
      assert.equal(raw.header.parentSession, undefined);
    };
    if (process.env.FORK_LAB_STEP === 'restart') {
      result.step = 'restart';
      result.reopened = [];
      const previous = JSON.parse(await readFile(join(root, 'experiment-create.json'), 'utf8'));
      for (const [name, { id, child }] of Object.entries(previous.forks)) {
        await checked(id, child);
        result.reopened.push({ name, id: child.sessionId });
      }
      assert.deepEqual(result.defaults, previous.defaults);
      result.step = 'done';
      return;
    }
    const initialSource = await read(source);
    result.step = 'options';
    const opts = await api.options(source);
    result.options = { messages: opts.messages.map(m => m.seq), gitAvailable: opts.gitAvailable, warnings: opts.warnings };
    assert.equal(opts.messages.length, 6);
    result.forks = {};
    async function create(name, id, request) {
      result.step = name;
      const child = await api.fork(id, request);
      result.forks[name] = { id, child };
      await checked(id, child);
      return child;
    }
    const cut = await create('inclusive-cut', source, { cutoffSeq: 5 });
    assert.equal(cut.inheritedEventCount, 6);
    assert.equal(cut.messageCount, 2);
    const preset = await create('preset-only', source, { agentPreset: 'chat' });
    assert.equal(preset.model, 'alpha');
    assert.equal(preset.agentPreset, 'chat');
    const changed = await create('model-only', source, { model: 'beta' });
    assert.equal(changed.model, 'beta');
    assert.equal(changed.agentPreset, 'standard');
    const other = await create('other-project', source, { targetProjectId: fixture.projects[1].id });
    assert.equal(other.workingDirectory, fixture.projects[1].path);
    assert.deepEqual(await read(source), initialSource);
    const switchModel = async (n, model) => {
      const id = fixture.results.find(row => row.n === n).id;
      const { agent } = await controller.resolveAgent(id);
      agent.model.select({ provider: 'lumina-c2-lab', model });
      await ctx.get('sessions').flush(agent.session);
      return id;
    };
    const justSelected = await switchModel(1, 'beta');
    const next = await create('just-switched', justSelected, { cutoffSeq: 3 });
    assert.equal(next.model, 'beta');
    const missing = await switchModel(2, 'unavailable');
    result.step = 'unavailable';
    const count = (await store.list()).length;
    await assert.rejects(api.fork(missing), { code: 'fork/model' });
    await assert.rejects(api.fork(source, { cutoffSeq: 1 }), { code: 'fork/cut' });
    await assert.rejects(api.fork(source, { agentPreset: 'missing-preset' }), { code: 'fork/preset' });
    await assert.rejects(api.fork(fixture.results.find(row => row.n === 3).id, { agentPreset: 'chat' }),
      { code: 'fork/preset-locked' });
    await assert.rejects(api.fork(source, { targetProjectId: 'removed-project' }), { code: 'fork/project' });
    assert.equal((await store.list()).length, count);
    result.unavailableZeroWrites = true;
    await create('explicit-replacement', missing, { provider: 'lumina-c2-lab', model: 'alpha' });
    const repository = fixture.results.find(row => row.n === 18).id;
    result.step = 'git-preview';
    const before = await sourceFor(repository);
    const preview = await api.gitPreview(repository);
    const tree = await create('git', repository, { git: { token: preview.token, untrackedSelected: ['选中.txt'] } });
    assert.equal(tree.git.sourceUnchanged, true);
    assert.equal(await readFile(join(tree.workingDirectory, 'notes.md'), 'utf8'), 'staged\nunstaged\n');
    assert.equal(await readFile(join(tree.workingDirectory, '选中.txt'), 'utf8'), '选中.txt\n');
    await assert.rejects(readFile(join(tree.workingDirectory, 'excluded.txt')), { code: 'ENOENT' });
    assert.deepEqual(before, await sourceFor(repository));
    assert.deepEqual(result.defaults, ctx.get('agentDefaultModel').currentSelection());
    assert.deepEqual(await read(source), initialSource);
    result.sourceAndDefaultsUnchanged = true;
    result.step = 'done';
  } catch (err) {
    result.error = [err.code, err.message, err.cause?.stack, String(err.stack).split('\n').slice(1, 6)];
  } finally {
    await writeFile(join(root, 'experiment-' + process.env.FORK_LAB_STEP + '.json'), JSON.stringify(result, null, 2));
  }
}

async function run() {
  const runtime = resolve(process.env.LUMINA_RUNTIME || join(templates, '.astra/runtime'));
  // DSH's Windows ACL sandbox requires WRITE_OWNER, which a project drive
  // granting only Modify lacks. Always allocate a brand-new isolated temp
  // child when requested. Do not change DSH permissions or grant ACLs here.
  const temporary = process.argv.includes('--owned-temp');
  const tempParent = fs.realpathSync.native(tmpdir());
  const scratch = temporary ? fs.mkdtempSync(join(tempParent, 'lmc2-')) : join(src, '.astra/c2');
  fs.mkdirSync(join(scratch, 'tools/lab'), { recursive: true });
  assert.equal(fs.realpathSync(scratch), scratch);
  fs.copyFileSync(join(src, 'package.json'), join(scratch, 'package.json'));
  for (const name of ['environment.mjs', 'fixture.mjs']) {
    fs.copyFileSync(join(templates, 'tools/lab', name), join(scratch, 'tools/lab', name));
  }
  process.env.LUMINA_RUNTIME = runtime;
  const { nm, setup } = await import(pathToFileURL(join(scratch, 'tools/lab/environment.mjs')));
  const box = setup('fork-' + Date.now().toString(36), 'web', src,
    { plugin: false, fixtures: true, worktrees: true, models: false });
  const entry = join(box.home, 'profiles/web/node_modules/@local/lumina-synthetic-lab/index.mjs');
  const original = fs.readFileSync(entry, 'utf8');
  const extended = original
    .replace("provider:'deepseek-official',model:'deepseek-flash'", "provider:'lumina-c2-lab',model:'alpha'")
    .replace("append('model/selection',ref);", "append('model/selection',ref); if(title==='编码手册')append('agent-preset/selected',{agentPreset:'standard'});")
    .replace("['workspaceRegistry','sessionPersistence','attachments']",
      "['workspaceRegistry','sessionPersistence','attachments','sessionController','agentPresets','worktrees']")
    .replace('seed(inner,root).catch', 'seed(inner,root).then(()=>experiment(inner,root)).catch');
  assert.ok(extended.includes('experiment(inner,root)'));
  fs.cpSync(join(src, 'suite'), join(dirname(entry), 'suite'), { recursive: true });
  fs.writeFileSync(entry, 'import {createDshFork} from "./suite/dsh-fork.js"; import assert from "node:assert/strict";\n' +
    extended + '\n' + experiment.toString());
  const clean = s => String(s).replace(/\x1b\[[0-9;]*m/g, '').replace(/https?:\/\/\S+/g, '<address>')
    .replace(/(token|cookie|authorization|secret|password)\s*[=:]\s*\S+/gi, '$1=<hidden>')
    .replaceAll(box.lab, '<lab>').replaceAll(runtime, '<runtime>')
    .replaceAll(box.lab.replaceAll('\\', '\\\\'), '<lab>').replaceAll(box.lab.replaceAll('\\', '/'), '<lab>');
  try { for (const step of ['create', 'restart']) {
    const env = { ...box.env, FORK_LAB_STEP: step };
    const child = spawn(process.execPath, [join(nm, 'dsh/lib/bin.js'), '--profile', 'web',
      '--no-open', '--host', '127.0.0.1', '--port', '35841'], { env, cwd: box.cwd, windowsHide: true, stdio: 'pipe' });
    let log = '';
    child.stdout.on('data', b => { log = (log + b).slice(-10000); });
    child.stderr.on('data', b => { log = (log + b).slice(-10000); });
    try {
      const result = join(box.lab, 'experiment-' + step + '.json');
      const fault = join(box.lab, 'seed-error.log');
      const deadline = Date.now() + 100_000;
      while (Date.now() < deadline && child.exitCode === null && !fs.existsSync(fault) && !fs.existsSync(result)) await wait(200);
      if (fs.existsSync(fault)) throw Error(clean(fs.readFileSync(fault)));
      if (!fs.existsSync(result)) throw Error('No Host result. ' + clean(log));
      const data = JSON.parse(fs.readFileSync(result));
      console.log(step, clean(JSON.stringify(data, null, 2)));
      assert.equal(data.step, 'done');
      assert.equal(data.error, undefined);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGTERM');
        await exit;
      }
    }
  } } finally { if (temporary) {
    assert.equal(fs.realpathSync.native(scratch), scratch);
    assert.equal(dirname(scratch), tempParent);
    assert.match(scratch.slice(tempParent.length + 1), /^lmc2-[a-zA-Z0-9]{6}$/);
    assert.equal(JSON.parse(fs.readFileSync(join(box.lab, 'isolation.json'))).root, box.lab);
    fs.rmSync(scratch, { recursive: true, maxRetries: 4 });
  } }
}

if (process.argv.includes('--isolated-host')) await run();
else {
  test('DSH 分叉拒绝未注册路径、任意参数和无服务工作树，不读取其他会话', async () => {
    let reads = 0;
    const api = createDshFork({}, { sourceFor: async () => { reads++; } });
    await assert.rejects(api.fork('../../x'), { code: 'fork/source' });
    await assert.rejects(api.fork('synthetic-id', { cwd: 'another-dir' }), { code: 'fork/request' });
    await assert.rejects(api.gitPreview('synthetic-id'), { code: 'worktree/unavailable' });
    assert.equal(reads, 0);
  });
  test('DSH 分叉在活动、状态不明、归档和归属不明时不创建新会话', async () => {
    const row = { id: 'synthetic-id', projectId: 'project', archived: false, running: true };
    let reads = 0;
    const api = createDshFork({
      sessionQuery: { observeSession() { reads++; } },
      workspaceRegistry: { get: id => id === 'project' ? { accounts: () => true } : undefined, archivedSessionIds: [] },
    }, { sourceFor: async () => row });
    await assert.rejects(api.fork(row.id), { code: 'fork/active' });
    row.running = null;
    await assert.rejects(api.fork(row.id), { code: 'fork/active' });
    row.running = false; row.archived = true;
    await assert.rejects(api.fork(row.id), { code: 'fork/archived' });
    row.archived = false; row.projectId = 'moved';
    await assert.rejects(api.fork(row.id), { code: 'fork/source' });
    assert.equal(reads, 0);
  });
}

