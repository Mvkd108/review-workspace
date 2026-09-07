import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApprovalKind, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { ConductorService } from './conductor-service.js';
import type { FrameworkBody } from '@review-workspace/conductor-core';
/**
 * The conductor's HTTP surface, mounted under `/api/v1/conductor`.
 *
 * Kept in its own module and returning `false` for anything it does not own, so
 * the review routes are untouched and a host built without a conductor simply
 * never calls this.
 *
 * These routes report the policy engine's decisions; they do not make them. A
 * request cannot approve its own side effects, because the executor re-derives
 * what a plan requires regardless of what was posted here.
 */

type Json = (response: ServerResponse, status: number, value: unknown) => void;
type ReadJson = <T>(request: IncomingMessage) => Promise<T>;

export interface ConductorRouteDeps {
  conductor: ConductorService;
  json: Json;
  readJson: ReadJson;
  noContent: (response: ServerResponse) => void;
}

export async function handleConductorRoute(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  deps: ConductorRouteDeps,
): Promise<boolean> {
  const { conductor, json, readJson, noContent } = deps;
  if (!pathname.startsWith('/api/v1/conductor')) return false;
  const method = request.method ?? 'GET';

  if (method === 'GET' && pathname === '/api/v1/conductor/agents') {
    json(response, 200, conductor.agents());
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/conductor/agents') {
    const agent = await readJson<Parameters<ConductorService['store']['upsertAgent']>[0]>(request);
    conductor.store.upsertAgent(agent);
    json(response, 201, agent);
    return true;
  }

  const agentMatch = pathname.match(/^\/api\/v1\/conductor\/agents\/([^/]+)$/);
  if (method === 'DELETE' && agentMatch) {
    const removed = conductor.store.removeAgent(decodeURIComponent(agentMatch[1] ?? ''));
    removed ? noContent(response) : json(response, 404, { error: 'No such agent.' });
    return true;
  }

  /** Which agents can be driven, and why one cannot. Read before approving. */
  if (method === 'GET' && pathname === '/api/v1/conductor/diagnostics') {
    json(response, 200, conductor.diagnostics());
    return true;
  }

  if (method === 'GET' && pathname === '/api/v1/conductor/frameworks') {
    json(response, 200, conductor.frameworks());
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/conductor/frameworks') {
    const input = await readJson<{ id: string; name?: string; body: FrameworkBody }>(request);
    // Always a new version; the store refuses to rewrite one.
    json(response, 201, conductor.createFramework(input.id, input.body, input.name));
    return true;
  }

  /**
   * Renders what a command would do. No vendor call happens here, so the
   * operator reads the exact targets, prompts, and approvals before anything is
   * sent to an agent.
   */
  if (method === 'POST' && pathname === '/api/v1/conductor/preview') {
    const input = await readJson<{ frameworkId: string; command: string; version?: number }>(request);
    json(response, 200, conductor.preview(input.frameworkId, input.command, input.version));
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/conductor/runs') {
    const input = await readJson<{ plan: TypedActionPlan; approvals?: ApprovalKind[] }>(request);
    const result = await conductor.start(input.plan, input.approvals ?? []);
    // 422 rather than 400: the request was well formed, the plan was not
    // admissible or not approved, and the body says which.
    json(response, result.accepted ? 202 : 422, result);
    return true;
  }

  if (method === 'GET' && pathname === '/api/v1/conductor/runs') {
    json(response, 200, conductor.runs());
    return true;
  }

  /** What a restart found, so the interface can ask about ambiguous steps. */
  /** The controller's validated plan for an operator request, before any dispatch. */
  if (method === 'POST' && pathname === '/api/v1/conductor/plan') {
    const input = await readJson<{ request: string; worktrees?: string[] }>(request);
    json(response, 200, conductor.planFromRequest(input.request, input.worktrees ?? []));
    return true;
  }

  /** Interprets and starts a run from a request in one step (approved via the plan). */
  if (method === 'POST' && pathname === '/api/v1/conductor/runs/from-request') {
    const input = await readJson<{ request: string; worktrees?: string[]; approvals?: ApprovalKind[] }>(request);
    const result = await conductor.startFromRequest(input.request, input.worktrees ?? [], input.approvals ?? []);
    json(response, result.accepted ? 202 : 422, result);
    return true;
  }

  /** The operator's final human acceptance; never pre-approvable. */
  const acceptMatch = pathname.match(/^\/api\/v1\/conductor\/runs\/([^/]+)\/accept$/);
  if (method === 'POST' && acceptMatch) {
    const result = conductor.accept(decodeURIComponent(acceptMatch[1] ?? ''));
    json(response, result.accepted ? 200 : 409, result);
    return true;
  }

  /** A failed review finding becomes an explicit correction run on the same worktree. */
  if (method === 'POST' && pathname === '/api/v1/conductor/runs/correct') {
    const input = await readJson<{
      parentRunId: string;
      worktreePath: string;
      summary: string;
      targetAgentId?: string;
      approvals?: ApprovalKind[];
    }>(request);
    const result = await conductor.createCorrection(input);
    json(response, result.accepted ? 202 : 422, result);
    return true;
  }

  /** Drive-to-Verify linkage: which run/session produced each Verify work unit. */
  if (method === 'GET' && pathname === '/api/v1/conductor/linkage') {
    json(response, 200, conductor.linkages());
    return true;
  }

  /** Connected providers, health, and dynamically discovered models. */
  if (method === 'GET' && pathname === '/api/v1/conductor/providers') {
    json(response, 200, await conductor.providers());
    return true;
  }

  if (method === 'GET' && pathname === '/api/v1/conductor/recovery') {
    json(response, 200, conductor.recover());
    return true;
  }

  /** Answers the question a blocked run is waiting on, and continues it. */
  const answerMatch = pathname.match(/^\/api\/v1\/conductor\/runs\/([^/]+)\/answer$/);
  if (method === 'POST' && answerMatch) {
    const input = await readJson<{ stepId: string; text: string; approvals?: ApprovalKind[] }>(request);
    const result = await conductor.answer(
      decodeURIComponent(answerMatch[1] ?? ''), input.stepId, input.text, input.approvals ?? [],
    );
    json(response, result.accepted ? 202 : 409, result);
    return true;
  }

  const cancelMatch = pathname.match(/^\/api\/v1\/conductor\/runs\/([^/]+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    const cancelled = conductor.cancel(decodeURIComponent(cancelMatch[1] ?? ''));
    json(response, cancelled ? 202 : 409, { cancelled, reason: cancelled ? undefined : 'That run is not currently executing.' });
    return true;
  }

  const runMatch = pathname.match(/^\/api\/v1\/conductor\/runs\/([^/]+)$/);
  if (method === 'GET' && runMatch) {
    const progress = conductor.run(decodeURIComponent(runMatch[1] ?? ''));
    progress === undefined ? json(response, 404, { error: 'No such run.' }) : json(response, 200, progress);
    return true;
  }

  if (method === 'GET' && pathname === '/api/v1/conductor/events') {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const unsubscribe = conductor.subscribe((event) => {
      response.write(`event: ${event.type}\nid: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 20_000);
    heartbeat.unref();
    request.once('close', () => { clearInterval(heartbeat); unsubscribe(); });
    return true;
  }

  json(response, 404, { error: 'Not found.' });
  return true;
}
