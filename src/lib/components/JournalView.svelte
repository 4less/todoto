<script lang="ts">
  import { journal, todos, dailyDialog, dailyDialogDay, todayKey } from '$lib/stores';
  import { dayKeyOf, doneBy, minutesOn, fmtMinutes } from '$lib/journal';
  import type { DayEntry } from '$lib/types';
  import RatingChart from './RatingChart.svelte';

  type Range = 14 | 30 | 90;
  const RANGES: Range[] = [14, 30, 90];
  let range: Range = $state(30);

  // Every calendar day in the range, oldest first — days without an entry
  // stay in so the charts keep an honest time axis.
  const rangeDays = $derived.by(() => {
    const out: string[] = [];
    const d = new Date();
    d.setDate(d.getDate() - (range - 1));
    for (let i = 0; i < range; i++) {
      out.push(dayKeyOf(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  });
  const firstDay = $derived(rangeDays[0]);

  const byDay = $derived(new Map($journal.map((e) => [e.id, e])));
  const todoById = $derived(new Map($todos.map((t) => [t.id, t])));

  const focusSeries = $derived(rangeDays.map((day) => ({ day, value: byDay.get(day)?.focus ?? 0 })));
  const productivitySeries = $derived(rangeDays.map((day) => ({ day, value: byDay.get(day)?.productivity ?? 0 })));

  // Newest first; only days inside the selected range.
  const entries = $derived(
    $journal.filter((e) => e.id >= firstDay && e.id <= todayKey()).sort((a, b) => b.id.localeCompare(a.id))
  );

  const reviewedCount = $derived(entries.filter((e) => e.reviewed_at).length);
  const planStats = $derived.by(() => {
    let planned = 0, done = 0;
    for (const e of entries) {
      for (const i of e.items) {
        const t = todoById.get(i.todo_id);
        if (!t) continue;
        planned++;
        if (doneBy(t, e.id)) done++;
      }
    }
    return { planned, done };
  });

  function avgOf(key: 'focus' | 'productivity'): string {
    const rated = entries.filter((e) => e[key] > 0);
    return rated.length ? (rated.reduce((s, e) => s + e[key], 0) / rated.length).toFixed(1) : '—';
  }

  function editReview(e: DayEntry) {
    dailyDialogDay.set(e.id);
    dailyDialog.set('evening');
  }

  const dayLabel = (id: string) =>
    new Date(`${id}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  let expanded = $state(new Set<string>());
  function toggle(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id); else next.add(id);
    expanded = next;
  }
</script>

<div class="journal">
  <header class="page-header">
    <div>
      <h1>Journal</h1>
      <p class="subtitle">Your daily plans and reviews</p>
    </div>
    <div class="range" role="group" aria-label="Time range">
      {#each RANGES as r}
        <button class="range-btn" class:active={range === r} onclick={() => (range = r)}>{r}d</button>
      {/each}
    </div>
  </header>

  <div class="tiles">
    <div class="tile">
      <span class="tile-value">{avgOf('focus')}</span>
      <span class="tile-label">avg concentration</span>
    </div>
    <div class="tile">
      <span class="tile-value">{avgOf('productivity')}</span>
      <span class="tile-label">avg productivity</span>
    </div>
    <div class="tile">
      <span class="tile-value">{planStats.planned ? Math.round((planStats.done / planStats.planned) * 100) + '%' : '—'}</span>
      <span class="tile-label">planned todos done ({planStats.done}/{planStats.planned})</span>
    </div>
    <div class="tile">
      <span class="tile-value">{reviewedCount}<span class="tile-of">/{range}</span></span>
      <span class="tile-label">days reviewed</span>
    </div>
  </div>

  <div class="charts">
    <RatingChart title="Concentration" days={focusSeries} />
    <RatingChart title="Productivity" days={productivitySeries} />
  </div>

  <section class="days">
    <h3>Days</h3>
    {#each entries as e (e.id)}
      {@const open = expanded.has(e.id)}
      {@const items = e.items.filter((i) => todoById.has(i.todo_id))}
      {@const done = items.filter((i) => doneBy(todoById.get(i.todo_id)!, e.id)).length}
      <article class="day">
        <button class="day-head" onclick={() => toggle(e.id)} aria-expanded={open}>
          <svg class="chev" class:open width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          <span class="day-date">{dayLabel(e.id)}</span>
          <span class="chips">
            {#if items.length}<span class="chip">{done}/{items.length} done</span>{/if}
            {#if e.focus}<span class="chip">Concentration {e.focus}/5</span>{/if}
            {#if e.productivity}<span class="chip">Productivity {e.productivity}/5</span>{/if}
            {#if !e.reviewed_at}<span class="chip muted">not reviewed</span>{/if}
          </span>
        </button>

        {#if open}
          <div class="day-body">
            {#if items.length}
              <ul class="items">
                {#each items as i (i.todo_id)}
                  {@const t = todoById.get(i.todo_id)!}
                  {@const isDone = doneBy(t, e.id)}
                  {@const mins = minutesOn(t, e.id)}
                  <li class="item">
                    <div class="item-row">
                      <span class="status" class:done={isDone} aria-label={isDone ? 'Done' : 'Open'}>
                        {#if isDone}<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>{/if}
                      </span>
                      <span class="item-title" class:done={isDone}>
                        {#if t.parent_id && todoById.get(t.parent_id)}<span class="crumb">{todoById.get(t.parent_id)!.title} ›</span>{/if}
                        {t.title}
                      </span>
                      {#if mins > 0}<span class="logged">{fmtMinutes(mins)}</span>{/if}
                    </div>
                    {#if i.goal.trim()}<p class="note"><span class="note-k">Goal</span> {i.goal}</p>{/if}
                    {#if i.progress.trim()}<p class="note"><span class="note-k">Progress</span> {i.progress}</p>{/if}
                  </li>
                {/each}
              </ul>
            {/if}
            {#if e.what_happened.trim()}
              <div class="block"><span class="block-k">What happened</span><p>{e.what_happened}</p></div>
            {/if}
            {#if e.prepare_tomorrow.trim()}
              <div class="block"><span class="block-k">Prepare for the next day</span><p>{e.prepare_tomorrow}</p></div>
            {/if}
            <div class="day-actions">
              <button class="btn-ghost" onclick={() => editReview(e)}>{e.reviewed_at ? 'Edit review' : 'Review this day'}</button>
            </div>
          </div>
        {/if}
      </article>
    {:else}
      <p class="empty">No entries in the last {range} days. Use <strong>Plan day</strong> in the morning and <strong>Review day</strong> in the evening to fill your journal.</p>
    {/each}
  </section>
</div>

<style>
  .journal {
    height: 100%; overflow-y: auto; padding: 28px 32px 24px;
    display: flex; flex-direction: column; gap: 20px;
  }
  .page-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h1 { font-size: 1.6rem; font-weight: 700; color: var(--text-1); }
  .subtitle { color: var(--text-6); font-size: 0.875rem; margin-top: 2px; }

  .range { display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: var(--border); }
  .range-btn {
    padding: 5px 11px; border-radius: 7px; border: none; background: transparent;
    color: var(--text-5); font-size: 0.8rem; cursor: pointer; font-variant-numeric: tabular-nums;
  }
  .range-btn:hover { color: var(--text-2); }
  .range-btn.active { background: var(--surface); color: var(--text-1); }

  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .tile {
    display: flex; flex-direction: column; gap: 2px;
    padding: 12px 14px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border);
  }
  .tile-value { font-size: 1.5rem; font-weight: 700; color: var(--text-1); font-variant-numeric: tabular-nums; }
  .tile-of { font-size: 0.9rem; font-weight: 500; color: var(--text-6); }
  .tile-label { font-size: 0.75rem; color: var(--text-6); }

  .charts {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px;
    padding: 16px 20px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border);
  }

  .days { display: flex; flex-direction: column; gap: 8px; }
  h3 { font-size: 0.8rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-6); }

  .day { border-radius: 12px; background: var(--surface); border: 1px solid var(--border); overflow: hidden; }
  .day-head {
    width: 100%; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    padding: 11px 14px; border: none; background: transparent; cursor: pointer; text-align: left;
    color: var(--text-2);
  }
  .day-head:hover { background: var(--surface-alt); }
  .chev { color: var(--text-6); flex-shrink: 0; transition: transform 0.15s; }
  .chev.open { transform: rotate(90deg); }
  .day-date { font-size: 0.9rem; font-weight: 600; }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
  .chip {
    font-size: 0.72rem; padding: 2px 8px; border-radius: 10px;
    background: var(--border); color: var(--text-3); font-variant-numeric: tabular-nums;
  }
  .chip.muted { background: transparent; border: 1px dashed var(--border-2); color: var(--text-6); }

  .day-body { padding: 4px 16px 14px 38px; display: flex; flex-direction: column; gap: 12px; }
  .items { list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .item { display: flex; flex-direction: column; gap: 3px; }
  .item-row { display: flex; align-items: center; gap: 8px; }
  .item-title { flex: 1; min-width: 0; font-size: 0.875rem; color: var(--text-2); }
  .item-title.done { color: var(--text-5); text-decoration: line-through; }
  .crumb { color: var(--text-6); margin-right: 4px; }
  .logged { font-size: 0.75rem; color: var(--green); font-variant-numeric: tabular-nums; }
  .status {
    width: 14px; height: 14px; border-radius: 50%; flex-shrink: 0;
    border: 1.5px solid var(--border-2);
    display: flex; align-items: center; justify-content: center;
  }
  .status.done { background: var(--green); border-color: var(--green); color: #fff; }
  .note { font-size: 0.8rem; color: var(--text-4); padding-left: 22px; white-space: pre-wrap; }
  .note-k { color: var(--text-6); font-weight: 600; margin-right: 4px; }

  .block { display: flex; flex-direction: column; gap: 3px; }
  .block-k { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-6); }
  .block p { font-size: 0.85rem; color: var(--text-3); white-space: pre-wrap; line-height: 1.45; }

  .day-actions { display: flex; justify-content: flex-end; }
  .btn-ghost {
    padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border-2);
    background: transparent; color: var(--text-4); font-size: 0.8rem; cursor: pointer;
  }
  .btn-ghost:hover { border-color: var(--accent); color: var(--text-2); }

  .empty { font-size: 0.875rem; color: var(--text-6); line-height: 1.5; }

  @media (max-width: 600px) {
    .journal { padding: 16px; }
    .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .charts { grid-template-columns: minmax(0, 1fr); padding: 14px 16px; }
    .day-body { padding-left: 16px; }
  }
</style>
