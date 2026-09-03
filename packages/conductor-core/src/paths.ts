import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * The canonical form of a worktree path, for use as an identity.
 *
 * This is not tidiness. A worktree lease keyed on an uncanonicalised path lets
 * two writers into one worktree through two spellings of it — a Windows 8.3
 * short alias, a symlink, a relative segment — and the lease would report both
 * as holding different worktrees. The same class of mistake previously made the
 * host's data-directory containment guard fail open, so it is worth spending a
 * filesystem call to close it here.
 *
 * A path that does not exist cannot be resolved; the absolute form is the best
 * available answer and is returned unchanged. The native resolver is required,
 * because Node's JavaScript `realpath` walks symlinks but does not expand a
 * short name.
 */
export function canonicalWorktreePath(pathname: string): string {
  const absolute = path.resolve(pathname);
  let resolved = absolute;
  try {
    resolved = realpathSync.native(absolute);
  } catch {
    // Not yet created, or unreadable. Fall through to the resolved form.
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
