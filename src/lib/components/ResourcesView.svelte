<script lang="ts">
  import { activeProject, activeView, notes } from '$lib/stores';
  import { parseLinks } from '$lib/links';
  import { isFolderResource } from '$lib/fileLinks';
  import { collectResources, openResource, type Resource } from '$lib/resources';
  import { resourceData, setNotePinned } from '$lib/resourceData';
  import { relativeDay } from '$lib/dashboard';
  import ResourceTile from './ResourceTile.svelte';

  // Every resource of the active project (or of the whole app when no project
  // is applied), most recently used first, laid out like a file manager's icon
  // view. Files — docs, linked files and folders — and whiteboards are kept in
  // separate sections. Right-click a tile for its tags and actions.

  type Filter = 'doc' | 'file' | 'folder' | 'board';
  const FILTERS: Array<{ id: Filter; label: string }> = [
    { id: 'doc', label: 'Docs' },
    { id: 'file', label: 'Files' },
    { id: 'folder', label: 'Folders' },
    { id: 'board', label: 'Whiteboards' },
  ];
  function filterOf(r: Resource): Filter {
    if (r.kind === 'board') return 'board';
    if (r.kind === 'note') return 'doc';
    return isFolderResource(r.token) ? 'folder' : 'file';
  }

  let query = $state('');
  let filter = $state<Filter | null>(null);
  let openErrors: Record<string, string> = $state({});

  let all = $derived(collectResources($activeProject, $resourceData));
  let counts = $derived(new Map(FILTERS.map((f) => [f.id, all.filter((r) => filterOf(r) === f.id).length])));
  let shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) =>
      (!filter || filterOf(r) === filter) &&
      (!q || r.title.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q) || r.tags.some((t) => t.toLowerCase().includes(q)))
    );
  });
  let files = $derived(shown.filter((r) => r.kind !== 'board'));
  let boards = $derived(shown.filter((r) => r.kind === 'board'));
  let now = $derived.by(() => { all; return Date.now(); });

  const noteOf = (r: Resource) => (r.kind === 'note' ? $notes.find((n) => n.id === parseLinks(r.token)[0]?.id) : undefined);
  const caption = (r: Resource) => (r.lastUsed ? relativeDay(new Date(r.lastUsed).toISOString(), now) : '');

  async function open(r: Resource) {
    try {
      await openResource(r.token);
    } catch (e) {
      openErrors = { ...openErrors, [r.token]: e instanceof Error ? e.message : String(e) };
    }
  }
</script>

<div class="view">
  <header class="head">
    <button class="back" onclick={() => activeView.set($activeProject ? 'tasks' : 'home')} title="Back" aria-label="Back">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
    </button>
    <div class="titles">
      <h1>Resources</h1>
      <p class="subtitle">
        {$activeProject ? $activeProject.name : 'All projects'} · {all.length} {all.length === 1 ? 'item' : 'items'}, last used first · right-click an item for tags
      </p>
    </div>
  </header>

  <div class="filters">
    <input class="search" bind:value={query} placeholder="Search by name, path or tag…" />
    <button class="kind" class:on={filter === null} onclick={() => (filter = null)}>All</button>
    {#each FILTERS as f}
      {#if counts.get(f.id)}
        <button class="kind" class:on={filter === f.id} onclick={() => (filter = filter === f.id ? null : f.id)}>
          {f.label} <span class="n">{counts.get(f.id)}</span>
        </button>
      {/if}
    {/each}
  </div>

  {#if all.length === 0}
    <p class="empty">
      Nothing here yet. Tag a doc, whiteboard, file or folder with {$activeProject ? 'one of this project’s tags' : 'a project tag'},
      or attach something to a todo.
    </p>
  {:else if shown.length === 0}
    <p class="empty">No resource matches.</p>
  {:else}
    {#if files.length > 0}
      <section class="section">
        <h2>Files</h2>
        <div class="grid">
          {#each files as r (r.token)}
            {@const note = noteOf(r)}
            <ResourceTile {r} failed={openErrors[r.token]} onopen={() => open(r)} caption={caption(r)}
              pinned={note?.pinned} onpin={note ? () => setNotePinned(note.id, !note.pinned) : undefined} />
          {/each}
        </div>
      </section>
    {/if}
    {#if boards.length > 0}
      <section class="section">
        <h2>Whiteboards</h2>
        <div class="grid">
          {#each boards as r (r.token)}
            <ResourceTile {r} onopen={() => open(r)} caption={caption(r)} />
          {/each}
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .view {
    height: 100%; overflow-y: auto; padding: 28px 32px 24px;
    display: flex; flex-direction: column; gap: 16px;
  }
  .head { display: flex; align-items: center; gap: 12px; }
  .back {
    width: 36px; height: 36px; border-radius: 10px; border: none; flex-shrink: 0;
    background: var(--border); color: var(--text-3); cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .back:hover { background: var(--accent-bg-2); color: var(--accent); }
  h1 { font-size: 1.6rem; font-weight: 700; color: var(--text-1); }
  .subtitle { color: var(--text-6); font-size: 0.875rem; margin-top: 2px; }

  .filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .search {
    flex: 1; min-width: 180px; max-width: 360px; height: 34px; padding: 0 12px;
    border-radius: 9px; border: 1px solid var(--border-2); background: var(--surface);
    color: var(--text-2); font-size: 0.85rem; font-family: inherit;
  }
  .search:focus { outline: none; border-color: var(--accent); }
  .kind {
    height: 34px; padding: 0 12px; border-radius: 9px; cursor: pointer;
    border: 1px solid var(--border); background: transparent; color: var(--text-4);
    font-size: 0.8rem; font-family: inherit; display: flex; align-items: center; gap: 6px;
  }
  .kind:hover { border-color: var(--border-2); color: var(--text-2); }
  .kind.on { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
  .n { font-size: 0.7rem; opacity: 0.75; font-variant-numeric: tabular-nums; }

  .empty { color: var(--text-6); font-size: 0.875rem; padding: 12px 0; }

  .section { display: flex; flex-direction: column; gap: 8px; }
  h2 { font-size: 0.7rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-6); }
  /* File-manager icon view. */
  .grid {
    display: flex; flex-wrap: wrap; gap: 6px 4px; align-content: flex-start;
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 12px;
  }

  @media (max-width: 700px) {
    .view { padding: 16px; }
  }
</style>
