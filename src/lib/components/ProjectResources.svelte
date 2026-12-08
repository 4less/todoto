<script lang="ts">
  import { whiteboards, openWhiteboardId, activeProject, activeProjectTags, notes, activeView } from '$lib/stores';
  import { api } from '$lib/api';
  import { linkToken } from '$lib/links';
  import { canLinkFiles, fileDropOnProject } from '$lib/fileLinks';
  import { collectResources, openResource, resourceMenu } from '$lib/resources';
  import { resourceData } from '$lib/resourceData';
  import ResourceTile from './ResourceTile.svelte';
  import AddTile from './AddTile.svelte';
  import type { Whiteboard } from '$lib/types';

  // The project's resources, above its tasks. A resource belongs to a project
  // by carrying one of its tags (or by being attached to one of its todos).
  //
  // Two separate lines, because they are different things: files — docs, linked
  // files and folders — as one row of icons, most recently used first; and
  // whiteboards as a line of their own. The full list, search and management
  // live in the Resources view behind "All resources".
  let all = $derived(collectResources($activeProject, $resourceData));
  let files = $derived(all.filter((r) => r.kind !== 'board'));
  let boards = $derived(all.filter((r) => r.kind === 'board'));

  async function createDoc() {
    const note = await api.saveNote({ title: `${$activeProject?.name ?? 'New'} doc`, content: '', tags: [...$activeProjectTags] });
    notes.update((ns) => [...ns, note]);
    await openResource(linkToken('note', note.id));
  }

  async function createBoard() {
    const now = new Date().toISOString();
    const board: Whiteboard = {
      id: crypto.randomUUID(),
      name: `${$activeProject?.name ?? 'New'} board`,
      tags: [...$activeProjectTags],
      nodes: [],
      edges: [],
      created_at: now,
      updated_at: now,
    };
    const next = [...$whiteboards, board];
    whiteboards.set(next);
    await api.saveWhiteboards(next);
    openWhiteboardId.set(board.id);
  }
</script>

<!-- `data-drop-resources` marks this as the place where files dragged in from
     the file manager join the project (see listenForFileDrops). -->
<section class="panel" class:drop={$fileDropOnProject} data-drop-resources>
  <div class="head">
    <span class="label">Resources</span>
    {#if canLinkFiles() && files.length > 0}<span class="hint">Drop files or folders here to add them</span>{/if}
    <button class="all" onclick={() => activeView.set('resources')} title="See, search and manage every resource of this project">
      All resources <span class="count">{all.length}</span>
    </button>
  </div>

  <div class="row">
    <div class="tiles">
      {#each files as r (r.token)}
        <ResourceTile {r} onopen={() => openResource(r.token).catch(() => activeView.set('resources'))} />
      {/each}
    </div>
    <AddTile label="New doc" icon="doc" title="Create a doc tagged for this project" onclick={createDoc} />
    {#if files.length === 0}
      <span class="empty">
        No files yet.{#if canLinkFiles()} Drop files or folders here, or tag a doc with one of this project’s tags.{/if}
      </span>
    {/if}
  </div>

  <div class="boards">
    <span class="label">Whiteboards</span>
    {#each boards as b (b.token)}
      <button class="board" onclick={() => openResource(b.token)} title="Open “{b.title}”"
        oncontextmenu={(e) => { e.preventDefault(); resourceMenu.set({ token: b.token, x: e.clientX, y: e.clientY }); }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
        <span class="board-name">{b.title}</span>
      </button>
    {/each}
    <button class="board new" onclick={createBoard} title="Create a whiteboard for this project">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      New
    </button>
  </div>
</section>

<style>
  .panel {
    margin: 0 var(--pad-x, 24px); padding: 10px 12px;
    border: 1px solid var(--border); border-radius: 14px; background: var(--surface);
    display: flex; flex-direction: column; gap: 6px;
  }
  .panel.drop { border-color: var(--accent); background: var(--accent-bg); }

  .head { display: flex; align-items: center; gap: 10px; }
  .label {
    font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--text-6); flex-shrink: 0;
  }
  .hint { font-size: 0.72rem; color: var(--text-7); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .all {
    margin-left: auto; flex-shrink: 0; display: flex; align-items: center; gap: 7px;
    height: 26px; padding: 0 10px; border-radius: 8px; cursor: pointer;
    border: 1px solid var(--border); background: transparent; color: var(--text-4);
    font-size: 0.78rem; font-family: inherit;
  }
  .all:hover { color: var(--accent); border-color: var(--accent); background: var(--accent-bg); }
  .count {
    font-size: 0.68rem; color: var(--text-6); background: var(--bg);
    border-radius: 6px; padding: 1px 5px; font-variant-numeric: tabular-nums;
  }

  .row { display: flex; align-items: flex-start; gap: 2px; }
  /* One row of tiles: those that don't fit wrap onto lines the max-height hides. */
  .tiles {
    min-width: 0; display: flex; flex-wrap: wrap; gap: 2px;
    max-height: 100px; overflow: hidden;
  }
  .empty { align-self: center; padding-left: 8px; font-size: 0.8rem; color: var(--text-7); }

  .boards {
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding-top: 8px; border-top: 1px solid var(--border);
  }
  .board {
    display: flex; align-items: center; gap: 7px; height: 28px; max-width: 220px;
    padding: 0 10px; border-radius: 8px; cursor: pointer;
    border: 1px solid var(--border); background: var(--bg); color: var(--text-3);
    font-size: 0.8rem; font-family: inherit;
  }
  .board svg { flex-shrink: 0; color: var(--accent-purple); }
  .board:hover { color: var(--accent); border-color: var(--border-2); }
  .board-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .board.new { border-style: dashed; border-color: var(--border-2); background: transparent; color: var(--text-5); gap: 5px; }
  .board.new svg { color: currentColor; }
  .board.new:hover { color: var(--accent); border-color: var(--accent); background: var(--accent-bg); }

  @media (max-width: 600px) {
    .hint { display: none; }
  }
</style>
