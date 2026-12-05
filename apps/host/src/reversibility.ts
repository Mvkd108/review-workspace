import type { Lens, Reversibility } from '@review-workspace/schema';

const MIGRATION = /(^|\/)(migrations?|migrate|db\/schema|alembic|flyway)\/|\.sql$|schema\.prisma$|\.migration\.[jt]s$/i;
const DESTRUCTIVE = /\b(DROP\s+(TABLE|COLUMN|DATABASE|INDEX)|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE\s+\S+\s+DROP)\b|\brm\s+-rf\b|\.dropCollection\(|\bdestroy_all\b/i;
const INFRA = /(^|\/)(terraform|infra|k8s|kubernetes|helm|deploy|\.github\/workflows)\/|\.tf$|(^|\/)Dockerfile$|docker-compose\.ya?ml$|serverless\.ya?ml$/i;
const PUBLIC_API = /(^|\/)(openapi|swagger)\.(json|ya?ml)$|\.proto$|(^|\/)graphql\/.*\.graphql$/i;
const FLAG = /\b(isEnabled|isFeatureEnabled|featureFlag|feature_flag|flags?\.\w+|useFlag|growthbook|launchdarkly|unleash|posthog\.isFeatureEnabled|FEATURE_[A-Z_]+)\b/;
const VERSION_BUMP = /^\s*"version"\s*:/;

/**
 * How hard this change is to take back once merged. The more reversible a
 * change, the less a person needs to read it before it ships: a code-only
 * change is undone by a revert, a flagged one by turning the flag off, but a
 * migration that drops data or an infrastructure change is not.
 */
export function assessReversibility(lens: Lens): Reversibility {
  const irreversible: string[] = [];
  let flagged = false;
  let hasDownMigration = false;
  for (const file of lens.files) {
    const added = file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === 'add').map((line) => line.text));
    const removed = file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === 'del').map((line) => line.text));
    if (MIGRATION.test(file.path)) {
      irreversible.push(`Database migration in ${file.path}`);
      if (/\bdown\b|rollback|revert/i.test(added.join('\n')) || /\/down\b|\.down\./.test(file.path)) hasDownMigration = true;
    }
    if (added.some((line) => DESTRUCTIVE.test(line))) irreversible.push(`Destroys data or files in ${file.path}`);
    if (INFRA.test(file.path)) irreversible.push(`Infrastructure or deployment change in ${file.path}`);
    if (PUBLIC_API.test(file.path)) irreversible.push(`Public API contract changed in ${file.path}`);
    if (/(^|\/)package\.json$/.test(file.path) && added.some((line) => VERSION_BUMP.test(line))) irreversible.push(`Package version bumped in ${file.path}; a publish cannot be taken back`);
    if (removed.some((line) => /\b(router|app)\.(get|post|put|patch|delete)\(/.test(line)) && !added.some((line) => /\b(router|app)\.(get|post|put|patch|delete)\(/.test(line))) irreversible.push(`An HTTP route was removed in ${file.path}; clients may depend on it`);
    if (added.some((line) => FLAG.test(line))) flagged = true;
  }
  const undo = ['Revert the merge commit: git revert -m 1 <merge>'];
  if (irreversible.length) {
    if (irreversible.some((reason) => reason.startsWith('Database migration'))) undo.push(hasDownMigration ? 'Run the down migration before reverting the code' : 'Write and run a down migration; none was found in this change');
    return { level: 'irreversible', reasons: irreversible, undo };
  }
  if (flagged) {
    return { level: 'guarded', reasons: ['New behaviour sits behind a feature flag'], undo: ['Turn the feature flag off', ...undo] };
  }
  return { level: 'reversible', reasons: [lens.files.length ? 'Code-only change: a revert restores the previous behaviour' : 'No changes'], undo };
}
