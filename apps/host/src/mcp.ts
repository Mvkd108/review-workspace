import type { RuntimeMode, TaskStatus, Thread } from '@review-workspace/schema';
import { WORKSPACE_SCHEMA_VERSION } from '@review-workspace/schema';
import { MAX_SWARM_DEPTH, type BoardService } from './board.js';
import { APPROVAL_TOOL } from './providers/types.js';
import { actorForThread, type ThreadService } from './thread-service.js';
import type { ProofService } from './proof-service.js';
import type { PolicyService } from './policy.js';
import type { ViewService } from './views.js';

/**
 * The host's MCP server: the shared context agents work from. Every call is
 * made with a per-turn bearer token, so the host knows exactly which agent
 * acted, and every write lands on the project board where people see it.
 *
 * Transport: JSON-RPC 2.0 over HTTP POST at /mcp. Agent CLIs reach it through
 * the stdio bridge (`mcp-bridge.ts`), which every MCP client supports.
 */

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Only shown to and callable by orchestrators. */
  orchestratorOnly?: boolean;
  /** Only shown to and callable by adversaries. */
  adversaryOnly?: boolean;
  /** Only shown to and callable by designers. */
  designerOnly?: boolean;
  /** Hidden from tools/list; called by the agent runtime, not the model. */
  hidden?: boolean;
}

const STATUS_ENUM = ['todo', 'in-progress', 'blocked', 'review', 'done', 'cancelled'];
/** Agents may start sub-agents with any mode except full access, which only a person can grant. */
const AGENT_MODES: readonly RuntimeMode[] = ['plan', 'supervised', 'auto-accept-edits', 'auto'];

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS: readonly ToolDefinition[] = [
  { name: 'whoami', description: 'Your identity on the board: thread id, role, project, and task.', inputSchema: object({}) },
  { name: 'board_overview', description: 'The project board: tasks with status, assignee, and claims; running agents; recent updates; and what needs a person.', inputSchema: object({}) },
  { name: 'list_tasks', description: 'List the project tasks, optionally filtered by status.', inputSchema: object({ status: { type: 'string', enum: STATUS_ENUM } }) },
  { name: 'get_task', description: 'One task with its recent board updates and its agent status.', inputSchema: object({ taskId: { type: 'string' } }, ['taskId']) },
  {
    name: 'create_task',
    description: 'Create a task on the board. Use parentTaskId for a subtask. Claims are path globs the work will touch.',
    inputSchema: object({
      title: { type: 'string' },
      description: { type: 'string' },
      parentTaskId: { type: 'string' },
      claims: { type: 'array', items: { type: 'string' } },
      repositoryRoot: { type: 'string', description: 'Which project repository; defaults to the first.' },
    }, ['title']),
  },
  {
    name: 'update_task',
    description: 'Change a task’s status, title, or description. Set "review" when work is committed and ready, "blocked" when stuck.',
    inputSchema: object({ taskId: { type: 'string' }, status: { type: 'string', enum: STATUS_ENUM }, title: { type: 'string' }, description: { type: 'string' } }, ['taskId']),
  },
  {
    name: 'claim_paths',
    description: 'Claim files or directories (globs) for a task before editing them. Returns overlapping claims by other open tasks.',
    inputSchema: object({ paths: { type: 'array', items: { type: 'string' } }, taskId: { type: 'string', description: 'Defaults to your own task.' } }, ['paths']),
  },
  {
    name: 'post_update',
    description: 'Post to the project board. Kinds: note, decision, blocker (needs a person), handoff.',
    inputSchema: object({ kind: { type: 'string', enum: ['note', 'decision', 'blocker', 'handoff'] }, text: { type: 'string' }, taskId: { type: 'string' } }, ['kind', 'text']),
  },
  {
    name: 'start_agent',
    description: 'Start a coding agent on a task in its own branch and worktree. You are told when it finishes.',
    inputSchema: object({
      taskId: { type: 'string' },
      provider: { type: 'string', enum: ['auto', 'claude-code', 'codex'], description: 'auto picks the provider with the best track record for this kind of work.' },
      runtimeMode: { type: 'string', enum: AGENT_MODES, description: 'Defaults to auto-accept-edits. Full access needs a person.' },
      model: { type: 'string' },
      prompt: { type: 'string', description: 'Instructions beyond the task title and description.' },
    }, ['taskId', 'provider']),
  },
  { name: 'agent_status', description: 'Status of the agents in this project, or of one agent.', inputSchema: object({ threadId: { type: 'string' } }) },
  {
    name: 'read_agent_output',
    description: 'The last entries of an agent’s transcript: its messages, tool calls, and turn results.',
    inputSchema: object({ threadId: { type: 'string' }, last: { type: 'number', description: 'How many entries, default 30, max 200.' } }, ['threadId']),
  },
  {
    name: 'message_agent',
    description: 'Send an agent a message. If it is busy, the message is delivered when its turn ends.',
    inputSchema: object({ threadId: { type: 'string' }, message: { type: 'string' } }, ['threadId', 'message']),
  },
  { name: 'stop_agent', description: 'Stop an agent’s running turn. Its thread and worktree are kept.', inputSchema: object({ threadId: { type: 'string' } }, ['threadId']) },
  {
    name: 'propose_contract',
    description: 'Propose what must be true when a task is done. A person approves it; agents cannot change an approved contract. Checks are commands that must pass (no shell); blastRadius are path globs the change may touch.',
    inputSchema: object({
      taskId: { type: 'string', description: 'Defaults to your own task.' },
      intent: { type: 'string' },
      invariants: { type: 'array', items: { type: 'string' } },
      checks: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, command: { type: 'string' } }, required: ['name', 'command'] } },
      blastRadius: { type: 'array', items: { type: 'string' } },
      probe: { type: 'string', description: 'Optional command printing one output line per recorded input, compared before and after.' },
    }, ['intent']),
  },
  { name: 'plan_order', description: 'Group the project’s open tasks into waves whose claimed paths do not overlap. Start one wave at a time.', inputSchema: object({}) },
  { name: 'track_records', description: 'How each provider has performed by kind of work: gamed checks, contract results, adversary breaks.', inputSchema: object({}) },
  { name: 'house_rules', description: 'The rules the people on this project have taught the workspace. Follow them.', inputSchema: object({}) },
  {
    name: 'report_finding',
    description: 'Report a way you broke, or could break, the change. Set broke=true only when you demonstrated a failure with a test or command.',
    inputSchema: object({
      severity: { type: 'string', enum: ['high', 'medium', 'low'] },
      title: { type: 'string' },
      detail: { type: 'string' },
      reproduction: { type: 'string', description: 'The failing test, command, or input.' },
      broke: { type: 'boolean' },
      invariant: { type: 'string', description: 'The contract invariant this breaks, quoted, if any.' },
    }, ['title', 'detail', 'broke']),
    adversaryOnly: true,
  },
  {
    name: 'save_view',
    description: 'Save the view you were asked to design: a name and widgets from the catalog in your instructions.',
    inputSchema: object({
      viewId: { type: 'string' },
      name: { type: 'string' },
      widgets: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' }, title: { type: 'string' }, span: { type: 'number' }, filter: { type: 'object' } }, required: ['type'] } },
    }, ['viewId', 'widgets']),
    designerOnly: true,
  },
  {
    name: 'configure_workspace',
    description: 'Change how the workspace looks for the person you work for.',
    inputSchema: object({
      theme: { type: 'string', enum: ['light', 'dark', 'system'] },
      density: { type: 'string', enum: ['comfortable', 'compact'] },
      accent: { type: 'string', enum: ['forest', 'ocean', 'plum', 'amber', 'graphite'] },
      home: { type: 'string', description: 'mission, review, or a view id' },
    }),
    designerOnly: true,
  },
  {
    name: APPROVAL_TOOL,
    description: 'Permission prompt handler used by the agent runtime in supervised mode.',
    inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] },
    hidden: true,
  },
];

class ToolError extends Error {}

function text(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}

function str(args: Record<string, unknown>, key: string, required = false): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') {
    if (required) throw new ToolError(`${key} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') throw new ToolError(`${key} must be a string.`);
  return value;
}

export class McpServer {
  constructor(
    private readonly board: BoardService,
    private readonly threads: ThreadService,
    private readonly proof?: ProofService,
    private readonly policies?: PolicyService,
    private readonly views?: ViewService,
  ) {}

  /** Handle one HTTP body (a request, a notification, or a batch). Returns undefined when nothing is owed. */
  async handle(body: unknown, caller: Thread): Promise<unknown> {
    if (Array.isArray(body)) {
      const replies = (await Promise.all(body.map((message) => this.handleOne(message as JsonRpcRequest, caller)))).filter((reply) => reply !== undefined);
      return replies.length ? replies : undefined;
    }
    return this.handleOne(body as JsonRpcRequest, caller);
  }

  private async handleOne(message: JsonRpcRequest, caller: Thread): Promise<unknown> {
    const id = message?.id;
    const isNotification = id === undefined || id === null;
    const reply = (result: unknown) => (isNotification ? undefined : { jsonrpc: '2.0', id, result });
    const fail = (code: number, text: string) => (isNotification ? undefined : { jsonrpc: '2.0', id, error: { code, message: text } });
    switch (message?.method) {
      case 'initialize':
        return reply({
          protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'review-workspace', version: WORKSPACE_SCHEMA_VERSION },
          instructions: 'Shared project board for coordinating with other agents and the people on this project.',
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({
          tools: TOOLS
            .filter((tool) => !tool.hidden && (!tool.orchestratorOnly || caller.role === 'orchestrator') && (!tool.adversaryOnly || caller.role === 'adversary') && (!tool.designerOnly || caller.role === 'designer') && (caller.role !== 'designer' || tool.designerOnly || tool.name === 'whoami'))
            .map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        });
      case 'tools/call': {
        const name = typeof message.params?.name === 'string' ? message.params.name : '';
        const args = (message.params?.arguments && typeof message.params.arguments === 'object' ? message.params.arguments : {}) as Record<string, unknown>;
        try {
          return reply(await this.call(name, args, caller));
        } catch (error) {
          return reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true });
        }
      }
      default:
        if (typeof message?.method === 'string' && message.method.startsWith('notifications/')) return undefined;
        return fail(-32601, `Method not found: ${String(message?.method)}`);
    }
  }

  private projectOf(caller: Thread): string {
    if (!caller.projectId) throw new ToolError('This agent is not part of a project, so it has no board. Ask a person to add its repository to a project.');
    return caller.projectId;
  }

  /** Threads an agent may observe or steer: anything in its own project. */
  private peer(caller: Thread, threadId: string | undefined): Thread {
    if (!threadId) throw new ToolError('threadId is required.');
    const target = this.threads.get(threadId) ?? this.threads.get(this.expandId(caller, threadId) ?? '');
    if (!target || target.projectId !== this.projectOf(caller)) throw new ToolError('No agent with that id in this project.');
    return target;
  }

  /** Accept the 8-character ids agents see in messages. */
  private expandId(caller: Thread, short: string): string | undefined {
    if (!caller.projectId) return undefined;
    return this.board.overviewThreads(caller.projectId).find((thread) => thread.id.startsWith(short))?.id;
  }

  private async call(name: string, args: Record<string, unknown>, caller: Thread): Promise<ToolResult> {
    const actor = actorForThread(caller);
    switch (name) {
      case 'whoami':
        return text({ threadId: caller.id, name: actor.name, role: caller.role, provider: caller.provider, projectId: caller.projectId ?? null, taskId: caller.taskId ?? null, swarmDepth: this.board.depthOf(caller), maxSwarmDepth: MAX_SWARM_DEPTH });
      case 'board_overview': {
        const overview = await this.board.overview(this.projectOf(caller));
        return text({
          project: { name: overview.project.name, repositories: overview.project.repositories },
          tasks: overview.tasks.map((task) => ({
            id: task.id, title: task.title, status: task.status, parentTaskId: task.parentTaskId, claims: task.claims,
            agent: task.assigneeThreadId ? this.describe(task.assigneeThreadId) : null,
          })),
          runningAgents: overview.threads.filter((thread) => thread.status === 'running').map((thread) => this.describe(thread.id)),
          needsPerson: overview.needsYou.map((item) => `${item.kind}: ${item.title}`),
          recentUpdates: overview.entries.slice(0, 30).map((entry) => `${entry.at} ${entry.actor.name} [${entry.kind}] ${entry.text}`),
        });
      }
      case 'list_tasks':
        return text(this.board.listTasks(this.projectOf(caller), str(args, 'status') as TaskStatus | undefined));
      case 'get_task': {
        const task = this.board.requireTask(str(args, 'taskId', true)!);
        if (task.projectId !== this.projectOf(caller)) throw new ToolError('No task with that id in this project.');
        return text({ task, agent: task.assigneeThreadId ? this.describe(task.assigneeThreadId) : null, updates: this.board.entries(task.projectId, { taskId: task.id, limit: 30 }).map((entry) => `${entry.at} ${entry.actor.name} [${entry.kind}] ${entry.text}`) });
      }
      case 'create_task': {
        const task = this.board.createTask(this.projectOf(caller), {
          title: str(args, 'title', true)!,
          ...(str(args, 'description') ? { description: str(args, 'description')! } : {}),
          ...(str(args, 'parentTaskId') ? { parentTaskId: str(args, 'parentTaskId')! } : caller.taskId ? { parentTaskId: caller.taskId } : {}),
          ...(Array.isArray(args.claims) ? { claims: args.claims as string[] } : {}),
          ...(str(args, 'repositoryRoot') ? { repositoryRoot: str(args, 'repositoryRoot')! } : {}),
        }, actor);
        return text({ created: task });
      }
      case 'update_task': {
        const taskId = str(args, 'taskId', true)!;
        if (this.board.requireTask(taskId).projectId !== this.projectOf(caller)) throw new ToolError('No task with that id in this project.');
        const status = str(args, 'status') as TaskStatus | undefined;
        const title = str(args, 'title');
        const description = str(args, 'description');
        return text(this.board.updateTask(taskId, { ...(status ? { status } : {}), ...(title ? { title } : {}), ...(description !== undefined ? { description } : {}) }, actor));
      }
      case 'claim_paths': {
        const taskId = str(args, 'taskId') ?? caller.taskId;
        if (!taskId) throw new ToolError('You have no task; pass taskId.');
        if (this.board.requireTask(taskId).projectId !== this.projectOf(caller)) throw new ToolError('No task with that id in this project.');
        if (!Array.isArray(args.paths) || args.paths.length === 0) throw new ToolError('paths is required.');
        const result = this.board.claimPaths(taskId, args.paths as string[], actor);
        return text(result.conflicts.length
          ? { claimed: result.task.claims, conflicts: result.conflicts, advice: 'Other open tasks claim overlapping paths. Coordinate with post_update or narrow your change.' }
          : { claimed: result.task.claims, conflicts: [] });
      }
      case 'post_update': {
        const kind = str(args, 'kind', true)!;
        if (!['note', 'decision', 'blocker', 'handoff'].includes(kind)) throw new ToolError('kind must be note, decision, blocker, or handoff.');
        const taskId = str(args, 'taskId') ?? caller.taskId;
        return text(this.board.post(this.projectOf(caller), { kind: kind as 'note', text: str(args, 'text', true)!, ...(taskId ? { taskId } : {}) }, actor));
      }
      case 'start_agent': {
        const taskId = str(args, 'taskId', true)!;
        if (this.board.requireTask(taskId).projectId !== this.projectOf(caller)) throw new ToolError('No task with that id in this project.');
        const runtimeMode = (str(args, 'runtimeMode') ?? 'auto-accept-edits') as RuntimeMode;
        if (!AGENT_MODES.includes(runtimeMode)) throw new ToolError('Agents may start sub-agents in plan, supervised, auto-accept-edits, or auto mode. Full access needs a person.');
        const detail = await this.board.startTask(taskId, {
          provider: str(args, 'provider', true)! as 'auto',
          runtimeMode,
          ...(str(args, 'model') ? { model: str(args, 'model')! } : {}),
          ...(str(args, 'prompt') ? { prompt: str(args, 'prompt')! } : {}),
        }, actor, caller);
        return text({ started: this.describe(detail.thread.id), note: 'You will receive a message when its turn ends.' });
      }
      case 'agent_status': {
        const threadId = str(args, 'threadId');
        if (threadId) return text(this.describe(this.peer(caller, threadId).id));
        return text(this.board.overviewThreads(this.projectOf(caller)).map((thread) => this.describe(thread.id)));
      }
      case 'read_agent_output': {
        const target = this.peer(caller, str(args, 'threadId', true));
        const last = Math.min(Math.max(Number(args.last) || 30, 1), 200);
        const events = this.threads.detail(target.id).events.slice(-last);
        return text(events.map((event) => {
          const item = event.item;
          switch (item.kind) {
            case 'user-message': return `> ${item.text}`;
            case 'assistant-message': return item.text;
            case 'tool-call': return `[tool ${item.name}] ${item.summary}`;
            case 'tool-result': return `[result${item.isError ? ' error' : ''}] ${item.output.slice(0, 500)}`;
            case 'turn-finished': return `[turn ${item.outcome}${item.detail ? `: ${item.detail}` : ''}]`;
            case 'approval-requested': return `[waiting for approval: ${item.summary}]`;
            default: return `[${item.kind}]`;
          }
        }).join('\n'));
      }
      case 'message_agent': {
        const target = this.peer(caller, str(args, 'threadId', true));
        if (target.id === caller.id) throw new ToolError('You cannot message yourself.');
        this.board.deliverMessage(target.id, `[from ${actor.name}] ${str(args, 'message', true)!}`);
        return text({ delivered: this.threads.isRunning(target.id) ? 'queued until its turn ends' : 'sent' });
      }
      case 'stop_agent': {
        const target = this.peer(caller, str(args, 'threadId', true));
        if (target.id === caller.id) throw new ToolError('You cannot stop yourself.');
        await this.threads.stop(target.id);
        this.board.post(this.projectOf(caller), { kind: 'agent', ...(target.taskId ? { taskId: target.taskId } : {}), text: `Stopped ${actorForThread(target).name}.` }, actor);
        return text({ stopped: target.id });
      }
      case 'propose_contract': {
        if (!this.proof) throw new ToolError('Contracts are not available.');
        const taskId = str(args, 'taskId') ?? caller.taskId;
        if (!taskId) throw new ToolError('You have no task; pass taskId.');
        if (this.board.requireTask(taskId).projectId !== this.projectOf(caller)) throw new ToolError('No task with that id in this project.');
        const task = this.proof.setContract(taskId, {
          intent: str(args, 'intent', true)!,
          ...(Array.isArray(args.invariants) ? { invariants: args.invariants as string[] } : {}),
          ...(Array.isArray(args.checks) ? { checks: args.checks as { name: string; command: string }[] } : {}),
          ...(Array.isArray(args.blastRadius) ? { blastRadius: args.blastRadius as string[] } : {}),
          ...(str(args, 'probe') ? { probe: str(args, 'probe')! } : {}),
        }, actor);
        return text({ contract: task.contract, note: 'Proposed. A person must approve it before its checks run.' });
      }
      case 'plan_order':
        if (!this.proof) throw new ToolError('Planning is not available.');
        return text(this.proof.planOrder(this.projectOf(caller)));
      case 'track_records':
        if (!this.proof) throw new ToolError('Track records are not available.');
        return text(this.proof.trackRecords());
      case 'house_rules':
        return text((this.policies?.list(caller.projectId) ?? []).filter((rule) => rule.kind !== 'suppression').map((rule) => ({ rule: rule.text, paths: rule.paths })));
      case 'save_view': {
        if (!this.views) throw new ToolError('Views are not available.');
        const view = this.views.saveFromAgent(caller, { viewId: str(args, 'viewId', true)!, ...(str(args, 'name') ? { name: str(args, 'name')! } : {}), widgets: args.widgets });
        return text({ saved: view.id, widgets: view.widgets.map((widget) => `${widget.type}: ${widget.title}`) });
      }
      case 'configure_workspace': {
        if (!this.views) throw new ToolError('Preferences are not available.');
        const patch: Record<string, string> = {};
        for (const key of ['theme', 'density', 'accent', 'home']) if (str(args, key)) patch[key] = str(args, key)!;
        return text(this.views.configureFromAgent(caller, patch));
      }
      case 'report_finding': {
        if (!this.proof) throw new ToolError('Findings are not available.');
        if (caller.role !== 'adversary') throw new ToolError('Only adversaries report findings.');
        const finding = this.proof.reportFinding(caller, {
          ...(str(args, 'severity') ? { severity: str(args, 'severity')! } : {}),
          title: str(args, 'title', true)!,
          detail: str(args, 'detail') ?? '',
          ...(str(args, 'reproduction') ? { reproduction: str(args, 'reproduction')! } : {}),
          broke: args.broke === true,
          ...(str(args, 'invariant') ? { invariant: str(args, 'invariant')! } : {}),
        });
        return text({ recorded: finding.id });
      }
      case APPROVAL_TOOL: {
        const decision = await this.threads.requestApproval(caller.id, str(args, 'tool_name') ?? 'tool', args.input ?? {});
        return text(JSON.stringify(decision));
      }
      default:
        throw new ToolError(`Unknown tool: ${name}`);
    }
  }

  private describe(threadId: string): Record<string, unknown> | null {
    const thread = this.threads.get(threadId);
    if (!thread) return null;
    return {
      threadId: thread.id,
      name: actorForThread(thread).name,
      role: thread.role,
      provider: thread.provider,
      status: thread.status,
      lastTurnOutcome: thread.lastTurnOutcome ?? null,
      taskId: thread.taskId ?? null,
      parentThreadId: thread.parentThreadId ?? null,
      runtimeMode: thread.runtimeMode,
    };
  }
}
