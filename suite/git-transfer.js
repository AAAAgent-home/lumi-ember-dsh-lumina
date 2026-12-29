// Git's index patch is replayed before its working-copy patch. A file with
// both edits keeps two different versions. No stash, reset or source writes.
import { constants } from 'node:fs';
import { lstat, open, mkdir, realpath } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { atOrBelow, checkSignal, fields, git, gitError, hash, sameDirectory, statOrNull, text } from './git-commands.js';

const MAX_ENTRIES = 4000;
const MAX_SELECTED_BYTES = 128 * 1024 * 1024;

function safeParts(name) {
  const parts = name.split('/');
  if (isAbsolute(name) || /[\0\\:]/.test(name) ||
    parts.some(part => !part || /^\.\.?$/.test(part) || /[. ]$/.test(part) || /^(\.git|git~\d+)$/i.test(part))) {
    throw gitError('path', '文件路径越界或无法可靠解析，已停止：' + name);
  }
  return parts;
}

// No linked, nested-repo or redirected parent may be followed. A path here
// must come from Git's NUL-delimited inventory, never directly from the UI.
async function filePath(root, name, makeParents = false) {
  const parts = safeParts(name);
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor = join(cursor, part);
    let entry = await statOrNull(cursor);
    if (!entry && makeParents) {
      await mkdir(cursor);
      entry = await lstat(cursor);
    }
    if (!entry?.isDirectory() || entry.isSymbolicLink() ||
        !sameDirectory(cursor, await realpath(cursor)) || await statOrNull(join(cursor, '.git'))) {
      throw gitError('path', '不能通过链接或嵌套仓库复制文件：' + name);
    }
  }
  const file = join(cursor, parts.at(-1));
  if (!atOrBelow(root, file)) throw gitError('path', '文件不在检出目录内');
  return file;
}

function stamp(entry) {
  // The native Windows DSH sandbox installs its workspace ACL at checkout.
  // That changes NTFS ChangeTime even on files whose data and LastWriteTime
  // remain untouched. Use file identity and creation time on Windows.
  const identityTime = process.platform === 'win32' ? entry.birthtimeNs : entry.ctimeNs;
  return [entry.dev, entry.ino, entry.size, entry.mtimeNs, identityTime, entry.mode].join(':');
}

function assertFile(name, entry) {
  if (!entry.isFile() || entry.isSymbolicLink() || Number(entry.nlink) !== 1) {
    throw gitError('special-file', '拒绝复制链接、设备、硬链接或嵌套仓库：' + name);
  }
}

export async function statusOf(directory, signal) {
  const raw = await git(directory, ['status', '--porcelain=v1', '-z', '--no-renames',
    '--untracked-files=all', '--ignore-submodules=none'], { signal });
  const staged = [], unstaged = [], untracked = [];
  const rows = fields(raw);
  if (rows.length > MAX_ENTRIES) throw gitError('entries', '改动超过 4000 项，请先缩小变更范围');
  for (const row of rows) {
    const xy = row.slice(0, 2), name = row.slice(3);
    if (xy === '??') {
      untracked.push(name);
      continue;
    }
    if (!/^[ MAD][ MAD]$/.test(xy) || ['DD', 'AA'].includes(xy) || row[2] !== ' ') {
      throw gitError('unsupported', '无法安全带入冲突、类型变化或特殊记录：' + name);
    }
    safeParts(name);
    if (row[0] !== ' ') staged.push(name);
    if (row[1] !== ' ') unstaged.push(name);
  }
  return { staged, unstaged, untracked };
}

const diffOptions = ['--binary', '--no-textconv', '--no-ext-diff', '--no-renames',
  '--no-color', '--full-index', '--src-prefix=a/', '--dst-prefix=b/', '--submodule=short'];

export async function snapshot(directory, signal) {
  const run = args => git(directory, args, { signal });
  const [top, head, ref, common, index] = await Promise.all([
    run(['rev-parse', '--show-toplevel']),
    run(['rev-parse', '--verify', 'HEAD^{commit}']),
    git(directory, ['symbolic-ref', '--quiet', 'HEAD'], { signal, allowOne: true }),
    run(['rev-parse', '--path-format=absolute', '--git-common-dir']),
    run(['ls-files', '--stage', '-z']),
  ]);
  if (!sameDirectory(await realpath(text(top)), directory)) {
    throw gitError('source', '请先将会话工作目录切到注册仓库根目录');
  }
  const tracked = fields(index);
  if (tracked.some(row => /^(120000|160000) /.test(row) || !/^\d+ [0-9a-f]+ 0\t/.test(row))) {
    throw gitError('submodule', '仓库含子模块、符号链接或未合并记录，无法保证迁移一致性');
  }
  const [changes, stagedPatch, unstagedPatch] = await Promise.all([
    statusOf(directory, signal),
    run(['diff', ...diffOptions, '--cached', 'HEAD', '--']),
    run(['diff', ...diffOptions, '--']),
  ]);
  const identities = new Map();
  for (const name of changes.untracked) {
    checkSignal(signal);
    const stat = await lstat(await filePath(directory, name), { bigint: true });
    assertFile(name, stat);
    identities.set(name, stamp(stat));
  }
  const headCommit = text(head), sourceBranch = text(ref).replace(/^refs\/heads\//, '') || null;
  const commonDirectory = await realpath(text(common));
  const signature = hash(JSON.stringify([directory, commonDirectory, headCommit, sourceBranch,
    changes, hash(index), hash(stagedPatch), hash(unstagedPatch), [...identities]]));
  return { directory, commonDirectory, sourceBranch, headCommit, ...changes, signature,
    stagedPatch, unstagedPatch, identities };
}

export async function inspectBase(source, ref, signal) {
  if (typeof ref !== 'string' || (ref !== 'HEAD' && !/^[0-9a-f]{7,64}$/i.test(ref))) {
    throw gitError('base', '起始提交仅支持 HEAD 或本地提交哈希', 400);
  }
  const resolved = ref === 'HEAD' ? source.headCommit :
    text(await git(source.directory, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], { signal }));
  const list = fields(await git(source.directory, ['ls-tree', '-r', '-z', resolved], { signal }));
  if (list.some(line => /^(120000|160000) /.test(line))) throw gitError('submodule', '目标提交含子模块或符号链接，无法保证迁移一致性');
  return resolved;
}

export async function beforeCheckout(source, selection, signal) {
  const { baseCommit, staged, unstaged, untracked } = selection;
  if (baseCommit !== source.headCommit) {
    const changed = fields(await git(source.directory, ['diff', '--no-ext-diff', '--no-renames', '--name-only',
      '-z', source.headCommit, baseCommit, '--'], { signal }));
    const paths = new Set([...staged, ...unstaged, ...untracked]);
    const affected = changed.filter(name => paths.has(name));
    if (affected.length) throw gitError('conflict', '起始提交与源变更冲突：' + affected.slice(0, 8).join('、'));
  }
  let total = 0;
  for (const file of untracked) {
    if (typeof file !== 'string' || !source.identities.has(file)) {
      throw gitError('selection', '勾选项不在本次预览的未跟踪文件内', 400);
    }
    total += (await lstat(await filePath(source.directory, file))).size;
  }
  if (total > MAX_SELECTED_BYTES) throw gitError('size', '勾选的未跟踪文件合计超过 128 MiB，未创建工作树');
}

async function transferFile(source, destination, name, signal) {
  const input = await filePath(source.directory, name);
  const output = await filePath(destination, name, true);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0);
  const src = await open(input, flags);
  try {
    const before = await src.stat({ bigint: true });
    assertFile(name, before);
    if (stamp(before) !== source.identities.get(name)) throw gitError('stale', '未跟踪文件已变化：' + name);
    const data = await src.readFile({ signal });
    if (stamp(await src.stat({ bigint: true })) !== stamp(before)) throw gitError('stale', '读取时文件已变化：' + name);
    checkSignal(signal);
    const dest = await open(output, 'wx+', Number(before.mode) & 0o777);
    try {
      await dest.writeFile(data, { signal });
      await dest.sync();
    } finally { await dest.close(); }
    const verify = await open(output, flags);
    try {
      if (!(await verify.readFile({ signal })).equals(data)) throw gitError('copy', '文件内容核对失败：' + name);
    } finally { await verify.close(); }
  } finally { await src.close(); }
}

function sameSet(a, b) {
  const expected = new Set(a);
  return a.length === b.length && b.every(name => expected.has(name));
}

export async function replayChanges(source, selection, directory, signal, assertReady) {
  for (const kind of ['staged', 'unstaged']) {
    if (!selection[kind].length) continue;
    const patch = source[kind + 'Patch'];
    if (!patch.length) throw gitError('empty-patch', 'Git 无法导出完整的变更，请检查暂存区');
    const args = ['apply', '--binary', '--whitespace=nowarn', ...(kind === 'staged' ? ['--index'] : [])];
    await git(directory, [...args, '--check', '-'], { input: patch, signal });
    await assertReady();
    await git(directory, [...args, '-'], { input: patch, signal });
  }
  // Evaluate ignores AFTER both patches, since either can modify .gitignore.
  if (selection.untracked.length) {
    const ignored = fields(await git(directory, ['check-ignore', '--no-index', '--stdin', '-z'], {
      input: Buffer.from(selection.untracked.join('\0') + '\0'), allowOne: true, signal }));
    if (ignored.length) throw gitError('ignored', '目标忽略规则已变化，未复制：' + ignored.slice(0, 8).join('、'));
    await assertReady();
    for (const name of selection.untracked) {
      checkSignal(signal);
      await transferFile(source, directory, name, signal);
    }
  }
  const target = await snapshot(directory, signal);
  if (target.headCommit !== selection.baseCommit || target.sourceBranch !== selection.branch ||
      !sameDirectory(target.commonDirectory, source.commonDirectory)) {
    throw gitError('target-changed', '目标注册、分支或起始提交发生变化');
  }
  for (const key of ['staged', 'unstaged', 'untracked']) {
    if (!sameSet(selection[key], target[key])) throw gitError('verify', '目标变更清单不匹配：' + key);
    if (key !== 'untracked' && selection[key].length &&
        !source[key + 'Patch'].equals(target[key + 'Patch'])) {
      throw gitError('verify', '目标补丁内容不匹配：' + key);
    }
  }
  return { staged: target.staged, unstaged: target.unstaged, untracked: target.untracked };
}

