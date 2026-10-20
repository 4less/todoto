<script lang="ts">
  // One 1–5 rating per day as bars on a fixed 0–5 scale. Unrated days leave a
  // gap rather than a zero bar, so "didn't rate" never reads as "rated badly".
  let { title, days }: { title: string; days: { day: string; value: number }[] } = $props();

  const H = 96;          // plot height
  const GUTTER = 16;     // left space for the y labels
  const MAX = 5;
  let width = $state(0);
  let hover: number | null = $state(null);

  const plotW = $derived(Math.max(0, width - GUTTER));
  const slot = $derived(days.length ? plotW / days.length : 0);
  // 2px surface gap between neighbouring bars.
  const barW = $derived(Math.max(1, slot - 2));

  const y = (v: number) => H - (v / MAX) * H;

  // Bar with a rounded top and a square base anchored on the baseline.
  function barPath(x: number, v: number): string {
    const top = y(v);
    const r = Math.min(4, barW / 2, H - top);
    return `M${x},${H} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H} Z`;
  }

  const label = (day: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(undefined, opts);

  const rated = $derived(days.filter((d) => d.value > 0));
  const avg = $derived(rated.length ? rated.reduce((s, d) => s + d.value, 0) / rated.length : 0);
</script>

<figure class="chart">
  <figcaption class="chart-head">
    <span class="chart-title">{title}</span>
    <span class="chart-avg">{rated.length ? `avg ${avg.toFixed(1)}` : 'no ratings yet'}</span>
  </figcaption>

  <div class="plot" bind:clientWidth={width} onmouseleave={() => (hover = null)} role="img"
    aria-label="{title}: {rated.length} of {days.length} days rated{rated.length ? `, average ${avg.toFixed(1)} of 5` : ''}">
    {#if width > 0}
      <svg width={width} height={H + 1}>
        {#each [1, 2, 3, 4, 5] as g}
          <line class="grid" x1={GUTTER} x2={width} y1={y(g)} y2={y(g)} />
          {#if g % 2 === 1}<text class="ylabel" x={GUTTER - 6} y={y(g) + 3}>{g}</text>{/if}
        {/each}
        <line class="baseline" x1={GUTTER} x2={width} y1={H} y2={H} />
        {#each days as d, i (d.day)}
          {#if d.value > 0}
            <path class="bar" class:dim={hover !== null && hover !== i} d={barPath(GUTTER + i * slot + 1, d.value)} />
          {/if}
          <!-- Hit target spans the whole slot, taller than the bar itself. -->
          <rect class="hit" x={GUTTER + i * slot} y="0" width={slot} height={H}
            role="presentation" onmouseenter={() => (hover = i)} />
        {/each}
      </svg>

      {#if hover !== null && days[hover]}
        {@const d = days[hover]}
        <div class="tip" style="left: {Math.min(Math.max(GUTTER + (hover + 0.5) * slot, 60), width - 60)}px">
          <span class="tip-date">{label(d.day, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          <span class="tip-val">{d.value > 0 ? `${d.value} / 5` : 'not rated'}</span>
        </div>
      {/if}
    {/if}
  </div>

  {#if days.length}
    <div class="xlabels" style="padding-left: {GUTTER}px">
      <span>{label(days[0].day, { day: 'numeric', month: 'short' })}</span>
      <span>{label(days[days.length - 1].day, { day: 'numeric', month: 'short' })}</span>
    </div>
  {/if}
</figure>

<style>
  .chart { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .chart-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .chart-title { font-size: 0.85rem; font-weight: 600; color: var(--text-2); }
  .chart-avg { font-size: 0.78rem; color: var(--text-6); font-variant-numeric: tabular-nums; }

  .plot { position: relative; }
  svg { display: block; overflow: visible; }
  .grid { stroke: var(--border); stroke-width: 1; }
  .baseline { stroke: var(--border-2); stroke-width: 1; }
  .ylabel { fill: var(--text-7); font-size: 10px; text-anchor: end; }
  .bar { fill: var(--accent); transition: opacity 0.1s; }
  .bar.dim { opacity: 0.45; }
  .hit { fill: transparent; }

  .tip {
    position: absolute; top: -6px; transform: translate(-50%, -100%);
    pointer-events: none; white-space: nowrap;
    display: flex; flex-direction: column; align-items: center; gap: 1px;
    padding: 5px 9px; border-radius: 7px;
    background: var(--surface-alt); border: 1px solid var(--border-2);
    box-shadow: 0 4px 14px rgba(0,0,0,0.25);
  }
  .tip-date { font-size: 0.7rem; color: var(--text-5); }
  .tip-val { font-size: 0.8rem; color: var(--text-1); font-weight: 600; font-variant-numeric: tabular-nums; }

  .xlabels { display: flex; justify-content: space-between; font-size: 0.7rem; color: var(--text-7); }
</style>
