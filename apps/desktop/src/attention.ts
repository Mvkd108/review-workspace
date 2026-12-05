/** What the dock badge and notifications need from the host's project list. */
export interface ProjectCounts {
  project: { id: string; name: string };
  counts: { needsYou: number; runningAgents: number };
  topNeedsYou?: { title?: string; reason?: string; summary?: string };
}

export interface AttentionSummary {
  needsYou: number;
  runningAgents: number;
  /** Projects whose needs-you count rose since the last reading, with how many new items. */
  rose: { name: string; added: number; top?: string }[];
}

/** Compare two readings of the project list. Only increases notify; a cleared item never does. */
export function summarize(projects: ProjectCounts[], previous: Map<string, number> | undefined): AttentionSummary {
  const rose: AttentionSummary['rose'] = [];
  for (const { project, counts, topNeedsYou } of projects) {
    const before = previous?.get(project.id);
    if (previous && counts.needsYou > (before ?? 0)) {
      const top = topNeedsYou?.title ?? topNeedsYou?.summary ?? topNeedsYou?.reason;
      rose.push({ name: project.name, added: counts.needsYou - (before ?? 0), ...(top ? { top } : {}) });
    }
  }
  return {
    needsYou: projects.reduce((sum, item) => sum + item.counts.needsYou, 0),
    runningAgents: projects.reduce((sum, item) => sum + item.counts.runningAgents, 0),
    rose,
  };
}

export function countsById(projects: ProjectCounts[]): Map<string, number> {
  return new Map(projects.map((item) => [item.project.id, item.counts.needsYou]));
}

/** One line for a notification. */
export function notificationText(rose: AttentionSummary['rose']): { title: string; body: string } | undefined {
  if (rose.length === 0) return undefined;
  const added = rose.reduce((sum, item) => sum + item.added, 0);
  const title = `${added} new thing${added === 1 ? '' : 's'} need${added === 1 ? 's' : ''} you`;
  const body = rose.length === 1
    ? `${rose[0]!.name}${rose[0]!.top ? `: ${rose[0]!.top}` : ''}`
    : rose.map((item) => `${item.name} (${item.added})`).join(', ');
  return { title, body };
}
