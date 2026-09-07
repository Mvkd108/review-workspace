import type { NormalizedEvent } from '@review-workspace/conductor-schema';
import type { ThreadItem } from './protocol/v2/ThreadItem.js';
import type { CommandExecutionRequestApprovalParams } from './protocol/v2/CommandExecutionRequestApprovalParams.js';
import type { PermissionsRequestApprovalParams } from './protocol/v2/PermissionsRequestApprovalParams.js';
import type { FileChangeRequestApprovalParams } from './protocol/v2/FileChangeRequestApprovalParams.js';
import type { ToolRequestUserInputParams } from './protocol/v2/ToolRequestUserInputParams.js';

/**
 * How the adapter classifies a server-initiated request, and the event it
 * surfaces for it. Provider-specific shapes are reduced to either an operator
 * question, a permission request, or an unsupported operation that the adapter
 * refuses and moves past.
 */
export type ServerRequestClass =
  | { kind: 'approval'; decision: 'command' | 'permissions' | 'file-change'; event: NormalizedEvent }
  | { kind: 'question'; questionId: string; event: NormalizedEvent }
  | { kind: 'unsupported'; event: NormalizedEvent };

const APPROVAL_KIND: Record<string, 'command' | 'permissions' | 'file-change'> = {
  'item/commandExecution/requestApproval': 'command',
  execCommandApproval: 'command',
  'item/permissions/requestApproval': 'permissions',
  'item/fileChange/requestApproval': 'file-change',
  applyPatchApproval: 'file-change',
};

const now = (): string => new Date().toISOString();

function event(runId: string, stepId: string, kind: NormalizedEvent['kind'], text: string, salt: string): NormalizedEvent {
  return { id: `${runId}:${stepId}:${salt}`, runId, stepId, at: now(), kind, text };
}

function commandText(params: CommandExecutionRequestApprovalParams): string {
  const parts: string[] = [];
  if (params.command !== undefined && params.command !== null) parts.push(`code: ${params.command}`);
  if (params.cwd !== undefined && params.cwd !== null) parts.push(`in: ${params.cwd}`);
  if (params.reason !== undefined && params.reason !== null) parts.push(`reason: ${params.reason}`);
  const decisions = params.availableDecisions?.map((d) => String(d)).join(', ');
  if (decisions !== undefined && decisions !== '') parts.push(`choices: ${decisions}`);
  return parts.join(' · ');
}

function permissionsText(params: PermissionsRequestApprovalParams): string {
  const parts: string[] = [];
  if (params.reason !== null && params.reason !== undefined && params.reason !== '') parts.push(`reason: ${params.reason}`);
  const fsPermissions = params.permissions.fileSystem;
  if (fsPermissions !== null) {
    const reads = fsPermissions.read?.join(', ');
    const writes = fsPermissions.write?.join(', ');
    if (reads !== undefined && reads !== null && reads !== '') parts.push(`read: ${reads}`);
    if (writes !== undefined && writes !== null && writes !== '') parts.push(`write: ${writes}`);
  }
  const network = params.permissions.network;
  if (network !== null && network.enabled === true) parts.push('network access');
  return parts.length > 0 ? parts.join(' · ') : 'unspecified permissions';
}

function fileChangeText(params: FileChangeRequestApprovalParams): string {
  if (params.reason !== undefined && params.reason !== null && params.reason !== '') return params.reason;
  if (params.grantRoot !== undefined && params.grantRoot !== null) return `writes under ${params.grantRoot}`;
  return 'changes to the working tree';
}

function userInputText(params: ToolRequestUserInputParams): string {
  const question = params.questions[0];
  if (question === undefined) return 'Codex asked a question with no visible text.';
  const header = question.header !== '' ? `${question.header}: ` : '';
  const options = question.options?.map((option) => option.label).join(', ');
  return `${header}${question.question}${options !== undefined && options !== null && options.length > 0 ? ` (options: ${options})` : ''}`;
}

/** Reduces a protocol server request to what the conductor should see. */
export function classifyServerRequest(request: { id: number | string; method: string; params: unknown }, runId: string, stepId: string): ServerRequestClass {
  const method = request.method;
  const approvalKind = APPROVAL_KIND[method];
  if (approvalKind !== undefined) {
    if (method === 'item/permissions/requestApproval') {
      const params = request.params as PermissionsRequestApprovalParams;
      return {
        kind: 'approval',
        decision: approvalKind,
        event: event(runId, stepId, 'permission-request', `Codex requests permissions: ${permissionsText(params)}`, 'permission'),
      };
    }
    if (method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval') {
      const params = request.params as FileChangeRequestApprovalParams;
      return {
        kind: 'approval',
        decision: approvalKind,
        event: event(runId, stepId, 'permission-request', `Codex requests to apply ${fileChangeText(params)}`, 'permission'),
      };
    }
    const params = request.params as CommandExecutionRequestApprovalParams;
    return {
      kind: 'approval',
      decision: approvalKind,
      event: event(runId, stepId, 'permission-request', `Codex requests to run a command: ${commandText(params)}`, 'permission'),
    };
  }
  if (method === 'item/tool/requestUserInput') {
    const params = request.params as ToolRequestUserInputParams;
    const questionId = params.questions[0]?.id ?? '';
    return {
      kind: 'question',
      questionId,
      event: event(runId, stepId, 'question', userInputText(params), `question:${questionId}`),
    };
  }
  return {
    kind: 'unsupported',
    event: event(runId, stepId, 'output', `Codex requested an unsupported operation (${method}); the adapter declined it and the turn continued.`, `unsupported:${method}`),
  };
}

export interface ApprovalAnswerOptions {
  /** e.g. 'accept', 'acceptForSession', 'decline', 'cancel', or free text. */
  text: string;
  /** The requested permissions to echo when accepting a permissions request. */
  requested: PermissionsRequestApprovalParams | null;
}

/**
 * Maps the operator's answer text to the protocol response payload. Any text
 * that is not an explicit grant is declined, so a misread answer can never
 * widen permissions.
 */
export function approvalResponse(method: string, options: ApprovalAnswerOptions): unknown {
  if (method === 'item/permissions/requestApproval') {
    const normalized = options.text.trim().toLowerCase();
    const granted = normalized.startsWith('accept') || normalized === 'yes';
    if (!granted) return { permissions: {}, scope: 'turn' };
    const requested = options.requested?.permissions;
    return {
      permissions: {
        ...(requested?.fileSystem ? {
          fileSystem: {
            ...(requested.fileSystem.read ? { read: requested.fileSystem.read } : {}),
            ...(requested.fileSystem.write ? { write: requested.fileSystem.write } : {}),
            ...(requested.fileSystem.entries ? { entries: requested.fileSystem.entries } : {}),
          },
        } : {}),
        ...(requested?.network ? { network: { enabled: requested.network.enabled } } : {}),
      },
      scope: 'turn',
    };
  }
  const normalized = options.text.trim().toLowerCase();
  if (normalized.startsWith('accept for session')) return { decision: 'acceptForSession' };
  if (normalized.startsWith('accept') || normalized.startsWith('yes')) return { decision: 'accept' };
  if (normalized.startsWith('cancel')) return { decision: 'cancel' };
  if (normalized.startsWith('decline') || normalized.startsWith('no')) return { decision: 'decline' };
  return { decision: 'decline' };
}

/** Maps the operator's answer to a user-input response payload. */
export function userInputResponse(questionId: string, answer: string): unknown {
  return { answers: { [questionId]: { answers: [answer] } } };
}

/** A bounded, shape-summarising line for an item/completed notification. */
export function summarizeItem(item: ThreadItem, accumulatedText: string): string {
  switch (item.type) {
    case 'agentMessage': {
      const text = accumulatedText.trim();
      return bounded(text.length > 0 ? text : item.text, 4_000);
    }
    case 'commandExecution':
      return bounded(`command finished (exit ${item.exitCode ?? '—'}): ${item.command}`, 1_000);
    case 'fileChange':
      return `file change applied: ${item.changes.length} change${item.changes.length === 1 ? '' : 's'} (${item.status})`;
    case 'reasoning':
      return bounded(`reasoning: ${item.summary.join(' ')}`, 2_000);
    case 'webSearch':
      return `web search: ${bounded(item.query, 300)}`;
    case 'dynamicToolCall':
      return `tool call ${item.namespace === null ? '' : `${item.namespace}.`}${item.tool} → ${item.success === null ? 'in progress' : item.success ? 'ok' : 'failed'}`;
    default:
      return `item: ${item.type}`;
  }
}

export function turnErrorText(error: { message: string; additionalDetails?: string | null }): string {
  const details = error.additionalDetails ?? '';
  // CodexErrorInfo is deliberately not serialised: it can carry provider
  // internals that belong behind the adapter boundary.
  return details === '' || details === null ? error.message : `${error.message} — ${details}`;
}

export function bounded(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}
