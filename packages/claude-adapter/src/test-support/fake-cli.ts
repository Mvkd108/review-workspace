import { Readable, PassThrough, type ReadableOptions } from 'node:stream';
import type { ChildProcess } from 'node:child_process';

/**
 * A scripted stand-in for the headless CLI the adapter spawns. The adapter only
 * reads stdout lines and stderr and calls `kill`, so this minimal child is
 * enough to exercise the whole wire path deterministically.
 */

function baseChild(stdout: Readable): ChildProcess {
  return {
    stdout,
    stderr: new PassThrough(),
    kill: () => stdout.push(null),
  } as unknown as ChildProcess;
}

/** A child that emits the given lines then stays open until killed. */
export function scriptedChild(lines: string[]): ChildProcess {
  const stdout = new Readable({ read() {} });
  for (const line of lines) stdout.push(`${line}\n`);
  return baseChild(stdout);
}

/** A child that stays open until killed — for cancellation tests. */
export function hangingChild(): ChildProcess {
  return baseChild(new Readable({ read() {} }));
}

export interface SpawnScript {
  /** Message text → scripted output lines. */
  replies: Record<string, string[]>;
  fallback?: string[];
}

/** A spawn function the adapter can be pointed at instead of the real CLI. */
export function spawnScript(script: SpawnScript) {
  return (_command: string, args: readonly string[]): ChildProcess => {
    // The message can be the prompt argument or the trailing positional;
    // match any argument that is a scripted reply key.
    const message = args.find((arg) => Object.hasOwn(script.replies, arg))
      ?? args[args.length - 1] ?? '';
    const lines = script.replies[message] ?? script.fallback ?? [];
    return lines.length === 0 ? hangingChild() : scriptedChild(lines);
  };
}
