<script lang="ts">
  import { projects, todos, notes, focusRequest, dashboardHiddenProjects } from '$lib/stores';
  import { summarizeProject, relativeDay, PARK_AFTER_DAYS } from '$lib/dashboard';
  import { api } from '$lib/api';
  import { linkToken } from '$lib/links';
  import { openResource } from '$lib/resources';
  import { toggleTodoDone, setTodoPinned } from '$lib/todoActions';
  import { projectIconSvg, LETTER_ICON } from '$lib/projectIcons';
  import type { Project, Todo } from '$lib/types';

  let { onOpenProject }: { onOpenProject: (p: Project) => void } = $props();

  // "Now" only moves when the data does — precise enough for day-granular ages.
  const summaries = $derived.by(() => {
    const now = Date.now();
    return $projects
      .filter((p) => !$dashboardHiddenProjects.includes(p.id))
      .map((p) => ({
        ...summarizeProject(p, $todos, now),
        now,
        // Docs pinned to the project: pinned notes carrying one of its tags.
        docs: $notes
          .filter((n) => n.pinned && p.tags.some((t) => n.tags.includes(t)))
          .sort((a, b) => (a.title || '').localeCompare(b.title || '')),
      }));
  });

  // ── Drag a card by its grip to reorder projects ───────────────────────────
  // Pointer events rather than HTML5 drag-and-drop, which is unreliable in some
  // webviews and absent on touch. The order is the projects' own order, so the
  // sidebar follows.
  let dragId: string | null = $state(null);
  let overId: string | null = $state(null);

  function gripDown(e: PointerEvent, id: string) {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragId = id;
    overId = null;
  }
  function gripMove(e: PointerEvent) {
    if (!dragId) return;
    const card = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-project-id]');
    const id = card?.dataset.projectId ?? null;
    overId = id && id !== dragId ? id : null;
  }
  async function gripUp() {
    const from = dragId, to = overId;
    dragId = null; overId = null;
    if (!from || !to) return;
    const next = [...$projects];
    const fromIdx = next.findIndex((p) => p.id === from);
    const toIdx = next.findIndex((p) => p.id === to);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    projects.set(next);
    await api.saveProjects(next);
  }
  function gripCancel() { dragId = null; overId = null; }
  const hidden = $derived($projects.filter((p) => $dashboardHiddenProjects.includes(p.id)));

  // Project ids whose parked list is expanded.
  let parkedOpen: string[] = $state([]);
  function toggleParked(id: string) {
    parkedOpen = parkedOpen.includes(id) ? parkedOpen.filter((x) => x !== id) : [...parkedOpen, id];
  }

  function hideProject(id: string) { dashboardHiddenProjects.update((ids) => [...ids, id]); }
  function showAll() { dashboardHiddenProjects.set([]); }

  // Open the todo in the Tasks view's focus mode, inside its project.
  function openTodo(p: Project, todo: Todo) {
    onOpenProject(p);
    focusRequest.set(todo.id);
  }

  function priorityColor(p: Todo['priority']): string {
    return p === 'high' ? 'var(--red)' : p === 'medium' ? 'var(--yellow)' : p === 'low' ? 'var(--green)' : 'var(--border-2)';
  }
  function isOverdue(todo: Todo): boolean {
    return !!todo.due_date && todo.due_date.slice(0, 10) < new Date().toISOString().slice(0, 10);
  }
</script>

{#snippet row(p: Project, todo: Todo, sub: { done: number; total: number } | undefined, dim: boolean)}
  <li class="row" class:dim>
    <button class="check" onclick={() => toggleTodoDone(todo)} title="Mark done" aria-label="Mark done"
      style="border-color:{priorityColor(todo.priority)}"></button>
    <button class="title" onclick={() => openTodo(p, todo)}>{todo.title || 'Untitled'}</button>
    {#if sub}<span class="sub" title="Subtasks done">{sub.done}/{sub.total}</span>{/if}
    {#if todo.resources?.length}<span class="sub" title="Attached resources">📎{todo.resources.length}</span>{/if}
    {#if todo.due_date}<span class="due" class:overdue={isOverdue(todo)}>{todo.due_date.slice(5, 10)}</span>{/if}
    <button class="pin" class:on={todo.pinned} onclick={() => setTodoPinned(todo, !todo.pinned)}
      title={todo.pinned ? 'Unpin' : 'Pin to top'} aria-label={todo.pinned ? 'Unpin' : 'Pin to top'}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill={todo.pinned ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 4 4v2H6v-2l4-4z"/></svg>
    </button>
  </li>
{/snippet}

{#if $projects.length === 0}
  <div class="empty-dash">No projects yet. Add one in the sidebar to see what is waiting in it.</div>
{:else}
  <div class="dash">
    {#each summaries as s (s.project.id)}
      {@const p = s.project}
      <section class="card" class:dragging={dragId === p.id} class:drop={overId === p.id}
        data-project-id={p.id} style="--pc:{p.color}">
        <header class="card-head">
          <button class="proj" onclick={() => onOpenProject(p)} title="Open project">
            <span class="icon">
              {#if p.icon === LETTER_ICON}
                {p.name.slice(0, 1).toUpperCase()}
              {:else}
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{@html projectIconSvg(p.icon)}</svg>
              {/if}
            </span>
            <span class="name">{p.name}</span>
          </button>
          <button class="hide grip" title="Drag to reorder" aria-label="Drag to reorder"
            onpointerdown={(e) => gripDown(e, p.id)} onpointermove={gripMove}
            onpointerup={gripUp} onpointercancel={gripCancel}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>
          </button>
          <button class="hide" onclick={() => hideProject(p.id)} title="Hide from dashboard" aria-label="Hide from dashboard">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </header>

        {#if s.top.length === 0}
          <p class="nothing">Nothing waiting.</p>
        {:else}
          <ul class="rows">
            {#each s.top as todo (todo.id)}
              {@render row(p, todo, s.subtasks.get(todo.id), false)}
            {/each}
          </ul>
        {/if}

        {#if s.docs.length > 0}
          <div class="docs">
            {#each s.docs as d (d.id)}
              <button class="doc" onclick={() => openResource(linkToken('note', d.id))} title="Open “{d.title || 'Untitled'}”">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span class="doc-name">{d.title || 'Untitled'}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if s.more > 0 || s.parked.length > 0}
          <footer class="card-foot">
            {#if s.more > 0}
              <button class="foot-btn" onclick={() => onOpenProject(p)}>+{s.more} more</button>
            {/if}
            {#if s.parked.length > 0}
              <button class="foot-btn" onclick={() => toggleParked(p.id)}
                title="Open but untouched for {PARK_AFTER_DAYS} days">
                {s.parked.length} parked {parkedOpen.includes(p.id) ? '▴' : '▾'}
              </button>
            {/if}
          </footer>
          {#if parkedOpen.includes(p.id) && s.parked.length > 0}
            <ul class="rows parked">
              {#each s.parked as todo (todo.id)}
                {@render row(p, todo, s.subtasks.get(todo.id), true)}
              {/each}
            </ul>
          {/if}
        {/if}

        {#if s.lastDone}
          <div class="last" title={s.lastDone.title}>
            <span class="tick">✓</span>
            <span class="last-title">{s.lastDone.title || 'Untitled'}</span>
            <span class="when">{relativeDay(s.lastDone.finished_at!, s.now)}</span>
          </div>
        {/if}
      </section>
    {/each}
  </div>

  {#if hidden.length > 0}
    <button class="foot-btn show-hidden" onclick={showAll}>
      {hidden.length} hidden {hidden.length === 1 ? 'project' : 'projects'} · show
    </button>
  {/if}
{/if}

<style>
  .dash {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 16px;
    align-items: start;
  }
  .empty-dash { color: var(--text-6); font-size: 0.875rem; padding: 8px 0; }

  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    border-top: 3px solid var(--pc);
    padding: 14px 14px 12px; display: flex; flex-direction: column; gap: 10px; min-width: 0;
  }
  .card.dragging { opacity: 0.45; }
  .card.drop { outline: 2px solid var(--accent); outline-offset: 2px; }
  .card-head { display: flex; align-items: center; gap: 2px; }
  .grip { cursor: grab; touch-action: none; }
  .grip:active { cursor: grabbing; }

  .docs { display: flex; flex-wrap: wrap; gap: 6px; }
  .doc {
    display: flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%;
    padding: 3px 8px; border-radius: 7px; border: 1px solid var(--border);
    background: var(--surface-alt); color: var(--text-3); cursor: pointer;
    font-size: 0.76rem; font-family: inherit;
  }
  .doc:hover { color: var(--accent); border-color: var(--accent); }
  .doc-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .proj {
    display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;
    background: none; border: none; cursor: pointer; padding: 2px 0; text-align: left;
    color: var(--text-1); font-size: 0.95rem; font-weight: 600;
  }
  .proj:hover .name { text-decoration: underline; }
  .icon {
    width: 24px; height: 24px; border-radius: 7px; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center;
    background: color-mix(in srgb, var(--pc) 18%, transparent); color: var(--pc);
    font-size: 0.8rem; font-weight: 700;
  }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hide {
    width: 22px; height: 22px; border-radius: 6px; border: none; flex-shrink: 0;
    background: transparent; color: var(--text-7); cursor: pointer; opacity: 0;
    display: flex; align-items: center; justify-content: center;
  }
  .card:hover .hide, .hide:focus-visible { opacity: 1; }
  .hide:hover { background: var(--border); color: var(--text-2); }

  .last {
    border-top: 1px solid var(--border); padding-top: 8px; margin-top: auto;
    display: flex; align-items: baseline; gap: 6px; min-width: 0;
    font-size: 0.78rem; color: var(--text-6);
  }
  .tick { color: var(--green); flex-shrink: 0; }
  .last-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: line-through; }
  .when { flex-shrink: 0; margin-left: auto; color: var(--text-7); }

  .nothing { font-size: 0.85rem; color: var(--text-7); padding: 4px 0; }

  .rows { list-style: none; display: flex; flex-direction: column; gap: 2px; }
  .row {
    display: flex; align-items: center; gap: 8px; min-width: 0;
    padding: 5px 4px; border-radius: 8px;
  }
  .row:hover { background: var(--surface-alt); }
  .row.dim .title { color: var(--text-5); }
  .check {
    width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
    border: 2px solid var(--border-2); background: transparent; cursor: pointer;
  }
  .check:hover { background: var(--green); border-color: var(--green) !important; }
  .title {
    flex: 1; min-width: 0; background: none; border: none; cursor: pointer; text-align: left;
    color: var(--text-2); font-size: 0.875rem; padding: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .title:hover { color: var(--accent); }
  .sub, .due { flex-shrink: 0; font-size: 0.72rem; color: var(--text-6); font-variant-numeric: tabular-nums; }
  .due.overdue { color: var(--red); }
  .pin {
    width: 22px; height: 22px; border-radius: 6px; border: none; flex-shrink: 0;
    background: transparent; color: var(--text-7); cursor: pointer; opacity: 0;
    display: flex; align-items: center; justify-content: center;
  }
  .row:hover .pin, .pin.on, .pin:focus-visible { opacity: 1; }
  .pin.on { color: var(--accent); }
  .pin:hover { background: var(--border); color: var(--text-2); }

  .card-foot { display: flex; gap: 12px; padding-top: 2px; }
  .foot-btn {
    background: none; border: none; cursor: pointer; padding: 2px 0;
    font-size: 0.78rem; color: var(--text-6);
  }
  .foot-btn:hover { color: var(--accent); }
  .parked { border-top: 1px dashed var(--border); padding-top: 6px; }
  .show-hidden { align-self: flex-start; }

  /* Touch screens have no hover, so the row actions stay visible. */
  @media (hover: none) {
    .pin, .hide { opacity: 1; }
  }
</style>
