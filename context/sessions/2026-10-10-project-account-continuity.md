# Project folders and account continuity — October 10, 2026

User requirement: link a local folder and name it as a project; retain all chats
created in Review Workspace under that project. Selecting another authenticated
Codex or Claude account must not make local history disappear. Example: Carnage
using GPT-6 switches to Carnage Two in the same visible chat. The user clarified
that importing old external chat histories is not the task.

## Existing behavior retained

Native V2 project/thread persistence already stores app history independently of
provider identity. The project-tree sidebar already exists and reads native
thread shells. Account instances are configured separately in provider settings;
accounts are selected in the composer. Selection takes effect on the next send.
No credentials were accessed, created, copied, exported, or replaced here.

Codex instances with a shared session home and distinct shadow login directories
can resume the same native conversation. Separate Codex homes and separate
Claude config directories use portable context handoff when supported. Both
native Codex and Claude adapters advertise handoff, and ordinary native V2
ChatView unlocks its picker accordingly. A thread without that capability keeps
its existing restriction. Provider-session transition and native handoff logic
are reused unchanged.

Visible history stays in the same app chat even across supported Claude/Codex
switches. A handoff transfers a bounded selection of canonical visible history,
with retrieval references for omitted content. It is not the outgoing provider's
hidden reasoning/tool state or prompt cache and can increase input tokens. No
Obsidian store, summary-model call, learned router or context optimizer was added.

## Changes

- `packages/contracts/src/settings.ts` defaults the existing project-tree view
  on for fresh settings. Saved true/false flags are preserved. Updated existing
  decoding tests cover the default and both saved choices.
- `SettingsPanels.tsx` and `settingsSearch.ts` label the existing setting
  **Project folder sidebar**, searchable by project/folder/chat. Its actual
  location is Settings → General → Legacy features.
- `ChatComposer.tsx` adds **Use [account name]** beside the model picker. It
  selects via the existing guarded `onProviderModelSelect` callback. No direct
  backend switch, message send, authentication mutation or model request occurs.
- `composerProviderState.tsx` selects a unique alternate instance of the same
  Codex/Claude driver, requiring enabled, available, ready, authenticated,
  exact-model availability and existing thread-selection permission. Multiple
  candidates use the picker rather than an arbitrary choice. The control respects
  catalog/send busy states and multi-model drafts.
- Three user guides explain project history, the shortcut, and native resume
  versus portable handoff. Removed stale same-directory-only Claude wording
  that confused native-session isolation with app-chat continuity.

Account selection does not retarget a running turn or an approved immutable
product plan, automatically rerun work, or silently change the chosen model.
Project/thread histories are not filtered by provider account. Settled, closed
and archived chats follow their existing visibility/restoration rules.

## Validation

- Composer provider-state suite: 38 passed, including 11 new alternate-account
  cases covering both drivers, reverse switching, unusable auth/status,
  unavailable/wrong models, native restrictions and ambiguity.
- Project grouping, thread workflow, provider transition/service suites:
  49 passed across four files.
- Settings and settings-search suites: 217 passed across two files.
- Selected deterministic native integration tests: 2 passed; 66 deselected.
  Cases: compatible queued account switch keeps native identity without handoff;
  compact-native portable handoff preserves conversation context.
- Web typecheck, scoped account lint/formatting and delta whitespace check pass.
  Existing React lint warnings remain; no changed-line warnings were reported.
- Final web and contracts typechecks exit 0. Web production build exits 0 in
  2m 49s; server production bundle exits 0. Existing chunk-size warnings remain.
  Strict context handoff check also passes. No repository-wide checks ran.

No browser/native UI, real two-account login, live provider send, user database
migration, commit, push, PR or installer was performed. Runtime tests use fake
adapters and temporary Git/databases; they do not prove vendor authentication or
real subscription usage. Prior Cursor redistribution findings remain unresolved.

## Preservation and continuation

Implementation is in `C:/Users/madha/projects/review-workspace-next` after the
verified upstream slice. HEAD remains `48e06510d` and all work is uncommitted;
the earlier verified integration tree `11dd5f84de8c08f7412cf38837544f1fd3f611ec`
remains a recovery point for the pre-feature source. It does not include this
slice. No worktree was removed and `sources/` remains read-only.

An alternate-index comparison confirms this slice changes exactly the ten
implementation/doc files listed above against the pre-feature source tree.
Private source recovery tree `0980f62572180f007258075ac4546c3b79b3161b` is retained
at `refs/review-workspace/slices/20261010-project-accounts`. The active index
remains empty; no commit was made on the user branch.

Implementation and focused validation are complete. Retain the
authorized-checkpoint plan from `2026-10-10-upstream-completion.md`. Next live
validation requires explicit browser/provider authorization and separate temporary
account homes. Measure handoff usage before claiming any savings or cache parity.
