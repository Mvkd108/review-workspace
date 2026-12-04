import type { Preferences, ViewSpec, ViewTemplate, Widget, WidgetCatalogEntry, WidgetType } from '@review-workspace/schema';

/** A copy of the host's widget catalog, for the fixture harness. */
export const DEMO_CATALOG: WidgetCatalogEntry[] = [
  { type: 'stats', title: 'At a glance', description: 'Headline numbers.', filters: ['projectId', 'metrics'], defaultSpan: 3 },
  { type: 'attention', title: 'Needs you', description: 'Changes sorted into needs-you, audit sample, and cleared, with the reasons.', filters: ['projectId', 'dispositions', 'limit'], defaultSpan: 2 },
  { type: 'changes', title: 'Changes', description: 'Active changes with their merge readiness.', filters: ['projectId', 'flaggedOnly', 'limit'], defaultSpan: 2 },
  { type: 'tasks', title: 'Tasks', description: 'Tasks by status with their agent and contract.', filters: ['projectId', 'statuses', 'limit'], defaultSpan: 2 },
  { type: 'agents', title: 'Agents', description: 'Agents and what they are working on.', filters: ['projectId', 'provider', 'limit'], defaultSpan: 1 },
  { type: 'activity', title: 'Activity', description: 'The shared board feed.', filters: ['projectId', 'limit'], defaultSpan: 1 },
  { type: 'map', title: 'Map', description: 'The code as territory.', filters: ['projectId'], defaultSpan: 3 },
  { type: 'radar', title: 'Collision radar', description: 'Branches that conflict or overlap.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'track-records', title: 'Track records', description: 'How each provider performs by kind of work.', filters: ['provider'], defaultSpan: 2 },
  { type: 'house-rules', title: 'House rules', description: 'Rules learned from review.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'orchestrator', title: 'Orchestrator', description: 'Talk to a project’s orchestrator.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'note', title: 'Note', description: 'Your own text.', filters: ['text'], defaultSpan: 1 },
];

const span = (type: WidgetType) => DEMO_CATALOG.find((entry) => entry.type === type)!.defaultSpan;
export const w = (type: WidgetType, title: string, filter: Widget['filter'] = {}, width?: 1 | 2 | 3): Omit<Widget, 'id'> => ({ type, title, span: width ?? span(type), filter });

export const DEMO_TEMPLATES: ViewTemplate[] = [
  { id: 'morning-triage', name: 'Morning triage', forWhom: 'starting the day across every product', description: 'What needs you, what to audit, who is working, and what happened overnight.', widgets: [
    w('stats', 'Since you looked', { metrics: ['needs-you', 'cleared', 'turns', 'adversary-breaks'] }), w('attention', 'Needs you', { dispositions: ['needs-you'] }, 2), w('agents', 'Agents at work'), w('attention', 'Audit sample', { dispositions: ['audit'] }, 2), w('activity', 'Overnight'),
  ] },
  { id: 'swarm-control', name: 'Swarm control', forWhom: 'running many agents at once', description: 'Every agent, the orchestrator, work in flight, and collisions before they happen.', widgets: [
    w('stats', 'Swarm', { metrics: ['running-agents', 'open-tasks', 'turns'] }), w('agents', 'All agents', {}, 2), w('orchestrator', 'Orchestrator'), w('tasks', 'In flight', { statuses: ['in-progress', 'blocked'] }, 2), w('radar', 'Collisions'),
  ] },
  { id: 'integrity-watch', name: 'Test integrity watch', forWhom: 'catching agents that game their checks', description: 'Changes with problems, adversary breaks, and who keeps doing it.', widgets: [
    w('stats', 'Integrity', { metrics: ['contracts-violated', 'adversary-breaks', 'rules-learned'] }), w('changes', 'Changes with problems', { flaggedOnly: true }, 2), w('house-rules', 'House rules'), w('track-records', 'Who games checks', {}, 3),
  ] },
  { id: 'blank', name: 'Blank canvas', forWhom: 'building your own from scratch', description: 'One note. Add widgets by asking or customizing.', widgets: [w('note', 'Start here', { text: 'Ask for what you want in the bar above.' }, 3)] },
];

export const DEMO_PREFERENCES: Preferences = { theme: 'light', density: 'comfortable', accent: 'forest', home: 'mission' };

const KEYWORDS: [RegExp, WidgetType, string][] = [
  [/needs? me|needs? you|attention|decide/i, 'attention', 'Needs you'],
  [/agents?|swarm|who.?s working/i, 'agents', 'Agents'],
  [/tasks?|blocked|in flight/i, 'tasks', 'Tasks'],
  [/feed|activity|happened/i, 'activity', 'Activity'],
  [/map|territory/i, 'map', 'Map'],
  [/collisions?|conflicts?|radar/i, 'radar', 'Collisions'],
  [/records?|providers?/i, 'track-records', 'Track records'],
  [/rules?/i, 'house-rules', 'House rules'],
  [/orchestrator/i, 'orchestrator', 'Orchestrator'],
  [/numbers|stats|glance/i, 'stats', 'At a glance'],
  [/changes?|gamed|problems/i, 'changes', 'Changes'],
];

/** A small stand-in for the host's composer: enough to demonstrate asking for a view. */
export function demoCompose(prompt: string, current?: ViewSpec): { widgets: Omit<Widget, 'id'>[] | Widget[]; understood: string[]; edited: boolean } {
  if (current && /^(remove|hide|drop)\b/i.test(prompt.trim())) {
    const match = KEYWORDS.find(([pattern]) => pattern.test(prompt));
    if (match) return { widgets: current.widgets.filter((widget) => widget.type !== match[1]), understood: [`Removed ${match[2].toLowerCase()}`], edited: true };
  }
  if (current && /^(add|show)\b/i.test(prompt.trim())) {
    const found = KEYWORDS.filter(([pattern]) => pattern.test(prompt));
    if (found.length) return { widgets: [...current.widgets, ...found.map(([, type, title]) => w(type, title))], understood: found.map(([, , title]) => `Added ${title.toLowerCase()}`), edited: true };
  }
  const found = KEYWORDS.filter(([pattern]) => pattern.test(prompt));
  if (found.length === 0) return { widgets: [w('stats', 'At a glance'), w('attention', 'Needs you'), w('agents', 'Agents')], understood: ['Nothing specific recognised: an overview'], edited: false };
  return { widgets: found.map(([, type, title]) => w(type, title)), understood: found.map(([, , title]) => title), edited: false };
}
