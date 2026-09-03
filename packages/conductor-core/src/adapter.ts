import type { AgentCapabilities, NormalizedEvent } from '@review-workspace/conductor-schema';

/**
 * The seam between the conductor and a backing agent runtime. A real vendor
 * adapter implements this contract; the fake adapter drives orchestration
 * tests against it without ever calling one.
 */
export interface AgentAdapter {
  readonly id: string;
  capabilities(): AgentCapabilities;
  createSession(options: { cwd: string }): Promise<{ sessionId: string }>;
  resumeSession(sessionId: string): Promise<void>;
  send(sessionId: string, message: string): AsyncIterable<NormalizedEvent>;
  cancel(sessionId: string): Promise<void>;
}
