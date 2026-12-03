/**
 * The report of a run as a page (step 2.11): `report.html` next to the CSV files — the curves of
 * population by world, the share of families alive by year, births and deaths, deaths by cause,
 * the pyramid of ages at the end, and the headline numbers of the stage (GDD §15.2). One file, no
 * scripts or libraries: inline SVG; hovering a mark shows its numbers (`<title>`).
 *
 * A pure function of the run's results (tested in ./html.test.ts); deterministic but for the
 * timing it quotes.
 */
import { AGE_BANDS } from '../../src/sim/metrics.ts';
import type { MetricValue } from '../../src/sim/stats.ts';
import type { Summary } from './report.ts';
import { formatNumber } from './report.ts';
import type { WorldRun } from './run.ts';

/** The goals of stage 2 (GDD §14.3, step 2.11). */
export const GOALS = { alivePercent: 70, population: { min: 15, max: 40 }, secondsPer100: 30 };

/** Causes of death, in the order of the chart: metric id, name. */
const CAUSES: readonly (readonly [string, string])[] = [
  ['deaths_old_age', 'старость'],
  ['deaths_childhood', 'детская хворь'],
  ['deaths_childbirth', 'роды'],
  ['deaths_cold', 'холод'],
  ['deaths_hunger', 'голод'],
  ['deaths_thirst', 'жажда'],
];

const COLORS = {
  surface: '#ffffff',
  text: '#191919',
  muted: '#666666',
  grid: '#e6e6e6',
  series1: '#257de0',
  series2: '#f47230',
  series3: '#00b894',
  world: '#b6c3d1',
  goal: '#e8f5ec',
  goalLine: '#008a17',
  bad: '#ec4647',
};

function esc(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** A number for the page: «14,1». */
function num(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : formatNumber(value);
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${formatNumber(Math.round((100 * part) / whole))} %` : '—';
}

/** The value of metric `id` in the year `year` of a run (null — the run has no such year). */
function yearValue(run: WorldRun, year: number, id: string): MetricValue {
  // A year may come in two rows (the family died mid-year): the last one is its end.
  const rows = run.yearRows.filter((r) => r.year === year);
  return rows.at(-1)?.values[id] ?? null;
}

/** Rounded «nice» top of an axis for values up to `max`. */
function niceTop(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * power >= max) return step * power;
  }
  return 10 * power;
}

interface Frame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const FRAME: Frame = { width: 640, height: 260, left: 44, right: 16, top: 16, bottom: 32 };

/** Axes of a chart over years 1…`years` and values 0…`top`: grid, ticks, labels. */
function axes(frame: Frame, years: number, top: number, unit = ''): string {
  const { width, height, left, right, top: t, bottom } = frame;
  const plotW = width - left - right;
  const plotH = height - t - bottom;
  const parts: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const value = (top * i) / 4;
    const y = t + plotH - (plotH * i) / 4;
    parts.push(
      `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="${COLORS.grid}" stroke-width="1"/>`,
      `<text x="${left - 6}" y="${y + 4}" text-anchor="end" class="tick">${num(value)}${unit}</text>`,
    );
  }
  const step = years <= 20 ? 5 : years <= 60 ? 10 : 20;
  for (let year = 0; year <= years; year += step) {
    const x = left + (plotW * year) / years;
    parts.push(
      `<text x="${x}" y="${height - bottom + 18}" text-anchor="middle" class="tick">${year}</text>`,
    );
  }
  parts.push(
    `<text x="${width - right}" y="${height - 4}" text-anchor="end" class="tick">год мира</text>`,
  );
  return parts.join('');
}

/** An SVG polyline through `points` (year, value) on the frame. */
function line(
  frame: Frame,
  years: number,
  top: number,
  points: readonly (readonly [number, number])[],
  color: string,
  width: number,
  title?: string,
): string {
  const { left, right, top: t, bottom } = frame;
  const plotW = frame.width - left - right;
  const plotH = frame.height - t - bottom;
  const d = points
    .map(([year, value]) => {
      const x = left + (plotW * year) / years;
      const y = t + plotH - (plotH * Math.min(value, top)) / top;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const tip = title ? `<title>${esc(title)}</title>` : '';
  return `<polyline points="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round">${tip}</polyline>`;
}

/** Invisible columns over each year that show its numbers on hover. */
function hoverColumns(frame: Frame, years: number, tip: (year: number) => string): string {
  const { left, right, top, bottom } = frame;
  const plotW = frame.width - left - right;
  const w = plotW / years;
  const parts: string[] = [];
  for (let year = 1; year <= years; year++) {
    const x = left + (plotW * (year - 0.5)) / years;
    parts.push(
      `<rect class="hover" x="${(x - w / 2).toFixed(1)}" y="${top}" width="${w.toFixed(1)}" height="${frame.height - top - bottom}"><title>${esc(tip(year))}</title></rect>`,
    );
  }
  return parts.join('');
}

function svg(frame: Frame, body: string, label: string): string {
  return `<svg viewBox="0 0 ${frame.width} ${frame.height}" width="${frame.width}" height="${frame.height}" role="img" aria-label="${esc(label)}">${body}</svg>`;
}

/** Horizontal bars: label, value; values written at the ends. */
function bars(
  rows: readonly (readonly [string, number])[],
  unit: string,
  color: string,
  label: string,
): string {
  const width = 640;
  const left = 150;
  const right = 70;
  const barH = 18;
  const gap = 8;
  const height = rows.length * (barH + gap) + gap;
  const top = niceTop(Math.max(...rows.map(([, v]) => v), 0));
  const parts = rows.map(([name, value], i) => {
    const y = gap + i * (barH + gap);
    const w = Math.max(value > 0 ? 2 : 0, ((width - left - right) * value) / top);
    return [
      `<text x="${left - 8}" y="${y + barH / 2 + 4}" text-anchor="end" class="label">${esc(name)}</text>`,
      `<rect x="${left}" y="${y}" width="${w.toFixed(1)}" height="${barH}" rx="4" fill="${color}"><title>${esc(`${name}: ${num(value)}${unit}`)}</title></rect>`,
      `<text x="${left + w + 6}" y="${y + barH / 2 + 4}" class="value">${num(value)}${unit}</text>`,
    ].join('');
  });
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}">${parts.join('')}</svg>`;
}

/** The page of the run. */
export function htmlReport(summary: Summary, runs: readonly WorldRun[]): string {
  const sorted = [...runs].filter((run) => run.status !== 'error').sort((a, b) => a.seed - b.seed);
  const years = summary.params.years;
  const total = sorted.length;
  const aliveAt = (year: number) =>
    sorted.filter((run) => (yearValue(run, year, 'alive') ?? 0) > 0).length;
  const lastYear = years;
  const alive = sorted.filter((run) => run.status === 'ok');
  const population = alive.map((run) => run.totals.population ?? 0);
  const inGoal = population.filter(
    (p) => p >= GOALS.population.min && p <= GOALS.population.max,
  ).length;
  const mean = (values: readonly number[]) =>
    values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const absurd = sorted.reduce((sum, run) => sum + (run.totals.deaths_mind ?? 0), 0);
  const deaths = sorted.reduce((sum, run) => sum + (run.totals.deaths ?? 0), 0);
  const speed = summary.timing.yearsPerSecond?.mean ?? null;
  const secondsPer100 = speed ? 100 / speed : null;
  const slowest = summary.timing.yearsPerSecond?.min ?? null;

  // Population by year: every world thin, the mean thick, the goal band shaded.
  const popTop = niceTop(
    Math.max(
      GOALS.population.max,
      ...sorted.flatMap((run) => run.yearRows.map((r) => r.values.population ?? 0)),
    ),
  );
  const { left, right, top: t, bottom } = FRAME;
  const plotW = FRAME.width - left - right;
  const plotH = FRAME.height - t - bottom;
  const yOf = (value: number, top: number) => t + plotH - (plotH * value) / top;
  const band = `<rect x="${left}" y="${yOf(GOALS.population.max, popTop)}" width="${plotW}" height="${yOf(GOALS.population.min, popTop) - yOf(GOALS.population.max, popTop)}" fill="${COLORS.goal}"/>`;
  const perYear = (id: string) =>
    Array.from({ length: years }, (_, i) => {
      const values = sorted.map((run) => yearValue(run, i + 1, id) ?? 0);
      return mean(values) ?? 0;
    });
  const meanPop = perYear('population');
  const worldLines = sorted
    .map((run) =>
      line(
        FRAME,
        years,
        popTop,
        Array.from(
          { length: years },
          (_, i) => [i + 1, yearValue(run, i + 1, 'population') ?? 0] as const,
        ),
        COLORS.world,
        1,
        `мир ${run.seed}: ${run.status === 'extinct' ? 'вымер' : `${num(run.totals.population ?? 0)} жителей к концу`}`,
      ),
    )
    .join('');
  const populationChart = svg(
    FRAME,
    band +
      axes(FRAME, years, popTop) +
      worldLines +
      line(
        FRAME,
        years,
        popTop,
        meanPop.map((v, i) => [i + 1, v] as const),
        COLORS.series1,
        2.5,
      ) +
      `<text x="${left + 6}" y="${yOf(GOALS.population.max, popTop) + 14}" class="goal">цель ${GOALS.population.min}–${GOALS.population.max}</text>` +
      hoverColumns(
        FRAME,
        years,
        (year) =>
          `год ${year}: в среднем ${num(meanPop[year - 1]!)} жителей; живых родов ${aliveAt(year)} из ${total}`,
      ),
    'Население по годам',
  );

  // The share of families alive by year.
  const alivePct = Array.from({ length: years }, (_, i) =>
    total > 0 ? (100 * aliveAt(i + 1)) / total : 0,
  );
  const goalY = yOf(GOALS.alivePercent, 100);
  const aliveChart = svg(
    FRAME,
    axes(FRAME, years, 100, ' %') +
      `<line x1="${left}" x2="${FRAME.width - right}" y1="${goalY}" y2="${goalY}" stroke="${COLORS.goalLine}" stroke-dasharray="4 4" stroke-width="1.5"/>` +
      `<text x="${left + 6}" y="${goalY + 14}" class="goal">цель — не меньше ${GOALS.alivePercent} %</text>` +
      line(
        FRAME,
        years,
        100,
        alivePct.map((v, i) => [i + 1, v] as const),
        COLORS.series1,
        2.5,
      ) +
      hoverColumns(FRAME, years, (year) => `год ${year}: живы ${aliveAt(year)} из ${total} родов`),
    'Доля живых родов по годам',
  );

  // Births and deaths per world by year.
  const births = perYear('births');
  const died = perYear('deaths');
  const came = perYear('wanderers');
  const flowTop = niceTop(Math.max(...births, ...died, ...came, 0.1));
  const flowChart = svg(
    FRAME,
    axes(FRAME, years, flowTop) +
      line(
        FRAME,
        years,
        flowTop,
        births.map((v, i) => [i + 1, v] as const),
        COLORS.series1,
        2,
      ) +
      line(
        FRAME,
        years,
        flowTop,
        died.map((v, i) => [i + 1, v] as const),
        COLORS.series2,
        2,
      ) +
      line(
        FRAME,
        years,
        flowTop,
        came.map((v, i) => [i + 1, v] as const),
        COLORS.series3,
        2,
      ) +
      hoverColumns(
        FRAME,
        years,
        (year) =>
          `год ${year}: родилось ${num(births[year - 1]!)}, умерло ${num(died[year - 1]!)}, пришло ${num(came[year - 1]!)} на мир`,
      ),
    'Рождения и смерти по годам',
  );

  const causeRows = CAUSES.map(
    ([id, name]) => [name, mean(sorted.map((run) => run.totals[id] ?? 0)) ?? 0] as const,
  );
  const causeChart = bars(
    [
      ...causeRows,
      ['нелепые (ошибка ИИ)', mean(sorted.map((run) => run.totals.deaths_mind ?? 0)) ?? 0],
    ],
    '',
    COLORS.series1,
    'Смерти по причинам, на мир',
  );

  const pyramid = bars(
    [...AGE_BANDS]
      .reverse()
      .map(
        ([id, name]) =>
          [`${name} лет`, mean(alive.map((run) => run.totals[id] ?? 0)) ?? 0] as const,
      ),
    '',
    COLORS.series1,
    'Возрастная пирамида на конец',
  );

  const mark = (ok: boolean) => (ok ? '<span class="ok">✓</span>' : '<span class="no">✗</span>');
  const aliveEnd = aliveAt(lastYear);
  const popMean = mean(population);
  const rows: [string, string, string][] = [
    ['Миров', `${total} × ${years} лет`, ''],
    ...(years >= 50
      ? [
          [
            'Живы к 50-му году',
            `${aliveAt(50)} из ${total} (${percent(aliveAt(50), total)})`,
            '',
          ] as [string, string, string],
        ]
      : []),
    [
      `Живы к ${lastYear}-му году`,
      `${aliveEnd} из ${total} (${percent(aliveEnd, total)})`,
      mark(total > 0 && (100 * aliveEnd) / total >= GOALS.alivePercent),
    ],
    [
      'Жителей в живых родах к концу',
      `${num(popMean)} (от ${num(population.length ? Math.min(...population) : null)} до ${num(population.length ? Math.max(...population) : null)})`,
      mark(popMean !== null && popMean >= GOALS.population.min && popMean <= GOALS.population.max),
    ],
    [
      `Из них в цели ${GOALS.population.min}–${GOALS.population.max}`,
      `${inGoal} из ${alive.length} (${percent(inGoal, alive.length)})`,
      '',
    ],
    ['Нелепых смертей (ошибка ИИ)', `${num(absurd)} из ${num(deaths)} смертей`, mark(absurd === 0)],
    [
      'Сто лет одного мира, с',
      secondsPer100 === null
        ? '—'
        : `${num(secondsPer100)} в среднем (медленнее всех — ${num(slowest ? 100 / slowest : null)})`,
      mark(secondsPer100 !== null && secondsPer100 <= GOALS.secondsPer100),
    ],
  ];
  const table = rows
    .map(
      ([name, value, ok]) => `<tr><th>${esc(name)}</th><td>${esc(value)}</td><td>${ok}</td></tr>`,
    )
    .join('');

  const worldsTable = sorted
    .map(
      (run) =>
        `<tr><td>${run.seed}</td><td>${run.status === 'extinct' ? `вымер на ${run.years + 1}-м году` : 'жив'}</td><td>${num(run.totals.population ?? 0)}</td><td>${num(run.totals.births ?? 0)}</td><td>${num(run.totals.deaths ?? 0)}</td><td>${num(run.totals.deaths_mind ?? 0)}</td><td>${num(run.timing.yearsPerSecond)}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Прогоны: ${total} миров × ${years} лет</title>
<style>
  body { font: 14px/1.45 system-ui, sans-serif; color: ${COLORS.text}; background: #f6f6f4; margin: 0; padding: 24px; }
  main { max-width: 1340px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  .sub { color: ${COLORS.muted}; margin: 0 0 16px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(560px, 1fr)); gap: 16px; }
  .card { background: ${COLORS.surface}; border-radius: 8px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
  .card p { color: ${COLORS.muted}; margin: 4px 0 0; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid ${COLORS.grid}; font-weight: normal; }
  th { color: ${COLORS.muted}; }
  .ok { color: ${COLORS.goalLine}; font-weight: bold; }
  .no { color: ${COLORS.bad}; font-weight: bold; }
  svg { display: block; width: 100%; height: auto; }
  .tick { font-size: 11px; fill: ${COLORS.muted}; }
  .label { font-size: 12px; fill: ${COLORS.text}; }
  .value { font-size: 12px; fill: ${COLORS.text}; }
  .goal { font-size: 11px; fill: ${COLORS.goalLine}; }
  .hover { fill: transparent; }
  .hover:hover { fill: rgba(0,0,0,.05); }
  .legend { display: flex; gap: 16px; font-size: 12px; color: ${COLORS.muted}; margin-bottom: 4px; }
  .legend i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 6px; }
  .worlds { max-height: 260px; overflow: auto; }
</style>
</head>
<body>
<main>
<h1>Прогоны без графики: ${total} миров × ${years} лет</h1>
<p class="sub">${esc(summary.command)} · ${esc(summary.startedAt.slice(0, 10))} · отпечаток ${esc(summary.fingerprint)}</p>
<div class="grid">
<section class="card"><h2>Итог этапа 2</h2><table>${table}</table><p>Цели шага 2.11 (GDD §14.3): не меньше ${GOALS.alivePercent} % родов живы через сто лет, жителей 15–40, нелепых смертей нет, сто лет мира — не дольше ${GOALS.secondsPer100} с.</p></section>
<section class="card"><h2>Население по годам</h2><div class="legend"><span><i style="background:${COLORS.world}"></i>каждый мир</span><span><i style="background:${COLORS.series1}"></i>среднее</span></div>${populationChart}<p>Жителей на конец года; вымерший род — 0 до конца прогона. Зелёная полоса — цель.</p></section>
<section class="card"><h2>Доля живых родов</h2>${aliveChart}<p>Сколько родов из ${total} ещё живы в этом году.</p></section>
<section class="card"><h2>Рождения и смерти, на мир в год</h2><div class="legend"><span><i style="background:${COLORS.series1}"></i>рождения</span><span><i style="background:${COLORS.series2}"></i>смерти</span><span><i style="background:${COLORS.series3}"></i>пришли странники</span></div>${flowChart}</section>
<section class="card"><h2>Смерти по причинам, на мир за ${years} лет</h2>${causeChart}<p>«Нелепые» — умер, когда еда, вода и тепло были в досягаемости (ошибка ИИ).</p></section>
<section class="card"><h2>Возрастная пирамида к концу, на живой род</h2>${pyramid}</section>
<section class="card"><h2>Миры</h2><div class="worlds"><table><tr><th>зерно</th><th>род</th><th>жителей</th><th>родилось</th><th>умерло</th><th>нелепых</th><th>лет/с</th></tr>${worldsTable}</table></div></section>
</div>
</main>
</body>
</html>
`;
}
