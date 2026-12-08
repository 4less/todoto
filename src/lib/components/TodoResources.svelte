<script lang="ts">
  import { notes } from '$lib/stores';
  import { linkToken } from '$lib/links';
  import { attachResources, detachResource } from '$lib/todoActions';
  import { canLinkFiles } from '$lib/fileLinks';
  import { resolveResource, byLastUsed, openResource, type Resource } from '$lib/resources';
  import { resourceData } from '$lib/resourceData';
  import AddTile from './AddTile.svelte';
  import { api } from '$lib/api';
  import LinkPicker from './LinkPicker.svelte';
  import ResourceTile from './ResourceTile.svelte';
  import type { Todo } from '$lib/types';

  // The resources attached to one todo. They are references: the todo doesn't
  // own them, so removing a chip (or deleting the todo) leaves the doc, board,
  // todo or file it pointed at untouched.

  let { todo, mainOpen = false, onToggleMain }: {
    todo: Todo;
    /** Whether the todo's own notes are showing. */
    mainOpen?: boolean;
    /** Opens or closes the todo's own notes. */
    onToggleMain: () => void;
  } = $props();

  // Every todo has one markdown file of its own — its notes, stored at
  // task-notes/<id>.md. It leads the row, pinned as "main", so the notes read
  // as the first of the todo's documents rather than a separate thing.
  const main = $derived<Resource>({
    token: 'main', kind: 'file', title: 'main.md',
    subtitle: todo.notes?.trim() ? 'The notes of this todo' : 'The notes of this todo (empty)',
    tags: [], lastUsed: 0, usedBy: 0,
  });

  let picking = $state(false);

  // Most recently used first, so the one row that shows holds what matters now.
  let items = $derived(
    (todo.resources ?? [])
      .map((token) => resolveResource(token, $resourceData))
      .filter((r): r is Resource => r !== null)
      .sort(byLastUsed)
  );

  // The chips are clipped to one row; "More" appears only when some are hidden.
  let chipsEl: HTMLElement | null = $state(null);
  let expanded = $state(false);
  let overflowing = $state(false);
  $effect(() => {
    const el = chipsEl;
    if (!el) return;
    items; expanded;
    const measure = () => { if (!expanded) overflowing = el.scrollHeight > el.clientHeight + 1; };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  // Token → reason the last open attempt failed (e.g. file not on this computer).
  let openErrors: Record<string, string> = $state({});
  async function open(r: Resource) {
    try {
      await openResource(r.token);
      if (openErrors[r.token]) { const { [r.token]: _gone, ...rest } = openErrors; openErrors = rest; }
    } catch (e) {
      openErrors = { ...openErrors, [r.token]: e instanceof Error ? e.message : String(e) };
    }
  }

  async function onPicked(tokens: string[]) {
    picking = false;
    await attachResources(todo, tokens);
  }

  // A new doc starts with the todo's title and tags, so it shows up in the same
  // project(s) as the todo without any extra tagging.
  async function newDoc() {
    const note = await api.saveNote({ title: todo.title || 'Untitled', content: '', tags: [...todo.tags] });
    notes.update((ns) => [...ns, note]);
    const token = linkToken('note', note.id);
    await attachResources(todo, [token]);
    await openResource(token);
  }
</script>

<div class="res">
  <ResourceTile r={main} pinned active={mainOpen} onopen={onToggleMain} menu={false} />
  {#if items.length > 0}
    <div class="chips" class:expanded bind:this={chipsEl}>
      {#each items as r (r.token)}
        <ResourceTile {r} failed={openErrors[r.token]} onopen={() => open(r)}
          onremove={() => detachResource(todo, r.token)} removeTitle="Detach (keeps the resource)" />
      {/each}
    </div>
    {#if overflowing || expanded}
      <button class="more" onclick={() => (expanded = !expanded)}>{expanded ? 'Less' : `More… (${items.length})`}</button>
    {/if}
  {/if}

  <div class="actions">
    <AddTile label="Attach" icon="attach" title="Attach an existing doc, board or todo" onclick={() => (picking = true)} />
    <AddTile label="New doc" icon="doc" title="Create a doc and attach it" onclick={newDoc} />
    {#if canLinkFiles() && items.length === 0}<span class="hint">or drop files or folders here to link them</span>{/if}
  </div>
</div>

{#if picking}
  <LinkPicker initialKinds={['note', 'board']} onconfirm={onPicked} oncancel={() => (picking = false)} />
{/if}

<style>
  .res {
    display: flex; align-items: flex-start; gap: 6px;
    padding: 2px 12px 8px 40px;
  }
  /* One row of tiles: those that don't fit wrap onto lines the max-height hides. */
  .chips {
    display: flex; flex-wrap: wrap; gap: 2px; min-width: 0;
    max-height: 100px; overflow: hidden;
  }
  .chips.expanded { max-height: none; }
  .actions { display: flex; align-items: flex-start; gap: 2px; flex-shrink: 0; }


  .more {
    display: flex; align-items: center; height: 26px; flex-shrink: 0; margin-top: 6px;
    padding: 0 8px; border-radius: 8px; border: 1px solid var(--border);
    background: transparent; color: var(--text-5); cursor: pointer;
    font-size: 0.78rem; font-family: inherit; white-space: nowrap;
  }
  .more:hover { color: var(--accent); border-color: var(--accent); background: var(--accent-bg); }
  .hint { font-size: 0.72rem; color: var(--text-7); white-space: nowrap; align-self: center; padding-left: 6px; }

  @media (max-width: 600px) {
    .res { padding-left: 12px; flex-wrap: wrap; }
  }
</style>
