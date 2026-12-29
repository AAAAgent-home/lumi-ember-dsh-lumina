// --porcelain -z is NUL-delimited, including when Git prints a Windows long
// path for the 8.3 alias supplied to "worktree add". Compare actual entries.
import { realpathSync } from 'node:fs';
import { normalize } from 'node:path';

export function realGitPath(directory) {
  const name = normalize(realpathSync.native(directory));
  return process.platform === 'win32' ? name.toLowerCase() : name;
}

export function parseWorktreeList(bytes) {
  const text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!text) return [];
  if (!text.endsWith('\0\0')) throw new Error('Git 工作树清单被截断，无法确认目录');
  return text.slice(0, -2).split('\0\0').map((record, index) => {
    const [path, ...fields] = record.split('\0');
    if (!path.startsWith('worktree ') || path.length <= 9) throw new Error('无法识别 Git 工作树路径');
    const entry = { directory: path.slice(9), isMain: index === 0 };
    for (const field of fields) {
      const [key, ...value] = field.split(' ');
      if (key === 'HEAD') entry.head = value.join(' ');
      else if (key === 'branch') entry.branch = value.join(' ').replace(/^refs\/heads\//, '');
      else if (['detached', 'bare', 'locked', 'prunable'].includes(key)) entry[key] = true;
    }
    return entry;
  });
}
