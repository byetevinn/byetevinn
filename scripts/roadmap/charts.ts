import type { BurnupSnapshot } from './schema.js';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderBaseChart(
  title: string,
  subtitle: string,
  snapshots: readonly BurnupSnapshot[],
  mode: 'burnup' | 'burndown',
): string {
  const W = 720;
  const H = 260;
  const x0 = 64;
  const y0 = 68;
  const pw = 612;
  const ph = 132;
  const maxY = Math.max(1, ...snapshots.map((s) => s.totalPoints));
  const singlePoint = snapshots.length === 1;

  const yOf = (val: number) => y0 + ph - (val / maxY) * ph;
  const xOf = (idx: number) =>
    snapshots.length === 1 ? x0 + pw / 2 : x0 + (idx / (snapshots.length - 1)) * pw;

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(title)}">`,
    `<rect width="${W}" height="${H}" rx="10" fill="#0d1117" stroke="#30363d"/>`,
    `<text x="24" y="30" fill="#e6edf3" font-family="system-ui,sans-serif" font-size="15" font-weight="600">${esc(title)}</text>`,
    `<text x="24" y="48" fill="#8b949e" font-family="system-ui,sans-serif" font-size="11">${esc(subtitle)}</text>`,
  ];

  for (const frac of [0, 0.5, 1]) {
    const val = Math.round(maxY * frac);
    const y = yOf(val);
    lines.push(
      `<line x1="${x0}" y1="${y.toFixed(1)}" x2="${x0 + pw}" y2="${y.toFixed(1)}" stroke="#21262d" stroke-dasharray="3 3"/>`,
      `<text x="${x0 - 8}" y="${(y + 4).toFixed(1)}" fill="#8b949e" font-family="system-ui,sans-serif" font-size="10" text-anchor="end">${val}</text>`,
    );
  }

  const ptsScope = snapshots.map((s, i) => `${xOf(i).toFixed(1)},${yOf(s.totalPoints).toFixed(1)}`);
  const ptsPrimary = snapshots.map(
    (s, i) =>
      `${xOf(i).toFixed(1)},${yOf(mode === 'burnup' ? s.donePoints : s.remainingPoints).toFixed(1)}`,
  );

  if (!singlePoint) {
    if (mode === 'burnup') {
      lines.push(
        `<polyline fill="none" stroke="#8b949e" stroke-width="2" stroke-dasharray="4 3" points="${ptsScope.join(' ')}"/>`,
      );
    }
    const stroke = mode === 'burnup' ? '#3fb950' : '#58a6ff';
    lines.push(
      `<polyline fill="none" stroke="${stroke}" stroke-width="2.5" points="${ptsPrimary.join(' ')}"/>`,
    );
  }

  snapshots.forEach((s, i) => {
    const x = xOf(i);
    const primaryVal = mode === 'burnup' ? s.donePoints : s.remainingPoints;
    const primaryColor = mode === 'burnup' ? '#3fb950' : '#58a6ff';
    const label =
      mode === 'burnup'
        ? `${s.donePoints} / ${s.totalPoints} SP`
        : `${s.remainingPoints} SP restantes`;
    if (mode === 'burnup') {
      lines.push(
        `<circle cx="${x.toFixed(1)}" cy="${yOf(s.totalPoints).toFixed(1)}" r="4.5" fill="#8b949e"/>`,
      );
    }
    const sameDayCount = snapshots.filter((x) => x.date === s.date).length;
    const axisLabel =
      sameDayCount > 1 && s.observedAt ? `${s.date} ${s.observedAt.slice(11, 16)}Z` : s.date;
    lines.push(
      `<circle cx="${x.toFixed(1)}" cy="${yOf(primaryVal).toFixed(1)}" r="5" fill="${primaryColor}"/>`,
      `<text x="${x.toFixed(1)}" y="${(yOf(primaryVal) - 10).toFixed(1)}" fill="#e6edf3" font-family="system-ui,sans-serif" font-size="11" font-weight="600" text-anchor="middle">${esc(label)}</text>`,
      `<text x="${x.toFixed(1)}" y="${y0 + ph + 18}" fill="#8b949e" font-family="system-ui,sans-serif" font-size="10" text-anchor="middle">${esc(axisLabel)}</text>`,
    );
  });

  const footer = singlePoint
    ? 'Baseline inicial (1 ponto observado) — série histórica insuficiente para tendência; sem prazo ou ideal line.'
    : `${snapshots.length} pontos observados — sem curva ideal sem prazo aprovado.`;
  lines.push(
    `<text x="24" y="${H - 14}" fill="#8b949e" font-family="system-ui,sans-serif" font-size="10">${esc(footer)}</text>`,
    '</svg>',
  );
  return lines.join('\n') + '\n';
}

export function renderBurnupSvg(snapshots: readonly BurnupSnapshot[]): string {
  return renderBaseChart(
    'Roadmap v2 — Burnup (Escopo vs. Concluído em SP)',
    'Governança interna (fora de generated/ e preview) · Fibonacci SP',
    snapshots,
    'burnup',
  );
}

export function renderBurndownSvg(snapshots: readonly BurnupSnapshot[]): string {
  return renderBaseChart(
    'Roadmap v2 — Burndown (SP Restantes)',
    'Governança interna (fora de generated/ e preview) · Fibonacci SP',
    snapshots,
    'burndown',
  );
}
