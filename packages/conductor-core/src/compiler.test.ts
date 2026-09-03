import { describe, expect, it } from 'vitest';
import type { AgentEntry } from '@review-workspace/conductor-schema';
import { FrameworkCompileError, compileFramework, resolveAgent, type FrameworkBody } from './compiler.js';
import type { FrameworkDefinition } from './store.js';

const capabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: false,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'local' as const, auth: 'subscription' as const,
};

function agent(id: string, model = `${id}-model`, displayName = id): AgentEntry {
  return { id, displayName, provider: 'test', model, capabilities, roles: ['executor'] };
}

function framework(body: FrameworkBody, version = 1): FrameworkDefinition {
  return { id: 'framework-1', version, body: JSON.stringify(body), createdAt: new Date().toISOString() };
}

const registry = [agent('sol', 'gpt-5.6-sol', 'GPT-5.6 Sol'), agent('grok', 'grok-4.6'), agent('kimi', 'kimi')];
const options = { planId: 'run-1', command: 'add retry handling' };

describe('agent resolution', () => {
  it('matches by id, model, or display name', () => {
    expect(resolveAgent('sol', registry).id).toBe('sol');
    expect(resolveAgent('gpt-5.6-sol', registry).id).toBe('sol');
    expect(resolveAgent('GPT-5.6 Sol', registry).id).toBe('sol');
  });

  it('refuses an unmatched selector rather than choosing a substitute', () => {
    expect(() => resolveAgent('opus', registry)).toThrow(/must not pick one/);
  });

  it('refuses an ambiguous selector, so the plan records which agent ran', () => {
    const twins = [agent('a', 'shared'), agent('b', 'shared')];
    expect(() => resolveAgent('shared', twins)).toThrow(/matches 2/);
  });
});

describe('compiling a framework into a plan', () => {
  it('pins the framework version it read', () => {
    // A later edit creates a new version; this run keeps saying it ran ordinal 3.
    const plan = compileFramework(
      framework({ stages: [{ role: 'prompter', agentSelector: 'sol', instruction: 'plan {{command}}' }] }, 3),
      registry,
      options,
    );
    expect(plan.frameworkId).toBe('framework-1');
    expect(plan.frameworkVersion).toBe(3);
  });

  it('substitutes the operator command into each instruction', () => {
    const plan = compileFramework(
      framework({ stages: [{ role: 'prompter', agentSelector: 'sol', instruction: 'Write a prompt for: {{command}}' }] }),
      registry,
      options,
    );
    expect(plan.steps[0]?.message).toBe('Write a prompt for: add retry handling');
  });

  it('orders stages so each waits on the whole stage before it', () => {
    const plan = compileFramework(framework({
      stages: [
        { role: 'prompter', agentSelector: 'sol', instruction: 'plan {{command}}' },
        { role: 'executor', agentSelector: 'grok', instruction: 'build it', count: 2 },
        { role: 'reviewer', agentSelector: 'sol', instruction: 'review it' },
      ],
      worktreePaths: ['C:/w/one', 'C:/w/two'],
    }), registry, options);

    const [prompter, first, second, reviewer] = plan.steps;
    expect(prompter?.dependsOn).toEqual([]);
    // Executors depend on the prompter but not on each other, so they run in parallel.
    expect(first?.dependsOn).toEqual([prompter?.id]);
    expect(second?.dependsOn).toEqual([prompter?.id]);
    expect(reviewer?.dependsOn).toEqual([first?.id, second?.id]);
  });

  it('gives each parallel executor its own worktree and requires a write approval', () => {
    const plan = compileFramework(framework({
      stages: [{ role: 'executor', agentSelector: 'grok', instruction: 'build', count: 2 }],
      worktreePaths: ['C:/w/one', 'C:/w/two'],
    }), registry, options);

    expect(plan.steps.map((step) => step.worktreePath)).toEqual(['C:/w/one', 'C:/w/two']);
    for (const step of plan.steps) expect(step.requiredApprovals).toContain('write');
  });

  it('refuses to fan out with fewer worktrees than executors', () => {
    // Producing that plan would only be rejected later by the policy engine, so
    // the compiler stops here with a message naming the actual shortfall.
    expect(() => compileFramework(framework({
      stages: [{ role: 'executor', agentSelector: 'grok', instruction: 'build', count: 3 }],
      worktreePaths: ['C:/w/one'],
    }), registry, options)).toThrow(/need one each/);
  });

  it('refuses to fan out a role that is not an executor', () => {
    expect(() => compileFramework(framework({
      stages: [{ role: 'reviewer', agentSelector: 'sol', instruction: 'review', count: 2 }],
    }), registry, options)).toThrow(/cannot fan out/);
  });

  it('lets two frameworks use entirely different models', () => {
    // Framework-1 and Framework-2 in the contract share no models; both compile.
    const one = compileFramework(framework({
      stages: [
        { role: 'prompter', agentSelector: 'sol', instruction: 'plan' },
        { role: 'executor', agentSelector: 'grok', instruction: 'build' },
        { role: 'reviewer', agentSelector: 'sol', instruction: 'review' },
      ],
    }), registry, options);
    const two = compileFramework(framework({
      stages: [
        { role: 'prompter', agentSelector: 'kimi', instruction: 'plan' },
        { role: 'executor', agentSelector: 'kimi', instruction: 'build' },
      ],
    }), registry, { ...options, planId: 'run-2' });

    expect(one.steps.map((step) => step.targetAgentId)).toEqual(['sol', 'grok', 'sol']);
    expect(two.steps.map((step) => step.targetAgentId)).toEqual(['kimi', 'kimi']);
  });

  it('rejects a body that is not JSON or defines no stages', () => {
    const broken: FrameworkDefinition = { id: 'x', version: 1, body: 'not json', createdAt: new Date().toISOString() };
    expect(() => compileFramework(broken, registry, options)).toThrow(FrameworkCompileError);
    expect(() => compileFramework(framework({ stages: [] }), registry, options)).toThrow(/no stages/);
  });
});
