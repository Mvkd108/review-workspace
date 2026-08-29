import { readFile } from 'node:fs/promises';
import type { AgentLabel, AgentSummary } from '@review-workspace/schema';

/**
 * Summarises what an agent is working on, using a model on the operator's own
 * machine.
 *
 * This is the only part of the workspace that reads transcript *messages* rather
 * than turn boundaries, so three rules hold it in place:
 *
 * 1. It is off unless explicitly enabled. The default workspace still reads no
 *    message content at all.
 * 2. The endpoint must be loopback. Transcripts can contain whatever an operator
 *    pasted into a chat, and this feature exists precisely because a local model
 *    keeps that on the machine; a remote endpoint would defeat the point, so it
 *    is refused rather than trusted.
 * 3. It never blocks a snapshot. Summarising is slow relative to Git inspection,
 *    so it runs behind the workspace and its results appear in a later snapshot.
 *
 * A summary is advisory in the same way agent state is: it reports what an agent
 * said it was doing, and never feeds merge readiness.
 */

/** Enough turns to say what the work is, without shipping the whole session. */
const EXCERPT_TURNS = 8;
const USER_CHARS = 600;
const AGENT_CHARS = 400;
const REQUEST_TIMEOUT_MS = 120_000;
/** One at a time: a local model saturates the machine, and latency is not the point. */
const CONCURRENCY = 1;

export interface SummaryOptions {
  endpoint: string;
  model: string;
}

export function isLoopbackEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1';
  } catch {
    return false;
  }
}

interface Turn { role: 'user' | 'agent'; text: string }

function truncate(value: unknown, limit: number): string {
  const text = typeof value === 'string' ? value : '';
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function firstText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
      return truncate((block as { text?: unknown }).text, USER_CHARS);
    }
  }
  return '';
}

/** Pulls the conversational turns out of either transcript format. */
export function extractTurns(jsonl: string, agentLabel: AgentLabel): Turn[] {
  const turns: Turn[] = [];
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue; // A partially flushed line while the agent is writing.
    }

    if (agentLabel === 'codex') {
      const payload = entry.payload as { type?: string; message?: unknown } | undefined;
      if (payload?.type === 'user_message') turns.push({ role: 'user', text: truncate(payload.message, USER_CHARS) });
      if (payload?.type === 'agent_message') turns.push({ role: 'agent', text: truncate(payload.message, AGENT_CHARS) });
      continue;
    }

    const message = entry.message as { role?: string; content?: unknown } | undefined;
    if (entry.type === 'user' && message?.role === 'user') {
      const text = firstText(message.content);
      // Tool results arrive as user entries too; they are not what was asked for.
      if (text && !text.startsWith('<')) turns.push({ role: 'user', text });
    }
    if (entry.type === 'assistant' && message?.role === 'assistant') {
      const text = firstText(message.content);
      if (text) turns.push({ role: 'agent', text: truncate(text, AGENT_CHARS) });
    }
  }
  return turns.filter((turn) => turn.text.trim().length > 0);
}

export function buildPrompt(turns: readonly Turn[]): string {
  const excerpt = turns
    .slice(-EXCERPT_TURNS)
    .map((turn) => `${turn.role === 'user' ? 'USER' : 'AGENT'}: ${turn.text}`)
    .join('\n');
  return [
    "Below is an excerpt of a coding agent's session.",
    'In ONE sentence of at most 15 words, say what feature or task the agent is working on.',
    'State only what the excerpt shows. Do not speculate. No preamble.',
    '',
    excerpt,
    '',
    'One sentence:',
  ].join('\n');
}

/** Models like to editorialise; a rendered row has space for one clean sentence. */
export function tidy(raw: string): string {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim().split('\n').filter(Boolean)[0] ?? '';
  const stripped = text.replace(/^(summary|one sentence)\s*[:\-]\s*/i, '').replace(/^["']|["']$/g, '').trim();
  return stripped.length > 160 ? `${stripped.slice(0, 159)}…` : stripped;
}

interface CacheEntry { mtimeMs: number; summary: AgentSummary }

export class AgentSummarizer {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Set<string>();
  private queue: (() => Promise<void>)[] = [];
  private running = 0;
  private available: boolean | undefined;

  constructor(private readonly options: SummaryOptions, private readonly onUpdated: () => void | Promise<void>) {
    if (!isLoopbackEndpoint(options.endpoint)) {
      throw new Error(`Summary endpoint must be loopback so transcript content stays on this machine: ${options.endpoint}`);
    }
  }

  /** The summary already computed for this transcript, if its content is unchanged. */
  get(transcriptPath: string, mtimeMs: number): AgentSummary | undefined {
    const cached = this.cache.get(transcriptPath);
    return cached && cached.mtimeMs === mtimeMs ? cached.summary : undefined;
  }

  /** Queues a summary when one is missing or stale. Returns immediately. */
  request(transcriptPath: string, mtimeMs: number, agentLabel: AgentLabel): void {
    if (this.available === false) return;
    if (this.get(transcriptPath, mtimeMs) || this.pending.has(transcriptPath)) return;
    this.pending.add(transcriptPath);
    this.queue.push(async () => {
      try {
        const summary = await this.summarize(transcriptPath, agentLabel);
        if (summary) {
          this.cache.set(transcriptPath, { mtimeMs, summary });
          // Isolated deliberately. This runs from the queue rather than a
          // request or timer, so anything the callback throws — or any promise
          // it starts and abandons — would otherwise terminate the process
          // under Node's default unhandled-rejection policy. A summary is
          // advisory; it must never be able to take the daemon down.
          try {
            await this.onUpdated();
          } catch (error) {
            process.stderr.write(`Summary published but the workspace refresh failed: ${error instanceof Error ? error.message : String(error)}\n`);
          }
        }
      } finally {
        this.pending.delete(transcriptPath);
      }
    });
    this.drain();
  }

  private drain(): void {
    while (this.running < CONCURRENCY && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.running += 1;
      void job()
        .catch(() => { /* a failed summary is simply absent */ })
        .finally(() => { this.running -= 1; this.drain(); });
    }
  }

  private async summarize(transcriptPath: string, agentLabel: AgentLabel): Promise<AgentSummary | undefined> {
    const turns = extractTurns(await readFile(transcriptPath, 'utf8'), agentLabel);
    if (turns.length === 0) return undefined;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(new URL('/api/generate', this.options.endpoint), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.options.model,
          stream: false,
          think: false,
          options: { temperature: 0, num_predict: 60 },
          prompt: buildPrompt(turns),
        }),
      });
      if (!response.ok) {
        this.available = false;
        return undefined;
      }
      this.available = true;
      const body = await response.json() as { response?: unknown };
      const text = tidy(typeof body.response === 'string' ? body.response : '');
      return text ? { text, model: this.options.model, generatedAt: new Date().toISOString() } : undefined;
    } catch {
      // No local model running, or it stopped answering. Summaries stay absent
      // rather than the workspace guessing or failing.
      this.available = false;
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Drops the "unavailable" latch so a model started later is picked up. */
  retryAvailability(): void {
    this.available = undefined;
  }
}
