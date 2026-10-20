<script lang="ts">
  import { onMount } from 'svelte';
  import { todos, projects, tags as tagRegistry, dailyDialog, dailyDialogDay, todaySelection, todayKey, activeView, activeProjectId, taskFilterToday, openWhiteboardId } from '$lib/stores';
  import { projectGroupsOf, visibleGroupId } from '$lib/groups';
  import { canonicalizeAll } from '$lib/tags';
  import { api } from '$lib/api';
  import { emptyDay, findDay, previousDay, reviewDayKey, saveDay, doneBy, minutesOn, fmtMinutes } from '$lib/journal';
  import type { DayPlanItem, Project, Todo } from '$lib/types';

  // `day` picks a past day for the evening review (from the Journal view).
  let { mode, day = null }: { mode: 'morning' | 'evening'; day?: string | null } = $props();

  // The morning plans today; the evening reviews the day that is ending (which
  // shortly after midnight is still yesterday). `mode` is fixed for the
  // component's lifetime — the page remounts the dialog when it changes.
  // svelte-ignore state_referenced_locally
  const dayId = mode === 'morning' ? todayKey() : day ?? reviewDayKey();
  const base = findDay(dayId) ?? emptyDay(dayId);
  // svelte-ignore state_referenced_locally
  const yesterday = mode === 'morning' ? previousDay(dayId) : null;

  // Without a saved plan, start from the todos already pinned to Today, so a day
  // planned by dragging tasks onto "Today" can still be reviewed.
  function initialItems(): DayPlanItem[] {
    if (base.items.length) return base.items.map((i) => ({ ...i }));
    const sel = $todaySelection;
    const ids = sel.date === dayId ? sel.ids : [];
    return ids.map((todo_id) => ({ todo_id, goal: '', progress: '' }));
  }

  let items = $state<DayPlanItem[]>(initialItems());
  let focus = $state(base.focus);
  let productivity = $state(base.productivity);
  let whatHappened = $state(base.what_happened);
  let prepareTomorrow = $state(base.prepare_tomorrow);
  let saving = $state(false);

  // ── Todo lookup ───────────────────────────────────────────────────────────
  const byId = $derived(new Map($todos.map((t) => [t.id, t])));
  const selectedIds = $derived(new Set(items.map((i) => i.todo_id)));

  function byOrder(a: Todo, b: Todo) {
    return (a.order ?? Infinity) - (b.order ?? Infinity) || a.created_at.localeCompare(b.created_at);
  }

  // ── Morning: picker ───────────────────────────────────────────────────────
  let search = $state('');
  let newTitle = $state('');
  let newParentId = $state('');

  // ── Project tabs ──
  // A top-level todo is in a project when it carries one of the project's tags
  // (same rule as the Tasks view); subtasks follow their parent. 'all' shows a
  // section per project, 'none' the todos no project claims.
  type Tab = 'all' | 'none' | string;
  const TAB_KEY = 'todoto-daily-tab';
  function loadTab(): Tab {
    try { return localStorage.getItem(TAB_KEY) ?? 'all'; } catch { return 'all'; }
  }
  let tab = $state<Tab>(loadTab());
  // A remembered project that has since been deleted falls back to "All".
  const activeTab = $derived(tab === 'all' || tab === 'none' || $projects.some((p) => p.id === tab) ? tab : 'all');
  function selectTab(t: Tab) {
    tab = t;
    try { localStorage.setItem(TAB_KEY, t); } catch { /* per-device convenience only */ }
  }

  const inProject = (t: Todo, p: Project) => p.tags.some((pt) => t.tags.includes(pt));

  type Row = { todo: Todo; depth: number };
  type Section = { key: string; title: string | null; color?: string; rows: Row[] };

  // Open top-level todos with their matching rows (parent + open subtasks). A
  // search match on a subtask keeps its parent visible for context.
  const matched = $derived.by(() => {
    const q = search.trim().toLowerCase();
    const open = $todos.filter((t) => !t.done);
    const children = new Map<string, Todo[]>();
    for (const t of open) {
      if (!t.parent_id) continue;
      if (!children.has(t.parent_id)) children.set(t.parent_id, []);
      children.get(t.parent_id)!.push(t);
    }
    const match = (t: Todo) => !q || t.title.toLowerCase().includes(q) || t.tags.some((g) => g.toLowerCase().includes(q));
    const out: { parent: Todo; rows: Row[] }[] = [];
    for (const parent of open.filter((t) => !t.parent_id).sort(byOrder)) {
      const kids = (children.get(parent.id) ?? []).sort(byOrder);
      const parentHit = match(parent);
      const kidHits = parentHit ? kids : kids.filter(match);
      if (!parentHit && !kidHits.length) continue;
      out.push({ parent, rows: [{ todo: parent, depth: 0 }, ...kidHits.map((k) => ({ todo: k, depth: 1 }))] });
    }
    return out;
  });

  const unassigned = $derived(matched.filter((m) => !$projects.some((p) => inProject(m.parent, p))));

  // Match counts per tab, so a search shows where its hits are.
  const tabCounts = $derived.by(() => {
    const c = new Map<Tab, number>([['all', matched.length], ['none', unassigned.length]]);
    for (const p of $projects) c.set(p.id, matched.filter((m) => inProject(m.parent, p)).length);
    return c;
  });

  // Within one project: a section per heading (in heading order), then the rest.
  function projectSections(p: Project): Section[] {
    const mine = matched.filter((m) => inProject(m.parent, p));
    const groups = projectGroupsOf(p);
    const sections: Section[] = groups.map((g) => ({
      key: `${p.id}:${g.id}`,
      title: g.name,
      rows: mine.filter((m) => visibleGroupId(m.parent, p) === g.id).flatMap((m) => m.rows),
    }));
    sections.push({
      key: `${p.id}:-`,
      title: groups.length ? 'No heading' : null,
      rows: mine.filter((m) => !visibleGroupId(m.parent, p)).flatMap((m) => m.rows),
    });
    return sections.filter((x) => x.rows.length);
  }

  const sections = $derived.by((): Section[] => {
    if (activeTab === 'none') return [{ key: 'none', title: null, rows: unassigned.flatMap((m) => m.rows) }].filter((x) => x.rows.length);
    const p = $projects.find((x) => x.id === activeTab);
    if (p) return projectSections(p);
    const all: Section[] = $projects.map((p) => ({
      key: p.id, title: p.name, color: p.color,
      rows: matched.filter((m) => inProject(m.parent, p)).flatMap((m) => m.rows),
    }));
    all.push({ key: 'none', title: 'No project', rows: unassigned.flatMap((m) => m.rows) });
    return all.filter((x) => x.rows.length);
  });

  // Parents offered for a new subtask: the open top-level todos of the current tab.
  const parentOptions = $derived.by(() => {
    const open = $todos.filter((t) => !t.done && !t.parent_id).sort(byOrder);
    const p = $projects.find((x) => x.id === activeTab);
    if (p) return open.filter((t) => inProject(t, p));
    if (activeTab === 'none') return open.filter((t) => !$projects.some((q) => inProject(t, q)));
    return open;
  });

  function toggle(id: string) {
    items = selectedIds.has(id)
      ? items.filter((i) => i.todo_id !== id)
      : [...items, { todo_id: id, goal: '', progress: '' }];
  }

  function remove(id: string) {
    items = items.filter((i) => i.todo_id !== id);
  }

  async function addTodo() {
    const title = newTitle.trim();
    if (!title) return;
    const parent = newParentId ? byId.get(newParentId) : undefined;
    // Subtasks inherit priority and tags from their parent, like in the Tasks
    // view; a new top-level todo joins the open project tab via its tags.
    const project = $projects.find((x) => x.id === activeTab);
    const created = await api.saveTodo(parent
      ? { title, priority: parent.priority, tags: [...parent.tags], parent_id: parent.id }
      : { title, tags: project ? canonicalizeAll(project.tags, $tagRegistry) : [] });
    todos.update((ts) => (parent ? [...ts, created] : [created, ...ts]));
    items = [...items, { todo_id: created.id, goal: '', progress: '' }];
    newTitle = '';
  }

  // ── Evening: per-item context ─────────────────────────────────────────────
  // Done as of the reviewed day, so editing an older review isn't skewed by
  // todos finished later.
  const isDone = (t: Todo) => doneBy(t, dayId);
  const doneCount = $derived(items.filter((i) => { const t = byId.get(i.todo_id); return t && isDone(t); }).length);

  // ── Save ──────────────────────────────────────────────────────────────────
  function close() { dailyDialog.set(null); dailyDialogDay.set(null); }

  async function save() {
    saving = true;
    try {
      const now = new Date().toISOString();
      // Drop references to todos deleted while the dialog was open.
      const kept = items.filter((i) => byId.has(i.todo_id)).map((i) => ({ ...i }));
      if (mode === 'morning') {
        await saveDay({ ...base, items: kept, planned_at: now });
        todaySelection.set({ date: dayId, ids: kept.map((i) => i.todo_id) });
        // Land on the planned day so the first task is one click away.
        openWhiteboardId.set(null);
        activeProjectId.set(null);
        taskFilterToday.set(true);
        activeView.set('tasks');
      } else {
        await saveDay({
          ...base,
          items: kept,
          reviewed_at: now,
          focus,
          productivity,
          what_happened: whatHappened,
          prepare_tomorrow: prepareTomorrow,
        });
      }
      close();
    } finally {
      saving = false;
    }
  }

  // ── Resizing ──────────────────────────────────────────────────────────────
  // The dialog stays centred, so a handle moves twice the pointer distance in
  // size — that keeps the grabbed edge under the pointer. The size is a
  // per-device preference; phones always get the full screen instead.
  const SIZE_KEY = 'todoto-daily-dialog-size';
  const MIN_W = 420, MIN_H = 360, MARGIN = 16;
  let size = $state<{ w: number; h: number } | null>(null);
  let dialogEl: HTMLDivElement | undefined = $state();
  let compact = $state(false);

  function clampSize(w: number, h: number) {
    return {
      w: Math.round(Math.min(Math.max(w, MIN_W), window.innerWidth - 2 * MARGIN)),
      h: Math.round(Math.min(Math.max(h, MIN_H), window.innerHeight - 2 * MARGIN)),
    };
  }

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null');
      if (saved?.w && saved?.h) size = clampSize(saved.w, saved.h);
    } catch { /* fall back to the default size */ }
    const mq = window.matchMedia('(max-width: 600px)');
    const sync = () => (compact = mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });

  function startResize(e: PointerEvent, dir: 'x' | 'y' | 'xy') {
    if (!dialogEl) return;
    e.preventDefault();
    const rect = dialogEl.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      size = clampSize(
        dir === 'y' ? start.w : start.w + 2 * (ev.clientX - start.x),
        dir === 'x' ? start.h : start.h + 2 * (ev.clientY - start.y),
      );
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try { if (size) localStorage.setItem(SIZE_KEY, JSON.stringify(size)); } catch { /* not persisted */ }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  const dateLabel = new Date(`${dayId}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const RATINGS = [1, 2, 3, 4, 5];
</script>

<div class="backdrop" aria-hidden="true"></div>

<div class="dialog" class:planning={mode === 'morning'} class:sized={size && !compact} role="dialog" aria-modal="true" aria-labelledby="daily-title" bind:this={dialogEl}
  style={size && !compact ? `width: ${size.w}px; height: ${size.h}px` : ''}>
  <div class="dialog-header">
    <div>
      <h2 id="daily-title">{mode === 'morning' ? 'Plan your day' : 'Review your day'}</h2>
      <p class="date">{dateLabel}</p>
    </div>
    <button class="close-btn" onclick={close} aria-label="Close">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  </div>

  <div class="dialog-body">
    {#if mode === 'morning'}
      {#if yesterday?.prepare_tomorrow.trim()}
        <section class="callout">
          <span class="callout-label">Yesterday you wanted to prepare</span>
          <p class="callout-text">{yesterday.prepare_tomorrow}</p>
        </section>
      {/if}

      <section class="section">
        <h3>Today I'll work on <span class="count">{items.length}</span></h3>
        {#if items.length === 0}
          <p class="hint">Pick todos below or add a new one.</p>
        {/if}
        {#each items as item (item.todo_id)}
          {@const t = byId.get(item.todo_id)}
          {#if t}
            <div class="plan-item">
              <div class="plan-title-row">
                <span class="plan-title">
                  {#if t.parent_id && byId.get(t.parent_id)}<span class="crumb">{byId.get(t.parent_id)!.title} ›</span>{/if}
                  {t.title}
                </span>
                <button class="icon-btn" onclick={() => remove(item.todo_id)} aria-label="Remove from today">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
              <input class="input small" placeholder="Goal for today (optional)" bind:value={item.goal} />
            </div>
          {/if}
        {/each}
      </section>

      <section class="section">
        <h3>New todo</h3>
        <form class="add-row" onsubmit={(e) => { e.preventDefault(); void addTodo(); }}>
          <input class="input grow" placeholder="What else needs doing?" bind:value={newTitle} />
          <select class="input parent-select" bind:value={newParentId} aria-label="Parent task">
            <option value="">Top-level</option>
            {#each parentOptions as p (p.id)}
              <option value={p.id}>Under: {p.title}</option>
            {/each}
          </select>
          <button class="btn-ghost" type="submit" disabled={!newTitle.trim()}>Add</button>
        </form>
      </section>

      <section class="section fill">
        <h3>Open todos</h3>
        <div class="tabs" role="tablist" aria-label="Projects">
          <button class="tab" class:active={activeTab === 'all'} role="tab" aria-selected={activeTab === 'all'} onclick={() => selectTab('all')}>
            All <span class="tab-count">{tabCounts.get('all')}</span>
          </button>
          {#each $projects as p (p.id)}
            <button class="tab" class:active={activeTab === p.id} role="tab" aria-selected={activeTab === p.id} onclick={() => selectTab(p.id)}>
              <span class="dot" style="background: {p.color}"></span>{p.name} <span class="tab-count">{tabCounts.get(p.id) ?? 0}</span>
            </button>
          {/each}
          {#if $projects.length}
            <button class="tab" class:active={activeTab === 'none'} role="tab" aria-selected={activeTab === 'none'} onclick={() => selectTab('none')}>
              No project <span class="tab-count">{tabCounts.get('none')}</span>
            </button>
          {/if}
        </div>
        <input class="input" placeholder="Search todos or tags…" bind:value={search} />
        <div class="picker">
          {#each sections as sec (sec.key)}
            {#if sec.title}
              <div class="sec-title">
                {#if sec.color}<span class="dot" style="background: {sec.color}"></span>{/if}{sec.title}
              </div>
            {/if}
            {#each sec.rows as row (row.todo.id)}
              <label class="pick-row" class:sub={row.depth === 1} class:picked={selectedIds.has(row.todo.id)}>
                <input type="checkbox" class="checkbox" checked={selectedIds.has(row.todo.id)} onchange={() => toggle(row.todo.id)} />
                <span class="pick-title">{row.todo.title}</span>
                {#if row.todo.priority !== 'none'}<span class="prio prio-{row.todo.priority}">{row.todo.priority}</span>{/if}
              </label>
            {/each}
          {:else}
            <p class="hint">{search ? 'No matching open todos in this tab.' : 'No open todos here.'}</p>
          {/each}
        </div>
      </section>
    {:else}
      <section class="section">
        <h3>What I wanted to do <span class="count">{doneCount}/{items.length} done</span></h3>
        {#if items.length === 0}
          <p class="hint">No plan for this day. You can still fill out the feedback below.</p>
        {/if}
        {#each items as item (item.todo_id)}
          {@const t = byId.get(item.todo_id)}
          {#if t}
            {@const mins = minutesOn(t, dayId)}
            <div class="plan-item" class:done={isDone(t)}>
              <div class="plan-title-row">
                <span class="status" class:done={isDone(t)} aria-label={isDone(t) ? 'Done' : 'Open'}>
                  {#if isDone(t)}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>{/if}
                </span>
                <span class="plan-title">
                  {#if t.parent_id && byId.get(t.parent_id)}<span class="crumb">{byId.get(t.parent_id)!.title} ›</span>{/if}
                  {t.title}
                </span>
                {#if mins > 0}<span class="logged">{fmtMinutes(mins)}</span>{/if}
              </div>
              {#if item.goal.trim()}<p class="goal">Goal: {item.goal}</p>{/if}
              <textarea class="input small" rows="2" placeholder="Progress made" bind:value={item.progress}></textarea>
            </div>
          {/if}
        {/each}
      </section>

      <section class="section">
        <h3>Feedback</h3>
        <div class="rating-row">
          <span class="rating-label">Was I concentrated?</span>
          <div class="rating" role="radiogroup" aria-label="Concentration">
            {#each RATINGS as n}
              <button class="rate-btn" class:active={focus >= n} role="radio" aria-checked={focus === n}
                onclick={() => (focus = focus === n ? 0 : n)}>{n}</button>
            {/each}
          </div>
        </div>
        <div class="rating-row">
          <span class="rating-label">Was I productive?</span>
          <div class="rating" role="radiogroup" aria-label="Productivity">
            {#each RATINGS as n}
              <button class="rate-btn" class:active={productivity >= n} role="radio" aria-checked={productivity === n}
                onclick={() => (productivity = productivity === n ? 0 : n)}>{n}</button>
            {/each}
          </div>
        </div>
        <label class="field">
          <span class="field-label">What happened today?</span>
          <textarea class="input" rows="3" bind:value={whatHappened}></textarea>
        </label>
        <label class="field">
          <span class="field-label">How do I want to prepare for tomorrow?</span>
          <textarea class="input" rows="3" bind:value={prepareTomorrow}
            placeholder="Shown in tomorrow morning's plan"></textarea>
        </label>
      </section>
    {/if}
  </div>

  {#if !compact}
    <!-- Resize handles: right edge, bottom edge, corner. -->
    <div class="rz rz-x" onpointerdown={(e) => startResize(e, 'x')} aria-hidden="true"></div>
    <div class="rz rz-y" onpointerdown={(e) => startResize(e, 'y')} aria-hidden="true"></div>
    <div class="rz rz-xy" onpointerdown={(e) => startResize(e, 'xy')} aria-hidden="true"></div>
  {/if}

  <div class="dialog-footer">
    <button class="btn-ghost" onclick={close}>Cancel</button>
    <button class="btn-primary" onclick={save} disabled={saving}>
      {mode === 'morning' ? 'Start my day' : 'Save review'}
    </button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.6);
    z-index: 200; backdrop-filter: blur(2px);
  }

  .dialog {
    position: fixed; z-index: 201;
    top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: min(620px, calc(100vw - 32px)); max-height: min(88dvh, 860px);
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    display: flex; flex-direction: column;
    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
  }
  /* Planning gets a fixed default height so the todo picker can fill it and
     scroll on its own, instead of growing with the list. */
  .dialog.planning { height: min(88dvh, 860px); }
  /* A user-chosen size replaces the default width / height cap. */
  .dialog.sized { max-height: none; }

  .rz { position: absolute; z-index: 1; touch-action: none; }
  .rz-x { top: 12px; bottom: 12px; right: -4px; width: 8px; cursor: ew-resize; }
  .rz-y { left: 12px; right: 12px; bottom: -4px; height: 8px; cursor: ns-resize; }
  .rz-xy {
    right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize;
    border-bottom-right-radius: 14px;
    background: linear-gradient(135deg, transparent 55%, var(--border-2) 55%, var(--border-2) 62%, transparent 62%, transparent 72%, var(--border-2) 72%, var(--border-2) 79%, transparent 79%);
  }

  .dialog-header {
    display: flex; align-items: flex-start; justify-content: space-between;
    padding: 18px 22px; border-bottom: 1px solid var(--border); flex-shrink: 0;
  }
  h2 { font-size: 1.1rem; font-weight: 600; color: var(--text-1); }
  .date { font-size: 0.8rem; color: var(--text-6); margin-top: 2px; }
  .close-btn {
    width: 32px; height: 32px; border-radius: 8px; border: none;
    background: transparent; color: var(--text-5); cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .close-btn:hover { background: var(--border); color: var(--text-2); }

  .dialog-body { flex: 1; overflow-y: auto; padding: 18px 22px; display: flex; flex-direction: column; gap: 22px; }

  .section { display: flex; flex-direction: column; gap: 10px; }
  h3 {
    font-size: 0.8rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-6);
    display: flex; align-items: center; gap: 8px;
  }
  .count {
    font-size: 0.72rem; font-weight: 600; letter-spacing: 0; text-transform: none;
    padding: 1px 7px; border-radius: 10px; background: var(--accent-bg); color: var(--accent);
  }
  .hint { font-size: 0.82rem; color: var(--text-7); }

  .callout {
    padding: 12px 14px; border-radius: 10px;
    background: var(--accent-bg); border: 1px solid var(--accent);
    display: flex; flex-direction: column; gap: 4px;
  }
  .callout-label { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--accent); }
  .callout-text { font-size: 0.875rem; color: var(--text-2); white-space: pre-wrap; line-height: 1.45; }

  .plan-item {
    display: flex; flex-direction: column; gap: 6px;
    padding: 10px 12px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border);
  }
  .plan-title-row { display: flex; align-items: center; gap: 8px; }
  .plan-title { flex: 1; min-width: 0; font-size: 0.875rem; color: var(--text-2); }
  .plan-item.done .plan-title { color: var(--text-5); text-decoration: line-through; }
  .crumb { color: var(--text-6); margin-right: 4px; }
  .goal { font-size: 0.8rem; color: var(--text-4); font-style: italic; }
  .logged { font-size: 0.75rem; color: var(--green); font-variant-numeric: tabular-nums; }

  .status {
    width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
    border: 1.5px solid var(--border-2);
    display: flex; align-items: center; justify-content: center;
  }
  .status.done { background: var(--green); border-color: var(--green); color: #fff; }

  .icon-btn {
    width: 24px; height: 24px; border-radius: 6px; border: none; flex-shrink: 0;
    background: transparent; color: var(--text-6); cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .icon-btn:hover { background: var(--border); color: var(--red); }

  .add-row { display: flex; gap: 8px; flex-wrap: wrap; }
  .grow { flex: 1; min-width: 160px; }
  .parent-select { max-width: 200px; }

  /* The todo picker takes whatever height the dialog has left. */
  .section.fill { flex: 1; min-height: 260px; }
  .tabs { display: flex; gap: 4px; flex-wrap: wrap; }
  .tab {
    display: flex; align-items: center; gap: 6px;
    padding: 5px 10px; border-radius: 8px; border: 1px solid var(--border-2);
    background: transparent; color: var(--text-4); font-size: 0.8rem; cursor: pointer;
    transition: all 0.12s;
  }
  .tab:hover { border-color: var(--text-8); color: var(--text-2); }
  .tab.active { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
  .tab-count { font-size: 0.7rem; color: var(--text-6); font-variant-numeric: tabular-nums; }
  .tab.active .tab-count { color: var(--accent); }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
  .sec-title {
    display: flex; align-items: center; gap: 6px;
    padding: 8px 10px 4px; font-size: 0.72rem; font-weight: 600;
    text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-6);
  }
  .sec-title:not(:first-child) { margin-top: 4px; border-top: 1px solid var(--border); }

  .picker {
    display: flex; flex-direction: column; gap: 1px;
    flex: 1; min-height: 160px; overflow-y: auto;
    border: 1px solid var(--border); border-radius: 10px; padding: 4px;
  }
  .pick-row {
    display: flex; align-items: center; gap: 10px;
    padding: 7px 10px; border-radius: 7px; cursor: pointer;
    font-size: 0.85rem; color: var(--text-3);
  }
  .pick-row:hover { background: var(--border); }
  .pick-row.sub { padding-left: 34px; font-size: 0.82rem; }
  .pick-row.picked { color: var(--text-1); }
  .pick-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .checkbox { accent-color: var(--accent); width: 15px; height: 15px; cursor: pointer; flex-shrink: 0; }

  .prio { font-size: 0.68rem; padding: 1px 6px; border-radius: 6px; text-transform: capitalize; }
  .prio-high { background: var(--red-bg); color: var(--red); }
  .prio-medium { background: var(--yellow-bg); color: var(--yellow); }
  .prio-low { background: var(--green-bg); color: var(--green); }

  .rating-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .rating-label { font-size: 0.875rem; color: var(--text-2); }
  .rating { display: flex; gap: 4px; }
  .rate-btn {
    width: 34px; height: 34px; border-radius: 8px; border: 1px solid var(--border-2);
    background: transparent; color: var(--text-5); font-size: 0.85rem; cursor: pointer;
    transition: all 0.12s;
  }
  .rate-btn:hover { border-color: var(--accent); color: var(--text-2); }
  .rate-btn.active { background: var(--accent); border-color: var(--accent); color: #fff; }

  .field { display: flex; flex-direction: column; gap: 5px; }
  .field-label { font-size: 0.82rem; color: var(--text-3); font-weight: 500; }

  .input {
    background: var(--bg); border: 1px solid var(--border-2); border-radius: 8px;
    color: var(--text-2); padding: 9px 12px; font-size: 0.875rem; outline: none;
    font-family: inherit; transition: border-color 0.12s;
  }
  .input:focus { border-color: var(--accent); }
  .input.small { padding: 6px 10px; font-size: 0.82rem; }
  textarea.input { resize: vertical; line-height: 1.45; }

  .dialog-footer {
    display: flex; justify-content: flex-end; gap: 8px;
    padding: 14px 22px; border-top: 1px solid var(--border); flex-shrink: 0;
  }
  .btn-primary {
    padding: 9px 18px; border-radius: 8px; border: none;
    background: var(--accent); color: #fff; font-size: 0.875rem; cursor: pointer;
    transition: background 0.15s;
  }
  .btn-primary:hover:not(:disabled) { background: var(--accent-dk); }
  .btn-primary:disabled { opacity: 0.6; cursor: default; }
  .btn-ghost {
    padding: 9px 16px; border-radius: 8px; border: 1px solid var(--border-2);
    background: transparent; color: var(--text-4); font-size: 0.875rem; cursor: pointer;
    transition: all 0.12s;
  }
  .btn-ghost:hover:not(:disabled) { border-color: var(--text-8); color: var(--text-2); }
  .btn-ghost:disabled { opacity: 0.6; cursor: default; }

  @media (max-width: 600px) {
    .dialog {
      top: 0; left: 0; transform: none; width: 100vw; max-height: none; height: 100dvh;
      border-radius: 0; border: none; padding-top: env(safe-area-inset-top);
    }
  }
</style>
