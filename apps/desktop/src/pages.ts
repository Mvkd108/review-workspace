/** Small self-contained pages shown before the host serves, or if it cannot. */

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

function page(dark: boolean, body: string): string {
  const [bg, ink, muted, line] = dark ? ['#12110f', '#ece8e1', '#a29d94', '#2c2a26'] : ['#f6f4ef', '#1d1c1a', '#6b675f', '#e2ded5'];
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Review Workspace</title><style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:${bg};color:${ink};font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{max-width:720px;padding:32px;display:grid;gap:14px;justify-items:center;text-align:center}
    h1{margin:0;font:500 24px Georgia,serif} p{margin:0;color:${muted}}
    pre{justify-self:stretch;text-align:left;max-height:320px;overflow:auto;padding:12px;border:1px solid ${line};border-radius:8px;font:11px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;color:${ink}}
    .grid{display:grid;grid-template-columns:repeat(5,10px);gap:3px}.grid i{width:10px;height:10px;border-radius:2px;background:${ink};opacity:.15;animation:p 1.4s ease-in-out infinite}
    .grid i:nth-child(13){background:#e0533f;opacity:1}
    @keyframes p{50%{opacity:.6}} @media (prefers-reduced-motion:reduce){.grid i{animation:none}}
  </style></head><body><main>${body}</main></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

export function loadingPage(dark: boolean): string {
  const cells = Array.from({ length: 25 }, (_, index) => `<i style="animation-delay:${(index % 5) * 0.08 + Math.floor(index / 5) * 0.08}s"></i>`).join('');
  return page(dark, `<div class="grid" aria-hidden="true">${cells}</div><h1>Starting your workspace</h1><p>Finding your tools and starting the host…</p>`);
}

export function errorPage(title: string, detail: string, log: string, logFile: string | undefined, dark: boolean): string {
  return page(dark, `<h1>${escape(title)}</h1><p>${escape(detail)}</p>${log ? `<pre>${escape(log)}</pre>` : ''}<p>Try <strong>File → Restart Workspace</strong>. ${logFile ? `The full log is at <code>${escape(logFile)}</code> (<strong>Help → Open Workspace Log</strong>).` : ''}</p>`);
}
