import { useEffect, useMemo } from 'react';
import { ACCENT_TILE, MAX_STRANDS, confluence, dataUrl } from './mark';

/**
 * The live mark: one strand per agent at work (resting when none), and a dot
 * when something needs you. Drawn in the current accent through CSS variables.
 */
export function BrandMark({ agents = 0, needsYou = 0 }: { agents?: number; needsYou?: number }) {
  const svg = useMemo(() => confluence({ bg: 'var(--accent)', fg: 'var(--on-accent)', strands: agents, needsYou: needsYou > 0 }), [agents, needsYou]);
  const label = `Review Workspace: ${agents ? `${agents} agent${agents === 1 ? '' : 's'} working` : 'no agents working'}${needsYou ? `, ${needsYou} need${needsYou === 1 ? 's' : ''} you` : ''}`;
  return <span className="brand-logo" role="img" aria-label={label} title={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Keep the browser tab's icon in step with the workspace: agents, needs-you, accent, and theme. */
export function useLiveFavicon(agents: number, needsYou: number, accent: string, theme: string) {
  useEffect(() => {
    const palette = ACCENT_TILE[theme === 'dark' ? 'dark' : 'light'][accent] ?? ACCENT_TILE.light.forest!;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/svg+xml';
    link.href = dataUrl(confluence({ ...palette, strands: Math.min(MAX_STRANDS, agents), needsYou: needsYou > 0 }));
  }, [agents, needsYou, accent, theme]);
}
