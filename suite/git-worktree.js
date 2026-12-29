// Real Git transfer for the owner-only DSH plugin endpoint. Callers provide
// an already-authorized Session lookup and DSH's checkout operation on a NEW
// fork. No browser payload can choose a local source, destination or branch.
import { randomUUID } from 'node:crypto';
import { join, isAbsolute, dirname, resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { atOrBelow, checkSignal, git, gitError, registeredCheckout, sameDirectory,
  statOrNull, text, readWorktrees } from './git-commands.js';
import { beforeCheckout, inspectBase, replayChanges, snapshot, statusOf } from './git-transfer.js';

function requireOptions(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw gitError('input', '请求含不支持的参数，目录与分支必须由宿主分配', 400);
  }
}

async function checkPool(pool, destination) {
  let parent = pool;
  while (true) {
    const entry = await statOrNull(parent);
    if (entry) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || !sameDirectory(await realpath(parent), parent)) {
        throw gitError('pool', '工作树根路径无法核实或经过链接');
      }
      break;
    }
    if (parent === dirname(parent)) throw gitError('pool', '工作树根不可用');
    parent = dirname(parent);
  }
  if (!sameDirectory(dirname(destination), pool) || await statOrNull(destination)) {
    throw gitError('exists', '计划的工作树目录已被占用或超出允许的根路径');
  }
}

async function checkTarget(plan, created, signal) {
  const { directory, workingDirectory, branch, baseCommit, commonDirectory } = plan;
  if (created?.path == null || created.branch !== branch || created.baseCommit !== baseCommit ||
      !sameDirectory(await realpath(created.repositoryRoot), workingDirectory) ||
      !sameDirectory(await realpath(created.path), directory) || !sameDirectory(await realpath(directory), directory)) {
    throw gitError('target', '宿主返回的检出路径、源仓库、分支或基准提交与预览不同');
  }
  const row = await registeredCheckout(workingDirectory, directory, signal);
  if (row.isMain || row.locked || row.branch !== branch || row.head !== baseCommit) {
    throw gitError('target', '无法确认新工作树的独立注册与起始提交');
  }
  const [top, common] = await Promise.all([
    git(directory, ['rev-parse', '--show-toplevel'], { signal }),
    git(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { signal }),
  ]);
  if (!sameDirectory(await realpath(text(top)), directory) ||
      !sameDirectory(await realpath(text(common)), commonDirectory)) {
    throw gitError('target', '目标目录不是源仓库的独立检出');
  }
}

async function describeFailure(err, plan, stage, created) {
  let directory = created?.path || plan.directory;
  let residualBranch;
  try {
    const rows = await readWorktrees(plan.workingDirectory);
    const row = rows.find(entry => entry.branch === plan.branch);
    if (row) directory = resolve(row.directory);
    const ref = text(await git(plan.workingDirectory,
      ['for-each-ref', '--format=%(refname)', 'refs/heads/' + plan.branch]));
    residualBranch = ref === 'refs/heads/' + plan.branch ? plan.branch : null;
  } catch { /* Unknown is not a claim that the branch no longer exists. */ }
  const hint = '。请核对目录 ' + directory + '；分支 ' + plan.branch +
    (residualBranch === null ? ' 未发现' : residualBranch ? ' 已保留' : ' 状态未知') + '。已停止，未自动清理或回退至源目录。';
  const error = gitError('incomplete', (err.message || String(err)) + hint, err.status || 409,
    { cause: err, stage, directory, branch: plan.branch, residualBranch, fallbackToMain: false, autoCleanedUserChanges: false });
  if (typeof err.code === 'string' && err.code.startsWith('worktree/')) error.code = err.code;
  return error;
}

export function createGitWorktreeService({ sourceFor, available, rootDirectory } = {}) {
  const plans = new Map();
  const busy = new Set();

  async function sourceDirectory(sessionId, signal) {
    checkSignal(signal);
    if (typeof available !== 'function' || (await available()) !== true || typeof sourceFor !== 'function') {
      throw gitError('unavailable', 'DSH 工作树服务未挂载或不可用', 503);
    }
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) {
      throw gitError('session', '必须指定有效的源会话', 400);
    }
    const session = await sourceFor(sessionId, signal);
    if (session?.id !== sessionId || session.running !== false || session.archived !== false ||
        session.blocker || typeof session.workingDirectory !== 'string' || !isAbsolute(session.workingDirectory)) {
      throw gitError('source', '源会话正在运行、已归档、权限不足或工作目录无法核实');
    }
    return await realpath(session.workingDirectory);
  }

  function poolFor(directory) {
    const pool = typeof rootDirectory === 'function' ? rootDirectory(directory)
      : rootDirectory ?? join(directory, '.agents', 'worktrees');
    if (typeof pool !== 'string' || !isAbsolute(pool) || atOrBelow(pool, directory)) {
      throw gitError('pool', '工作树池不能是源仓库或其上级目录');
    }
    return resolve(pool);
  }

  async function preview(sessionId, options = {}, { signal } = {}) {
    requireOptions(options, ['baseCommit']);
    const workingDirectory = await sourceDirectory(sessionId, signal);
    const pool = poolFor(workingDirectory);
    const branch = 'lumina-' + randomUUID().replaceAll('-', '').slice(0, 18);
    const directory = join(pool, branch);
    await checkPool(pool, directory);
    const source = await snapshot(workingDirectory, signal);
    const baseCommit = await inspectBase(source, options.baseCommit ?? 'HEAD', signal);
    if (source.untracked.some(name => atOrBelow(pool, join(workingDirectory, name)))) {
      throw gitError('pool', '工作树池含未忽略的源文件，无法安全创建独立检出');
    }
    const token = randomUUID(), expiresAt = Date.now() + 300_000;
    for (const [key, entry] of plans) if (entry.expiresAt <= Date.now()) plans.delete(key);
    while (plans.size >= 64) plans.delete(plans.keys().next().value);
    plans.set(token, { sessionId, signature: source.signature, expiresAt, directory, branch, workingDirectory,
      baseCommit, commonDirectory: source.commonDirectory, pool });
    return {
      sessionId, token, expiresAt, workingDirectory, headCommit: source.headCommit, baseCommit,
      sourceBranch: source.sourceBranch, directory, branch, staged: source.staged, unstaged: source.unstaged,
      untracked: source.untracked, includeStaged: true, includeUnstaged: true, untrackedSelected: [],
      warnings: baseCommit === source.headCommit ? [] : ['起始提交与当前 HEAD 不同，同一文件发生变化时将暂停带入'],
    };
  }

  async function create(sessionId, options, { signal, checkout, guard } = {}) {
    requireOptions(options, ['token', 'includeStaged', 'includeUnstaged', 'untrackedSelected']);
    const plan = plans.get(options.token);
    if (!plan || plan.sessionId !== sessionId || plan.expiresAt <= Date.now()) {
      throw gitError('preview', '预览无效或已过期，请重新查看文件范围');
    }
    plans.delete(options.token);
    if (typeof checkout !== 'function') throw gitError('unavailable', '缺少创建新分叉工作树的宿主接口', 503);
    if (busy.has(plan.commonDirectory)) throw gitError('busy', '同一仓库的工作树正在处理中，请稍后重新预览');
    busy.add(plan.commonDirectory);
    let stage = 'verify-source', created;
    const assertSource = async () => {
      const current = await sourceDirectory(sessionId, signal);
      if (!sameDirectory(plan.workingDirectory, current) || !sameDirectory(plan.pool, poolFor(current))) {
        throw gitError('stale', '源目录或宿主工作树池发生变化，请重新预览');
      }
    };
    const readSource = async () => {
      await assertSource();
      const latest = await snapshot(plan.workingDirectory, signal);
      if (plan.signature !== latest.signature) throw gitError('stale', '源仓库、文件或暂存区已发生变化，请重新预览');
      return latest;
    };
    const assertReady = async () => {
      await assertSource();
      if (guard) await guard(created, signal);
      await checkTarget(plan, created, signal);
      checkSignal(signal);
    };
    try {
      const { includeStaged = true, includeUnstaged = true, untrackedSelected = [] } = options;
      if (typeof includeStaged !== 'boolean' || typeof includeUnstaged !== 'boolean' ||
          !Array.isArray(untrackedSelected) || untrackedSelected.length > 4000 ||
          new Set(untrackedSelected).size !== untrackedSelected.length) {
        throw gitError('selection', '文件选择参数无效', 400);
      }
      const source = await readSource();
      const selection = {
        branch: plan.branch, baseCommit: plan.baseCommit, staged: includeStaged ? source.staged : [],
        unstaged: includeUnstaged ? source.unstaged : [], untracked: [...untrackedSelected],
      };
      await beforeCheckout(source, selection, signal);
      await checkPool(plan.pool, plan.directory);
      await assertSource();
      checkSignal(signal);
      stage = 'checkout';
      created = await checkout({ name: plan.branch, from: plan.baseCommit }, signal);
      stage = 'verify-checkout';
      await assertReady();
      const initial = await statusOf(plan.directory, signal);
      if (Object.values(initial).some(list => list.length !== 0)) throw gitError('dirty', '新检出已存在变更，拒绝覆盖');
      await readSource();
      stage = 'replay';
      const changes = await replayChanges(source, selection, plan.directory, signal, assertReady);
      stage = 'verify-result';
      await readSource();
      await assertReady();
      return { ok: true, directory: plan.directory, workingDirectory: plan.directory,
        branch: plan.branch, baseCommit: plan.baseCommit, sourceUnchanged: true, ...changes };
    } catch (err) {
      if (stage === 'verify-source') throw err;
      throw await describeFailure(err, plan, stage, created);
    } finally {
      busy.delete(plan.commonDirectory);
    }
  }

  return { preview, create };
}

