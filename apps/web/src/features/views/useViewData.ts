import { useCallback, useEffect, useState } from 'react';
import type { AttentionQueue, Brief, Policy, ProjectMap, ProjectOverview, ProjectSummary, TrackRecord, Widget, WidgetType } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';

/** Everything the widgets of one view need, fetched once per refresh and shared between them. */
export interface ViewData {
  summaries: ProjectSummary[];
  overviews: Map<string, ProjectOverview>;
  queue: AttentionQueue | null;
  brief: Brief | null;
  records: TrackRecord[];
  rules: Policy[];
  maps: Map<string, ProjectMap>;
}

const EMPTY: ViewData = { summaries: [], overviews: new Map(), queue: null, brief: null, records: [], rules: [], maps: new Map() };
const OVERVIEW_TYPES: ReadonlySet<WidgetType> = new Set(['tasks', 'agents', 'activity', 'orchestrator', 'changes']);
const QUEUE_TYPES: ReadonlySet<WidgetType> = new Set(['attention', 'stats', 'changes']);

/** The projects a widget covers: its own project, or every project. */
export function scope(widget: Widget, summaries: readonly ProjectSummary[]): string[] {
  return widget.filter.projectId ? [widget.filter.projectId] : summaries.map((summary) => summary.project.id);
}

export function useViewData(widgets: readonly Widget[], refreshKey: number) {
  const api = useApi();
  const [data, setData] = useState<ViewData>(EMPTY);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const signature = widgets.map((widget) => `${widget.type}:${widget.filter.projectId ?? '*'}`).join('|');

  const load = useCallback(async () => {
    const types = new Set(widgets.map((widget) => widget.type));
    try {
      const summaries = await api.projects();
      const wanted = (pick: ReadonlySet<WidgetType> | WidgetType) => new Set(widgets
        .filter((widget) => (typeof pick === 'string' ? widget.type === pick : pick.has(widget.type)))
        .flatMap((widget) => scope(widget, summaries)));
      const overviewIds = wanted(OVERVIEW_TYPES);
      const mapIds = wanted('radar');
      const [overviews, maps, queue, brief, records, rules] = await Promise.all([
        Promise.all([...overviewIds].map((id) => api.project(id).catch(() => null))),
        Promise.all([...mapIds].map((id) => api.projectMap(id).catch(() => null))),
        [...types].some((type) => QUEUE_TYPES.has(type)) ? api.attention() : Promise.resolve(null),
        types.has('stats') ? api.brief() : Promise.resolve(null),
        types.has('track-records') ? api.trackRecords() : Promise.resolve([]),
        types.has('house-rules') ? api.policies() : Promise.resolve([]),
      ]);
      setData({
        summaries,
        overviews: new Map(overviews.filter((item): item is ProjectOverview => Boolean(item)).map((item) => [item.project.id, item])),
        maps: new Map(maps.filter((item): item is ProjectMap => Boolean(item)).map((item) => [item.projectId, item])),
        queue,
        brief,
        records,
        rules,
      });
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoaded(true);
    }
  }, [api, signature]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(); }, [load, refreshKey]);
  return { data, error, loaded, reload: load };
}
