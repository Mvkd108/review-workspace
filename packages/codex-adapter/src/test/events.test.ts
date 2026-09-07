import { describe, expect, it } from 'vitest';
import { approvalResponse, classifyServerRequest, summarizeItem, turnErrorText, userInputResponse } from '../events.js';
import type { ThreadItem } from '../protocol/v2/ThreadItem.js';

describe('classifyServerRequest', () => {
  it('turns a command approval into a permission-request event naming the command', () => {
    const classified = classifyServerRequest(
      { id: 1, method: 'item/commandExecution/requestApproval', params: { threadId: 't', turnId: 'x', itemId: 'i', command: 'git push', cwd: 'C:\\work' } },
      'run-1', 's1-executor',
    );
    expect(classified.kind).toBe('approval');
    if (classified.kind === 'approval') {
      expect(classified.decision).toBe('command');
      expect(classified.event.kind).toBe('permission-request');
      expect(classified.event.text).toMatch(/git push/);
    }
  });

  it('turns a permissions request into a permission-request event with a bounded summary', () => {
    const classified = classifyServerRequest(
      {
        id: 2,
        method: 'item/permissions/requestApproval',
        params: {
          threadId: 't', turnId: 'x', itemId: 'i', cwd: 'C:\\work', reason: 'needs writes',
          permissions: { network: { enabled: true }, fileSystem: { read: ['C:\\work\\src'], write: ['C:\\work\\out'], entries: [] } },
        },
      },
      'run-1', 's1-executor',
    );
    expect(classified.kind).toBe('approval');
    if (classified.kind === 'approval') {
      expect(classified.event.text).toMatch(/needs writes/);
      expect(classified.event.text).toMatch(/C:\\work\\src/);
    }
  });

  it('turns a user-input request into a question event', () => {
    const classified = classifyServerRequest(
      { id: 3, method: 'item/tool/requestUserInput', params: { threadId: 't', turnId: 'x', itemId: 'i', questions: [{ id: 'q1', header: 'Scope', question: 'Which module?', isOther: false, isSecret: false, options: null }] } },
      'run-1', 's1-executor',
    );
    expect(classified.kind).toBe('question');
    if (classified.kind === 'question') {
      expect(classified.questionId).toBe('q1');
      expect(classified.event.kind).toBe('question');
      expect(classified.event.text).toMatch(/Which module\?/);
    }
  });

  it('declines an unsupported operation and surfaces it as a warning event', () => {
    const classified = classifyServerRequest({ id: 4, method: 'item/tool/call', params: { threadId: 't', tool: 'spawn-agent' } }, 'run-1', 's1-executor');
    expect(classified.kind).toBe('unsupported');
    if (classified.kind === 'unsupported') expect(classified.event.text).toMatch(/declined/);
  });
});

describe('approvalResponse', () => {
  it('maps an explicit accept to accept', () => {
    expect(approvalResponse('item/commandExecution/requestApproval', { text: 'accept', requested: null })).toEqual({ decision: 'accept' });
    expect(approvalResponse('item/commandExecution/requestApproval', { text: 'Yes, go ahead', requested: null })).toEqual({ decision: 'accept' });
  });

  it('declines anything that is not an explicit grant', () => {
    expect(approvalResponse('item/commandExecution/requestApproval', { text: 'not sure', requested: null })).toEqual({ decision: 'decline' });
    expect(approvalResponse('item/commandExecution/requestApproval', { text: 'no', requested: null })).toEqual({ decision: 'decline' });
    expect(approvalResponse('item/commandExecution/requestApproval', { text: '', requested: null })).toEqual({ decision: 'decline' });
  });

  it('declines a permissions request by default and echoes requested permissions on accept', () => {
    const declined = approvalResponse('item/permissions/requestApproval', { text: 'maybe', requested: { permissions: { network: { enabled: true }, fileSystem: { read: ['C:\\x'], write: null, entries: [] } } } as never });
    expect(declined).toEqual({ permissions: {}, scope: 'turn' });

    const accepted = approvalResponse('item/permissions/requestApproval', { text: 'accept', requested: { permissions: { network: { enabled: true }, fileSystem: { read: ['C:\\x'], write: null, entries: [] } } } as never });
    expect(accepted).toMatchObject({ permissions: { network: { enabled: true }, fileSystem: { read: ['C:\\x'] } }, scope: 'turn' });
  });

  it('maps a cancel decision', () => {
    expect(approvalResponse('item/commandExecution/requestApproval', { text: 'cancel', requested: null })).toEqual({ decision: 'cancel' });
  });
});

describe('userInputResponse', () => {
  it('answers a single question by id', () => {
    expect(userInputResponse('q1', 'auth')).toEqual({ answers: { q1: { answers: ['auth'] } } });
  });
});

describe('summarizeItem', () => {
  it('prefers the accumulated delta text for agent messages', () => {
    const item: ThreadItem = { type: 'agentMessage', id: 'a1', text: 'stale', phase: null, memoryCitation: null };
    expect(summarizeItem(item, 'fresh delta text')).toBe('fresh delta text');
  });

  it('bounds long output', () => {
    const item: ThreadItem = { type: 'agentMessage', id: 'a1', text: 'x'.repeat(5000), phase: null, memoryCitation: null };
    const summary = summarizeItem(item, '');
    expect(summary.length).toBeLessThanOrEqual(4001);
    expect(summary.endsWith('…')).toBe(true);
  });

  it('summarises command execution with its exit code', () => {
    const item: ThreadItem = { type: 'commandExecution', id: 'c1', command: 'pnpm test', cwd: 'C:\\w', processId: null, source: 'agent', status: 'completed', commandActions: [], aggregatedOutput: null, exitCode: 0, durationMs: 10 };
    expect(summarizeItem(item, '')).toMatch(/exit 0/);
  });
});

describe('turnErrorText', () => {
  it('combines the message and additional details but never serialises codexErrorInfo', () => {
    expect(turnErrorText({ message: 'boom', additionalDetails: 'detail here' })).toBe('boom — detail here');
    expect(turnErrorText({ message: 'boom', additionalDetails: null })).toBe('boom');
  });
});
