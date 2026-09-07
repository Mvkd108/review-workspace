import type { AgentEntry, ApprovalKind, PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';
import { evaluatePlan, type PlanDecision, type StandingPolicy } from './policy.js';

/**
 * The controller: converts an operator request into a validated typed plan.
 *
 * This implementation is a deterministic structured interpreter, not a model.
 * That is deliberate: a model-based controller, when one is wired, must produce
 * the same `TypedActionPlan` and will be validated identically. The load-bearing
 * guarantee is downstream — a plan only reaches the executor after `evaluatePlan`
 * accepts it, and the executor re-checks authorisation itself. Free-form model
 * output therefore never executes; it is always reduced to a typed plan first.
 *
 * Resolution never guesses. A name that matches more than one registered agent,
 * or an explicit `X or Y` choice the operator offered, stops with a question;
 * a name that matches none is rejected with the catalogue in the reply.
 */

export interface ControllerDefaults {
  /** Default planner selector used when the request names none. */
  planner: string;
  /** Default implementer selector used when the request names none. */
  implementer: string;
  /** Default reviewer selector used when the request names none. */
  reviewer: string;
}

export interface ControllerOptions {
  planId: string;
  /** The raw operator request, roles and objective together. */
  request: string;
  /** Isolated worktrees assigned to implementer steps, one per writer. */
  worktrees: readonly string[];
  defaults: ControllerDefaults;
  /** Alias map: operator name -> registered agent id. */
  aliases?: Readonly<Record<string, string>>;
  policy?: StandingPolicy;
}

export type ControllerResult =
  | { outcome: 'plan'; plan: TypedActionPlan; decision: PlanDecision }
  | { outcome: 'question'; text: string; options?: string[] }
  | { outcome: 'rejected'; reason: string; available: string[] };

interface ParsedRoles {
  planner?: string;
  implementers?: { name: string; count: number };
  reviewer?: string;
  objective: string;
}

const FILLERS = /^(please\s+)?(use|with|let's?\s+use|i'd?\s+like\s+to\s+use|using|and)\s+/i;

const WORD_COUNTS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
};

function cleanName(raw: string): string {
  return raw.trim().replace(/\s+/, ' ').replace(FILLERS, '').replace(/^[,:\s]+/, '').replace(/[.,;:!?]+$/, '').trim();
}

/** The span of a role match: from the previous comma/start to the next comma/colon. */
function phraseSpan(text: string, start: number, end: number, stopAtColon: boolean): { from: number; to: number } {
  const before = text.slice(0, start);
  const commaBefore = before.lastIndexOf(',');
  const from = commaBefore >= 0 ? commaBefore + 1 : 0;
  const after = text.slice(end);
  const nextComma = after.indexOf(',');
  const nextColon = after.indexOf(':');
  let stop = nextComma;
  if (stopAtColon && nextColon >= 0 && (stop === -1 || nextColon < stop)) stop = nextColon;
  const to = stop >= 0 ? end + stop : text.length;
  return { from, to };
}

function parseObjective(request: string, clauses: Array<{ from: number; to: number }>): string {
  let leftover = request;
  // Remove from the end backwards so earlier spans keep their original offsets.
  for (const clause of [...clauses].sort((a, b) => b.from - a.from)) {
    leftover = `${leftover.slice(0, clause.from)} ${leftover.slice(clause.to)}`;
  }
  leftover = leftover.replace(/\s+/g, ' ').replace(/^[,:\s]+/, '').replace(/[,:\s]+$/, '').trim();

  // An explicit separator ("review: objective") always wins; otherwise the
  // stripped request is the objective, and a request with no objective text is
  // its own objective.
  const separator = request.search(/[:\u2014\u2013]/);
  if (separator >= 0) {
    const after = request.slice(separator + 1).trim();
    if (after !== '') return after.replace(/^[,:\s]+/, '').replace(/[.,\s]+$/, '').trim();
  }
  return leftover === '' ? request : leftover;
}

/** Extracts role clauses from the request text. */
export function parseRequest(request: string): ParsedRoles {
  const clauses: Array<{ from: number; to: number }> = [];
  let planner: string | undefined;
  let reviewer: string | undefined;
  let implementers: { name: string; count: number } | undefined;

  const plannerMatch = request.match(/([A-Za-z0-9][A-Za-z0-9_.\- ]*?)\s+to\s+plan\b/i);
  if (plannerMatch !== null && plannerMatch.index !== undefined) {
    planner = cleanName(plannerMatch[1]!);
    clauses.push(phraseSpan(request, plannerMatch.index, plannerMatch.index + plannerMatch[0].length, false));
  }

  const implementerMatch = request.match(
    /(?:(?:\d+)|(?:two|three|four|five|six|seven|eight))\s+([A-Za-z0-9][A-Za-z0-9_.\- ]*?)\s+(?:workers?|implementers?)\b/i,
  );
  if (implementerMatch !== null && implementerMatch.index !== undefined) {
    const countToken = implementerMatch[0]!.match(/(\d+|two|three|four|five|six|seven|eight)/i)?.[1] ?? '1';
    const count = /^\d+$/.test(countToken) ? Number(countToken) : WORD_COUNTS[countToken.toLowerCase()] ?? 1;
    implementers = { name: cleanName(implementerMatch[1]!), count: Math.max(1, count) };
    clauses.push(phraseSpan(request, implementerMatch.index, implementerMatch.index + implementerMatch[0].length, false));
  } else {
    const single = request.match(/([A-Za-z0-9][A-Za-z0-9_.\- ]*?)\s+to\s+implement\b/i);
    if (single !== null && single.index !== undefined) {
      implementers = { name: cleanName(single[1]!), count: 1 };
      clauses.push(phraseSpan(request, single.index, single.index + single[0].length, false));
    }
  }

  const reviewerMatch = request.match(/([A-Za-z0-9][A-Za-z0-9_.\- ]*?)\s+to\s+review\b/i);
  if (reviewerMatch !== null && reviewerMatch.index !== undefined) {
    reviewer = cleanName(reviewerMatch[1]!);
    clauses.push(phraseSpan(request, reviewerMatch.index, reviewerMatch.index + reviewerMatch[0].length, true));
  }

  return {
    ...(planner === undefined ? {} : { planner }),
    ...(implementers === undefined ? {} : { implementers }),
    ...(reviewer === undefined ? {} : { reviewer }),
    objective: parseObjective(request, clauses),
  };
}

function matchesName(name: string, agent: AgentEntry): boolean {
  const needle = name.toLowerCase();
  return agent.id.toLowerCase() === needle
    || agent.model.toLowerCase() === needle
    || agent.displayName.toLowerCase() === needle;
}

export type NameResolution =
  | { status: 'agent'; agent: AgentEntry }
  | { status: 'question'; text: string; options: string[] }
  | { status: 'rejected'; reason: string; available: string[] };

/**
 * Resolves an operator name to exactly one agent. `X or Y` choices and
 * ambiguous matches become a question; no match becomes a rejection.
 */
export function resolveName(
  name: string,
  agents: readonly AgentEntry[],
  aliases: Readonly<Record<string, string>>,
): NameResolution {
  const offered = name.split(/\s+or\s+/i).map((part) => part.trim()).filter((part) => part !== '');
  if (offered.length > 1) {
    const resolved = offered.flatMap((option) => {
      const alias = aliases[option.toLowerCase()];
      return agents.filter((agent) => matchesName(option, agent) || (alias !== undefined && agent.id === alias));
    });
    const unique = [...new Map(resolved.map((agent) => [agent.id, agent])).values()];
    if (unique.length > 0) {
      return { status: 'question', text: `The request offers a choice: which ${name} should be used?`, options: unique.map((agent) => agent.id) };
    }
  }

  const alias = aliases[name.toLowerCase()];
  const direct = agents.filter((agent) => agent.id === alias || matchesName(name, agent));
  const unique = [...new Map(direct.map((agent) => [agent.id, agent])).values()];
  if (unique.length === 1) return { status: 'agent', agent: unique[0]! };
  if (unique.length > 1) {
    return {
      status: 'question',
      text: `"${name}" matches ${unique.length} registered agents; name one so the plan records which ran.`,
      options: unique.map((agent) => agent.id),
    };
  }
  return {
    status: 'rejected',
    reason: `No registered agent matches "${name}". The controller must not pick one silently.`,
    available: agents.map((agent) => agent.id),
  };
}

function resolveRole(
  name: string | undefined,
  fallback: string,
  agents: readonly AgentEntry[],
  aliases: Readonly<Record<string, string>>,
  _role: string,
): NameResolution {
  const selector = name === undefined ? fallback : name;
  return resolveName(selector, agents, aliases);
}

/** Builds the ordered plan: planner, parallel implementers, reviewer. */
export function assemblePlan(
  roles: ParsedRoles,
  agents: readonly AgentEntry[],
  options: ControllerOptions,
): { plan: TypedActionPlan; decision: PlanDecision } {
  const aliases = options.aliases ?? {};
  const plannerResult = resolveRole(roles.planner, options.defaults.planner, agents, aliases, 'planner');
  const reviewerResult = resolveRole(roles.reviewer, options.defaults.reviewer, agents, aliases, 'reviewer');

  const stepId = (stage: number, role: string, instance = 1): string =>
    role === 'executor' ? `s${stage}-executor-${instance}` : `s${stage}-${role}`;

  const steps: PlanStep[] = [];
  let previousStageIds: string[] = [];

  // Planner stage (s1).
  if (plannerResult.status === 'agent') {
    const step: PlanStep = {
      id: stepId(1, 'prompter'),
      targetAgentId: plannerResult.agent.id,
      message: `Plan: ${roles.objective}`,
      dependsOn: [],
      requiredApprovals: ['planning'],
    };
    steps.push(step);
    previousStageIds = [step.id];
  }

  // Implementer stage (s2), one step per worker, each on its own worktree.
  const implementerName = roles.implementers?.name;
  const count = roles.implementers?.count ?? 1;
  const implementerResult = implementerName === undefined
    ? resolveRole(undefined, options.defaults.implementer, agents, aliases, 'implementer')
    : resolveName(implementerName, agents, aliases);
  if (implementerResult.status === 'agent') {
    const worktrees = options.worktrees.slice(0, count);
    const approvals: ApprovalKind[] = ['write', 'command'];
    for (let instance = 1; instance <= count; instance += 1) {
      const part = count > 1 ? ` (part ${instance})` : '';
      const step: PlanStep = {
        id: stepId(2, 'executor', instance),
        targetAgentId: implementerResult.agent.id,
        message: `Implement: ${roles.objective}${part}`,
        dependsOn: [...previousStageIds],
        requiredApprovals: approvals,
        ...(worktrees[instance - 1] === undefined ? {} : { worktreePath: worktrees[instance - 1]! }),
      };
      steps.push(step);
    }
    previousStageIds = steps.filter((step) => step.id.startsWith('s2-')).map((step) => step.id);
  }

  // Reviewer stage (s3).
  if (reviewerResult.status === 'agent' && steps.length > 0) {
    const step: PlanStep = {
      id: stepId(3, 'reviewer'),
      targetAgentId: reviewerResult.agent.id,
      message: `Review the change for: ${roles.objective}`,
      dependsOn: [...previousStageIds],
      requiredApprovals: [],
    };
    steps.push(step);
  }

  const plan: TypedActionPlan = {
    id: options.planId,
    command: options.request,
    steps,
    createdAt: new Date().toISOString(),
  };
  return { plan, decision: evaluatePlan(plan, agents, options.policy) };
}

/**
 * Interprets a request into a validated plan, or stops with the question or
 * rejection the operator must resolve first.
 */
export function interpretRequest(
  request: string,
  agents: readonly AgentEntry[],
  options: ControllerOptions,
): ControllerResult {
  const roles = parseRequest(request);
  const aliases = options.aliases ?? {};

  const plannerResult = resolveRole(roles.planner, options.defaults.planner, agents, aliases, 'planner');
  if (plannerResult.status !== 'agent') {
    if (plannerResult.status === 'question') return { outcome: 'question', text: plannerResult.text, options: plannerResult.options };
    return { outcome: 'rejected', reason: plannerResult.reason, available: plannerResult.available };
  }
  const reviewerResult = resolveRole(roles.reviewer, options.defaults.reviewer, agents, aliases, 'reviewer');
  if (reviewerResult.status !== 'agent') {
    if (reviewerResult.status === 'question') return { outcome: 'question', text: reviewerResult.text, options: reviewerResult.options };
    return { outcome: 'rejected', reason: reviewerResult.reason, available: reviewerResult.available };
  }

  const implementerName = roles.implementers?.name;
  const count = roles.implementers?.count ?? 1;
  const implementerResult = implementerName === undefined
    ? resolveRole(undefined, options.defaults.implementer, agents, aliases, 'implementer')
    : resolveName(implementerName, agents, aliases);
  if (implementerResult.status !== 'agent') {
    if (implementerResult.status === 'question') return { outcome: 'question', text: implementerResult.text, options: implementerResult.options };
    return { outcome: 'rejected', reason: implementerResult.reason, available: implementerResult.available };
  }

  if (options.worktrees.length < count) {
    return {
      outcome: 'question',
      text: `${count} parallel implementer${count === 1 ? '' : 's'} need${count === 1 ? 's' : ''} ${count} isolated worktree${count === 1 ? '' : 's'}, but ${options.worktrees.length} were assigned. Assign one worktree per writer before approving.`,
    };
  }

  const { plan, decision } = assemblePlan(roles, agents, options);
  return { outcome: 'plan', plan, decision };
}
