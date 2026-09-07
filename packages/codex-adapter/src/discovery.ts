import type { AgentCapabilities, AgentEntry } from '@review-workspace/conductor-schema';
import type { Model } from './protocol/v2/Model.js';
import type { ReasoningEffortOption } from './protocol/v2/ReasoningEffortOption.js';
import type { ReasoningEffort } from './protocol/ReasoningEffort.js';
import type { CodexAppServerClient } from './app-server-client.js';

/** The stable, curated view of a discovered Codex model. */
export interface CodexModel {
  /** The exact provider model identifier used in thread/turn params. */
  id: string;
  /** Provider alias, when it differs from `id`. */
  model: string;
  displayName: string;
  isDefault: boolean;
  hidden: boolean;
  supportedReasoningEfforts: readonly ReasoningEffort[];
  defaultReasoningEffort: ReasoningEffort;
}

function fromProtocol(model: Model): CodexModel {
  const efforts = (model.supportedReasoningEfforts ?? [])
    .map((option: ReasoningEffortOption) => option.reasoningEffort)
    .filter((effort: ReasoningEffort | undefined): effort is ReasoningEffort => effort !== undefined);
  return {
    id: model.id,
    model: model.model,
    displayName: model.displayName,
    isDefault: model.isDefault,
    hidden: model.hidden,
    supportedReasoningEfforts: efforts,
    defaultReasoningEffort: model.defaultReasoningEffort,
  };
}

/** Lists every model the provider exposes, walking the pagination cursor. */
export async function discoverModels(client: CodexAppServerClient): Promise<CodexModel[]> {
  const models: CodexModel[] = [];
  let cursor: string | null = null;
  do {
    const page: { data: Model[]; nextCursor: string | null } = await client.request(
      'model/list',
      { includeHidden: true, ...(cursor === null ? {} : { cursor }) },
    );
    for (const model of page.data) models.push(fromProtocol(model));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return models;
}

const CAPABILITIES: AgentCapabilities = {
  canCreateSession: true,
  canResumeSession: true,
  canForkSession: false,
  canStream: true,
  canCancel: true,
  handlesPermissions: true,
  runtime: 'cloud',
  auth: 'subscription',
};

/**
 * Turns discovered models into registry entries the compiler can route to. The
 * `model` field carries the exact provider identifier, so a plan that names it
 * is precise, and the entry keeps the provider alias and display name.
 */
export function modelEntries(models: readonly CodexModel[], provider: string): AgentEntry[] {
  return models
    .filter((model) => !model.hidden || model.isDefault)
    .map((model) => ({
      id: `codex:${model.id}`,
      displayName: `${model.displayName} (Codex)`,
      provider,
      model: model.id,
      capabilities: CAPABILITIES,
      roles: ['prompter', 'reviewer', 'executor', 'controller'],
    }));
}

/** One-shot discovery for a client: the models and their registry entries. */
export async function discovery(client: CodexAppServerClient, provider = 'openai'): Promise<{ models: CodexModel[]; entries: AgentEntry[] }> {
  const models = await discoverModels(client);
  return { models, entries: modelEntries(models, provider) };
}
