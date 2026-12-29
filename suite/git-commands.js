// Server only. No user-supplied shell commands or git arguments.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { parseWorktreeList } from './git-porcelain.js';

export function gitError(code, message, status = 409, extra = {}) {
  return Object.assign(new Error(message), { code: 'worktree/' + code, status, ...extra });
}

export function checkSignal(signal) {
  if (signal?.aborted) throw gitError('cancelled', '创建已中断，未自动删除已产生的文件或分支');
}

export async function git(cwd, args, { input, signal, allowOne = false, timeout = 60_000 } = {}) {
  checkSignal(signal);
  // A host started from a Git hook may inherit an unrelated work tree/index.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/i.test(key)));
  // Preserve the host's isolated config boundary and line-ending policy.
  // Dropping GIT_CONFIG_NOSYSTEM on Windows silently enables global CRLF
  // conversion even when the source was initialized with it disabled.
  if (process.env.GIT_CONFIG_GLOBAL === 'NUL' || isAbsolute(process.env.GIT_CONFIG_GLOBAL || '')) {
    env.GIT_CONFIG_GLOBAL = process.env.GIT_CONFIG_GLOBAL;
  }
  if (process.env.GIT_CONFIG_NOSYSTEM === '1') env.GIT_CONFIG_NOSYSTEM = '1';
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LITERAL_PATHSPECS: '1',
    GIT_ALLOW_PROTOCOL: '', GIT_LFS_SKIP_SMUDGE: '1', LC_ALL: 'C' });
  // check-ignore takes literal NUL-separated paths on stdin and explicitly
  // refuses pathspec magic, including GIT_LITERAL_PATHSPECS itself.
  if (args[0] === 'check-ignore') delete env.GIT_LITERAL_PATHSPECS;
  // Match the DSH checkout policy: never invoke configured content filters
  // while inspecting the original files or applying data in a new checkout.
  if (['status', 'diff', 'apply', 'worktree'].includes(args[0])) {
    const keys = fields(await git(cwd, ['config', '--null', '--name-only', '--get-regexp', '^filter\\.'],
      { signal, allowOne: true }));
    const prefixes = new Set(keys.filter(name => /\.(clean|smudge|process|required)$/.test(name))
      .map(name => name.slice(0, name.lastIndexOf('.'))));
    let i = 0;
    for (const prefix of prefixes) {
      for (const kind of ['clean', 'smudge', 'process', 'required']) {
        env['GIT_CONFIG_KEY_' + i] = prefix + '.' + kind;
        env['GIT_CONFIG_VALUE_' + i++] = kind === 'required' ? 'false' : '';
      }
    }
    env.GIT_CONFIG_COUNT = String(i);
  }
  const options = { cwd, env, shell: false, windowsHide: true, encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024, timeout, signal };
  const config = ['--no-pager', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
    '-c', 'submodule.recurse=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
    '-c', 'core.quotePath=false', '-c', 'diff.relative=false'];
  return new Promise((resolve, reject) => {
    const child = execFile('git', [...config, ...args], options, (err, stdout, stderr) => {
      if (signal?.aborted) {
        reject(gitError('cancelled', '操作已中断，请检查保留的目录和分支'));
      } else if (!err || (allowOne && err.code === 1)) {
        resolve(stdout);
      } else {
        const message = String(stderr || '').trim().slice(0, 700) || err.code || err.name;
        reject(gitError('git', 'Git ' + args[0] + ' 失败：' + message));
      }
    });
    // Git can reject a patch without consuming the entire pipe. execFile
    // reports its actual error and stderr in the completion callback.
    child.stdin?.on('error', err => { if (err.code !== 'EPIPE') reject(err); });
    child.stdin?.end(input);
  });
}

export function text(bytes) {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r?\n$/, '');
}
export function fields(bytes) {
  if (!bytes.length) return [];
  const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!s.endsWith('\0')) throw gitError('truncated', 'Git 清单不完整');
  return s.slice(0, -1).split('\0');
}

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const sameDirectory = (a, b) => relative(a, b) === '';
export function atOrBelow(root, candidate) {
  const rel = relative(root, candidate);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

export async function statOrNull(path, options) {
  try { return await lstat(path, options); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function readWorktrees(cwd, signal) {
  return parseWorktreeList(await git(cwd, ['worktree', 'list', '--porcelain', '-z'], { signal }));
}

// Resolve every path before comparing. A stale secondary checkout can be
// absent; it must not be mistaken for the selected entry.
export async function registeredCheckout(cwd, expected, signal) {
  const matches = [];
  for (const row of await readWorktrees(cwd, signal)) {
    if (row.bare || row.prunable) continue;
    let actual;
    try { actual = await realpath(row.directory); }
    catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    if (sameDirectory(expected, actual)) matches.push(row);
  }
  if (matches.length !== 1) throw gitError('registration', '无法唯一确认工作树注册路径');
  return matches[0];
}

