# 2026-10-30 — UI polish round and harness research

## UI (review-workspace-next, apps/web)
- Overview title set to 32px/650 and max-width 30ch, so the headline fits on one line.
- The identity pills became a single grey line: provider · model · framework · task · run.
- The generic next-action button is hidden when Approve plan or Accept is already shown.
- Hyphenated pipeline and step values are shown in plain words.
- The secondary and context grids use auto-fit (min 320px), so a lone card fills the width.
- When there are zero agent claims, a one-line note replaces the claims box and evidence spans the full width.
- Checked with screenshots of the awaiting-approval and large-change fixtures (light and dark): no page errors.
- Web tests 164/164 pass; tsc is clean. Web and server rebuilt and staged.
- The temporary `rw-preview` route was removed and `routeTree.gen.ts` was restored.

## Harness research (summary)
- Claude Code and Codex lead the agent benchmarks; the harness alone moves scores by only a few points.
- Parallel-agent tools (Conductor, Firebender, Agent Workspace, …) treat review as a diff viewer over worktrees.
- Our positioning: a harness-agnostic trust layer.
  - Git-authoritative evidence custody; claims are never proof.
  - Layouts are checked against safety rules.
  - Review by a different model family.
  - A single-writer merge queue.
  - Cost per accepted change.

## Not done
- The inner tabs (Templates, Usage, Worktrees, New task) were not recomposed or captured.

## Inner tabs (same day, second slice)
- Worktrees: removed the duplicate project rail, since the sidebar already lists projects. Worktrees are now quiet rows showing:
  - folder name;
  - branch · short head;
  - changed count, coloured amber;
  - "N ahead, M behind" or "in sync";
  - an Archive/Restore button.

  Attention appears only when non-empty, with an amber edge. Runs are rows. `ProjectsPanel` no longer takes `selectedProjectId`/`onSelectProject`.
- Templates: providers are one compact list (Ready/Error in colour), and disabled providers collapse into a single "Off in settings: …" line. Builder cards share the surface style. Task types are shown in plain words.
- Usage: the fine-print methodology moved into a "How the comparison is judged" disclosure. Cards share the surface style.
- New task: unchanged (already clean).
- Tests 164/164 pass; tsc is clean. Screenshots were taken in sandbox rw-home5. Web and server rebuilt and staged.
