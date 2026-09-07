/**
 * The twelve-point provider contract every adapter must satisfy, and the
 * vocabulary an adapter uses to declare an absence honestly instead of
 * pretending support. A "no" here is a capability difference — surfaced to the
 * operator before a run is approved — never a test skipped as success.
 */
export const PROVIDER_CONTRACT_POINTS = [
  'dynamic-model-discovery',
  'exact-model-selection',
  'session-start',
  'session-resume-inspection',
  'prompt-dispatch',
  'streaming-events',
  'permission-input-requests',
  'cancellation',
  'health-diagnostics',
  'restart-reconciliation',
  'stable-error-mapping',
  'capability-reporting',
] as const;

export type ProviderContractPoint = (typeof PROVIDER_CONTRACT_POINTS)[number];

export interface DeclaredCapability {
  point: ProviderContractPoint;
  supported: boolean;
  /** Why an absence exists, for the diagnostics and approval surfaces. */
  reason?: string;
}

/** The full checklist a consumer can read before routing work. */
export type DeclaredCapabilities = readonly DeclaredCapability[];
