import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  GateDefinitionInput,
  OrchestratorInput,
  ProjectInput,
  ComposeInput,
  ContractInput,
  Preferences,
  ViewInput,
  PolicyInput,
  ProviderKind,
  ReviewCommentInput,
  ReviewedFilesInput,
  StartTaskInput,
  TaskInput,
  TaskPatch,
  ThreadCreateInput,
  ThreadStreamEvent,
  TurnInput,
  WorkUnitRegistration,
} from '@review-workspace/schema';
import { AuthService, SESSION_COOKIE, actorFor, bearer, type ResolvedSession } from './auth.js';
import { ThreadConflictError, ThreadNotFoundError } from './thread-service.js';
import type { WorkspaceService } from './workspace-service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const assetsDirectory = path.resolve(here, 'assets');

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function json(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  const body = JSON.stringify(value);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), ...headers });
  response.end(body);
}

function noContent(response: ServerResponse): void {
  response.writeHead(204);
  response.end();
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {} as T;
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
}

function contentType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  return ({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.json': 'application/json; charset=utf-8',
    '.ico': 'image/x-icon',
  } as Record<string, string>)[extension] ?? 'application/octet-stream';
}

async function serveFile(response: ServerResponse, requestedPath: string): Promise<boolean> {
  const root = path.resolve(assetsDirectory, 'web');
  const relative = requestedPath === '/' ? 'index.html' : requestedPath.replace(/^\/+/, '');
  let filePath = path.resolve(root, relative);
  if (!filePath.startsWith(root)) return false;
  try {
    let info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
    info = await stat(filePath);
    response.writeHead(200, { 'content-type': contentType(filePath), 'content-length': info.size, 'cache-control': relative === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
    createReadStream(filePath).pipe(response);
    return true;
  } catch {
    try {
      filePath = path.join(root, 'index.html');
      const info = await stat(filePath);
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': info.size, 'cache-control': 'no-cache' });
      createReadStream(filePath).pipe(response);
      return true;
    } catch {
      return false;
    }
  }
}

const LOOPBACK_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

function originHost(origin: string): string | undefined {
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

/**
 * A browser attaches Origin to every cross-site POST, including the "simple"
 * text/plain requests that skip CORS preflight. Agent turns run commands, so a
 * mutating request from another site is refused before routing. A signed-in
 * teammate's own page is same-origin (Origin host equals Host); the local
 * owner's page is a loopback origin.
 */
function crossSiteMutation(request: IncomingMessage, session: ResolvedSession | undefined): boolean {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return false;
  const origin = request.headers.origin;
  if (origin === undefined) return false;
  if (LOOPBACK_ORIGIN.test(origin)) return false;
  return !(session?.viaToken && originHost(origin) === request.headers.host);
}

function localCors(request: IncomingMessage, response: ServerResponse): void {
  const origin = request.headers.origin;
  if (origin && LOOPBACK_ORIGIN.test(origin)) {
    response.setHeader('access-control-allow-origin', origin);
    response.setHeader('vary', 'origin');
    response.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    response.setHeader('access-control-allow-headers', 'content-type');
  }
}

function sse(response: ServerResponse): void {
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
}

export interface ReviewServer {
  close(): Promise<void>;
  url: string;
}

export interface ServerOptions {
  /** Sign-in and user management; created over the service's store when omitted. */
  auth?: AuthService;
}

export async function startServer(service: WorkspaceService, host: string, port: number, options: ServerOptions = {}): Promise<ReviewServer> {
  const auth = options.auth ?? new AuthService(service.store);
  const id = (value: string | undefined) => decodeURIComponent(value ?? '');

  const server = createServer(async (request, response) => {
    localCors(request, response);
    if (request.method === 'OPTIONS') return noContent(response);
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? `${host}:${port}`}`);
    const pathname = url.pathname;

    try {
      // --- MCP: agents only, from this machine, with a live per-turn token ---
      if (pathname === '/mcp') {
        if (request.method !== 'POST') return json(response, 405, { error: 'MCP accepts POST only.' });
        const remote = request.socket.remoteAddress ?? '';
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return json(response, 403, { error: 'MCP is local only.' });
        const caller = service.threads.threadForToken(bearer(request) ?? '');
        if (!caller) return json(response, 401, { error: 'Unknown or expired agent token.' });
        const reply = await service.mcp.handle(await readJson<unknown>(request), caller);
        if (reply === undefined) {
          response.writeHead(202);
          return response.end();
        }
        return json(response, 200, reply);
      }

      const session = auth.resolve(request);
      if (crossSiteMutation(request, session)) return json(response, 403, { error: 'Cross-origin requests may not change the workspace.' });

      // --- sessions (reachable signed out) ---
      if (pathname === '/api/v1/session') {
        if (request.method === 'GET') return session ? json(response, 200, { user: session.user, local: session.local }) : json(response, 401, { error: 'Sign in required.' });
        if (request.method === 'POST') {
          const { token } = await readJson<{ token?: string }>(request);
          const user = typeof token === 'string' ? auth.userForToken(token.trim()) : undefined;
          if (!user) return json(response, 401, { error: 'That token is not valid.' });
          const secure = request.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
          return json(response, 200, { user, local: false }, { 'set-cookie': `${SESSION_COOKIE}=${encodeURIComponent(token!.trim())}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` });
        }
        if (request.method === 'DELETE') {
          response.writeHead(204, { 'set-cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
          return response.end();
        }
      }

      if (pathname.startsWith('/api/') && !session) return json(response, 401, { error: 'Sign in required.' });
      const actor = session ? actorFor(session.user) : undefined;
      const requireOwner = () => {
        if (session?.user.role !== 'owner') throw new HttpError(403, 'Only an owner can manage users.');
      };

      // --- users (owner only) ---
      if (pathname === '/api/v1/users') {
        requireOwner();
        if (request.method === 'GET') return json(response, 200, auth.listUsers());
        if (request.method === 'POST') {
          const input = await readJson<{ name?: string; role?: string }>(request);
          return json(response, 201, auth.createUser(input.name, input.role ?? 'member'));
        }
      }
      const userMatch = pathname.match(/^\/api\/v1\/users\/([^/]+)(\/token)?$/);
      if (userMatch) {
        requireOwner();
        if (request.method === 'DELETE' && !userMatch[2]) return auth.removeUser(id(userMatch[1])) ? noContent(response) : json(response, 404, { error: 'User not found.' });
        if (request.method === 'POST' && userMatch[2]) return json(response, 200, { token: auth.rotateToken(id(userMatch[1])) });
      }

      if (request.method === 'GET' && pathname === '/api/v1/workspace') return json(response, 200, service.current());
      if (request.method === 'GET' && pathname === '/api/v1/events') {
        sse(response);
        response.write(`event: workspace.snapshot\nid: ${service.current().seq}\ndata: ${JSON.stringify({ type: 'workspace.snapshot', seq: service.current().seq, snapshot: service.current() })}\n\n`);
        const unsubscribe = service.subscribe((event) => response.write(`event: ${event.type}\n${event.type === 'workspace.snapshot' ? `id: ${event.seq}\n` : ''}data: ${JSON.stringify(event)}\n\n`));
        const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 20_000);
        heartbeat.unref();
        request.once('close', () => { clearInterval(heartbeat); unsubscribe(); });
        return;
      }

      // --- projects, tasks, board, orchestrator ---
      if (pathname === '/api/v1/projects') {
        if (request.method === 'GET') return json(response, 200, await service.board.summaries());
        if (request.method === 'POST') return json(response, 201, await service.board.createProject(await readJson<ProjectInput>(request), actor!));
      }
      const mapMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/map(\/tree)?$/);
      if (mapMatch && request.method === 'GET') {
        const projectId = id(mapMatch[1]);
        if (mapMatch[2]) return json(response, 200, await service.map.tree(projectId, url.searchParams.get('repo') ?? '', url.searchParams.get('dir') ?? ''));
        return json(response, 200, await service.map.overlay(projectId));
      }
      const projectMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)(?:\/(tasks|updates|orchestrator))?$/);
      if (projectMatch) {
        const projectId = id(projectMatch[1]);
        const action = projectMatch[2];
        if (action === undefined && request.method === 'GET') return json(response, 200, await service.board.overview(projectId));
        if (action === undefined && request.method === 'PATCH') return json(response, 200, await service.board.updateProject(projectId, await readJson<Partial<ProjectInput>>(request), actor!));
        if (action === undefined && request.method === 'DELETE') return (await service.board.deleteProject(projectId)) ? noContent(response) : json(response, 404, { error: 'Project not found.' });
        if (action === 'tasks' && request.method === 'GET') return json(response, 200, service.board.listTasks(projectId));
        if (action === 'tasks' && request.method === 'POST') return json(response, 201, service.board.createTask(projectId, await readJson<TaskInput>(request), actor!));
        if (action === 'updates' && request.method === 'POST') {
          const input = await readJson<{ kind?: string; text?: string; taskId?: string }>(request);
          return json(response, 201, service.board.post(projectId, { kind: (input.kind ?? 'note') as 'note', text: input.text ?? '', ...(input.taskId ? { taskId: input.taskId } : {}) }, actor!));
        }
        if (action === 'orchestrator' && request.method === 'GET') {
          const orchestrator = service.board.orchestratorFor(projectId);
          return orchestrator ? json(response, 200, service.threads.detail(orchestrator.id)) : json(response, 404, { error: 'No orchestrator yet.' });
        }
        if (action === 'orchestrator' && request.method === 'POST') return json(response, 202, await service.board.messageOrchestrator(projectId, await readJson<OrchestratorInput>(request), actor!));
      }
      const taskMatch = pathname.match(/^\/api\/v1\/tasks\/([^/]+)(\/start)?$/);
      if (taskMatch) {
        const taskId = id(taskMatch[1]);
        if (!taskMatch[2] && request.method === 'PATCH') return json(response, 200, service.board.updateTask(taskId, await readJson<TaskPatch>(request), actor!));
        if (taskMatch[2] && request.method === 'POST') return json(response, 201, await service.board.startTask(taskId, await readJson<StartTaskInput>(request), actor!));
      }

      // --- approvals ---
      if (request.method === 'GET' && pathname === '/api/v1/approvals') {
        const status = url.searchParams.get('status');
        return json(response, 200, service.threads.listApprovals(status ? { status: status as 'pending' } : {}));
      }
      const approvalMatch = pathname.match(/^\/api\/v1\/approvals\/([^/]+)$/);
      if (approvalMatch && request.method === 'POST') {
        const input = await readJson<{ decision?: string; message?: string }>(request);
        if (input.decision !== 'allow' && input.decision !== 'deny') throw new Error('decision must be allow or deny.');
        return json(response, 200, service.threads.resolveApproval(id(approvalMatch[1]), input.decision, session!.user.name, input.message));
      }

      // --- work units ---
      if (request.method === 'POST' && pathname === '/api/v1/work-units') {
        const unit = await service.register(await readJson<WorkUnitRegistration>(request));
        return json(response, 201, unit);
      }
      if (request.method === 'GET' && pathname === '/api/v1/work-units/archived') return json(response, 200, await service.archived());
      if (request.method === 'POST' && pathname === '/api/v1/work-units/archive') {
        const input = await readJson<{ ids?: string[] }>(request);
        const ids = (input.ids ?? []).filter((item): item is string => typeof item === 'string');
        if (ids.length === 0) throw new Error('Bulk archive requires at least one work-unit id.');
        const archived = await service.archiveMany(ids);
        return json(response, 200, { archived });
      }
      const archiveMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/archive$/);
      if (request.method === 'POST' && archiveMatch) {
        const unit = await service.archive(id(archiveMatch[1]));
        return unit ? json(response, 200, unit) : json(response, 404, { error: 'Work unit not found or already archived.' });
      }
      const unarchiveMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/unarchive$/);
      if (request.method === 'POST' && unarchiveMatch) {
        const unit = await service.unarchive(id(unarchiveMatch[1]));
        return unit ? json(response, 200, unit) : json(response, 404, { error: 'Work unit not found.' });
      }
      const workUnitMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)$/);
      if (request.method === 'DELETE' && workUnitMatch) {
        const removed = await service.unregister(id(workUnitMatch[1]));
        return removed ? noContent(response) : json(response, 404, { error: 'Work unit not found.' });
      }
      const diffMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/diff$/);
      if (request.method === 'GET' && diffMatch) {
        const unitId = id(diffMatch[1]);
        const file = url.searchParams.get('file');
        if (file !== null) {
          const fileDiff = await service.fileDiff(unitId, file);
          if (fileDiff === null) return json(response, 404, { error: 'File not in the change set.' });
          response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' });
          return response.end(fileDiff);
        }
        const diff = await service.diff(unitId);
        response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' });
        return response.end(diff);
      }
      const gatesMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/gates$/);
      if (request.method === 'POST' && gatesMatch) {
        const gate = await service.addGate(id(gatesMatch[1]), await readJson<GateDefinitionInput>(request));
        return json(response, 201, gate);
      }
      const runGateMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/gates\/([^/]+)\/run$/);
      if (request.method === 'POST' && runGateMatch) {
        const input = await readJson<{ force?: boolean }>(request);
        const run = await service.runGate(id(runGateMatch[1]), id(runGateMatch[2]), input.force ?? true);
        return json(response, 200, run);
      }
      const gateMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/gates\/([^/]+)$/);
      if (request.method === 'DELETE' && gateMatch) {
        const removed = await service.removeGate(id(gateMatch[1]), id(gateMatch[2]));
        return removed ? noContent(response) : json(response, 404, { error: 'Trusted gate not found.' });
      }
      // --- housekeeping ---
      if (pathname === '/api/v1/housekeeping' && request.method === 'GET') return json(response, 200, service.housekeeping.status());
      if (pathname === '/api/v1/housekeeping' && request.method === 'POST') return json(response, 200, await service.housekeeping.run());

      // --- views and preferences ---
      if (pathname.startsWith('/api/v1/views') || pathname === '/api/v1/preferences') {
        const user = session!.user;
        if (pathname === '/api/v1/preferences') {
          if (request.method === 'GET') return json(response, 200, service.layouts.preferences(user));
          if (request.method === 'PATCH') return json(response, 200, service.layouts.setPreferences(user, await readJson<Partial<Preferences>>(request)));
        }
        if (pathname === '/api/v1/views' && request.method === 'GET') return json(response, 200, service.layouts.list(user));
        if (pathname === '/api/v1/views' && request.method === 'POST') return json(response, 201, service.layouts.create(await readJson<ViewInput>(request), user));
        if (pathname === '/api/v1/views/catalog' && request.method === 'GET') return json(response, 200, (await import('./views.js')).WIDGET_CATALOG);
        if (pathname === '/api/v1/views/templates' && request.method === 'GET') return json(response, 200, service.layouts.templates());
        if (pathname === '/api/v1/views/from-template' && request.method === 'POST') {
          const input = await readJson<{ templateId?: string; projectId?: string }>(request);
          return json(response, 201, service.layouts.fromTemplate(input.templateId ?? '', user, input.projectId));
        }
        if (pathname === '/api/v1/views/compose' && request.method === 'POST') return json(response, 200, await service.layouts.compose(await readJson<ComposeInput>(request), user));
        const viewMatch = pathname.match(/^\/api\/v1\/views\/([^/]+)(\/duplicate)?$/);
        if (viewMatch) {
          const viewId = id(viewMatch[1]);
          if (viewMatch[2] && request.method === 'POST') return json(response, 201, service.layouts.duplicate(viewId, user));
          if (!viewMatch[2] && request.method === 'GET') return json(response, 200, service.layouts.get(viewId, user));
          if (!viewMatch[2] && request.method === 'PATCH') return json(response, 200, service.layouts.update(viewId, await readJson<Partial<ViewInput>>(request), user));
          if (!viewMatch[2] && request.method === 'DELETE') return service.layouts.remove(viewId, user) ? noContent(response) : json(response, 404, { error: 'View not found.' });
        }
      }

      // --- proof, memory, attention ---
      const contractMatch = pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/contract(\/approve)?$/);
      if (contractMatch) {
        const taskId = id(contractMatch[1]);
        if (!contractMatch[2] && request.method === 'PUT') return json(response, 200, service.proof.setContract(taskId, await readJson<ContractInput>(request), actor!));
        if (contractMatch[2] && request.method === 'POST') return json(response, 200, service.proof.approveContract(taskId, actor!));
      }
      const proofMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/proof(?:\/(checks|mutation|behaviour|attack))?$/);
      if (proofMatch) {
        const unitId = id(proofMatch[1]);
        const action = proofMatch[2];
        if (!action && request.method === 'GET') return json(response, 200, await service.proof.proof(unitId));
        if (request.method === 'POST' && action === 'checks') return json(response, 200, await service.proof.runChecks(unitId));
        if (request.method === 'POST' && action === 'mutation') return json(response, 200, await service.proof.runMutation(unitId));
        if (request.method === 'POST' && action === 'behaviour') return json(response, 200, await service.proof.runBehaviour(unitId));
        if (request.method === 'POST' && action === 'attack') {
          const input = await readJson<{ provider?: ProviderKind; instructions?: string }>(request);
          const started = await service.proof.attack(unitId, input.provider, actor!, input.instructions);
          return json(response, 202, { round: started.round, threadId: started.thread.thread.id });
        }
      }
      const findingMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/findings\/([^/]+)\/dismiss$/);
      if (findingMatch && request.method === 'POST') return json(response, 200, service.proof.dismissFinding(id(findingMatch[1]), id(findingMatch[2])));
      const dismissMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/dismiss$/);
      if (dismissMatch && request.method === 'POST') {
        const input = await readJson<{ path?: string; flagCode?: string; reason?: string }>(request);
        if (!input.path || !input.flagCode) throw new Error('Name the file and the flag to accept.');
        const task = service.proof.taskForUnit(id(dismissMatch[1]));
        return json(response, 201, service.policies.create({
          ...(task ? { projectId: task.projectId } : {}),
          kind: 'suppression', flagCode: input.flagCode as NonNullable<PolicyInput['flagCode']>, paths: [input.path], source: 'dismissal',
          text: input.reason?.trim() || `Accepted “${input.flagCode}” in ${input.path}`,
        }, session!.user.name));
      }
      const auditMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/audit$/);
      if (auditMatch && request.method === 'POST') {
        const input = await readJson<{ result?: string }>(request);
        return json(response, 200, service.proof.audit(id(auditMatch[1]), input.result, session!.user.name));
      }
      if (pathname === '/api/v1/policies') {
        if (request.method === 'GET') return json(response, 200, service.policies.list(url.searchParams.get('project') ?? undefined));
        if (request.method === 'POST') return json(response, 201, service.policies.create(await readJson<PolicyInput>(request), session!.user.name));
      }
      const policyMatch = pathname.match(/^\/api\/v1\/policies\/([^/]+)$/);
      if (policyMatch && request.method === 'DELETE') return service.policies.remove(id(policyMatch[1])) ? noContent(response) : json(response, 404, { error: 'Rule not found.' });
      if (request.method === 'GET' && pathname === '/api/v1/track-records') return json(response, 200, service.proof.trackRecords());
      if (request.method === 'GET' && pathname === '/api/v1/attention') return json(response, 200, await service.proof.queue());
      if (request.method === 'GET' && pathname === '/api/v1/brief') return json(response, 200, await service.proof.brief(session!.user.id));
      if (request.method === 'POST' && pathname === '/api/v1/brief/seen') {
        service.proof.markSeen(session!.user.id);
        return noContent(response);
      }
      const planMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/plan$/);
      if (planMatch && request.method === 'GET') return json(response, 200, service.proof.planOrder(id(planMatch[1])));

      const lensMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/(lens|timeline|comments)$/);
      if (lensMatch) {
        const unitId = id(lensMatch[1]);
        if (lensMatch[2] === 'lens' && request.method === 'GET') {
          return json(response, 200, await service.lens(unitId, url.searchParams.get('from') ?? undefined, url.searchParams.get('to') ?? undefined));
        }
        if (lensMatch[2] === 'timeline' && request.method === 'GET') return json(response, 200, await service.timeline(unitId));
        if (lensMatch[2] === 'comments' && request.method === 'POST') return json(response, 202, await service.comment(unitId, await readJson<ReviewCommentInput>(request), actor));
      }
      const reviewedMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/reviewed$/);
      if (request.method === 'POST' && reviewedMatch) {
        await service.setReviewed(id(reviewedMatch[1]), await readJson<ReviewedFilesInput>(request));
        return json(response, 200, service.current());
      }

      // --- threads ---
      const unitThreadsMatch = pathname.match(/^\/api\/v1\/work-units\/([^/]+)\/threads$/);
      if (unitThreadsMatch) {
        const unitId = id(unitThreadsMatch[1]);
        if (request.method === 'GET') return json(response, 200, service.threads.list(unitId));
        if (request.method === 'POST') return json(response, 201, await service.createThread(unitId, await readJson<ThreadCreateInput>(request), actor));
      }
      const threadMatch = pathname.match(/^\/api\/v1\/threads\/([^/]+)(?:\/(turns|stop|events))?$/);
      if (threadMatch) {
        const threadId = id(threadMatch[1]);
        const action = threadMatch[2];
        if (request.method === 'GET' && action === undefined) return json(response, 200, service.threads.detail(threadId));
        if (request.method === 'POST' && action === 'turns') return json(response, 202, await service.sendTurn(threadId, await readJson<TurnInput>(request)));
        if (request.method === 'POST' && action === 'stop') return json(response, 200, await service.threads.stop(threadId));
        if (request.method === 'GET' && action === 'events') {
          const after = Number(url.searchParams.get('after') ?? request.headers['last-event-id'] ?? 0) || 0;
          const detail = service.threads.detail(threadId);
          sse(response);
          const send = (event: ThreadStreamEvent) => {
            const eventId = event.type === 'thread.event' ? `id: ${event.event.seq}\n` : '';
            response.write(`event: ${event.type}\n${eventId}data: ${JSON.stringify(event)}\n\n`);
          };
          // Subscribe before replaying so nothing appended in between is lost;
          // the client drops duplicates by seq.
          const unsubscribe = service.threads.subscribe(threadId, send);
          send({ type: 'thread.updated', thread: detail.thread });
          for (const event of detail.events) if (event.seq > after) send({ type: 'thread.event', event });
          const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 20_000);
          heartbeat.unref();
          request.once('close', () => { clearInterval(heartbeat); unsubscribe(); });
          return;
        }
      }

      if (request.method === 'GET' && pathname === '/workspace.schema.json') {
        const schema = await readFile(path.join(assetsDirectory, 'workspace.schema.json'));
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': schema.length });
        return response.end(schema);
      }
      if (request.method === 'GET' && pathname === '/openapi.json') {
        const openapi = await readFile(path.join(assetsDirectory, 'openapi.json'));
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': openapi.length });
        return response.end(openapi);
      }
      if (request.method === 'GET' && !pathname.startsWith('/api/') && await serveFile(response, pathname)) return;
      json(response, 404, { error: 'Not found.' });
    } catch (error) {
      const status = error instanceof HttpError ? error.status
        : error instanceof ThreadNotFoundError ? 404
          : error instanceof ThreadConflictError ? 409 : 400;
      if (!response.headersSent) json(response, status, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  // Agents always reach the MCP endpoint over loopback, whatever address people use.
  service.threads.setMcpEndpoint(`http://127.0.0.1:${boundPort}/mcp`);
  return {
    url: `http://${displayHost}:${boundPort}`,
    close: () => new Promise<void>((resolve, reject) => {
      service.threads.setMcpEndpoint(undefined);
      server.closeAllConnections?.();
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}
