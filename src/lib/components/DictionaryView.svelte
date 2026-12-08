<script lang="ts">
  import { notes } from '$lib/stores';
  import { isDictEntry, splitEntry, createEntry, openEntryPage, dictHref } from '$lib/dictionary';

  // Every dictionary entry, alphabetically, as a list of flashcards. An entry
  // with an article opens as a full page; the others are complete as shown.

  let query = $state('');
  let entries = $derived(
    $notes.filter(isDictEntry).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
  );
  let shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) : entries;
  });
  // How often each entry is linked from other docs.
  let uses = $derived.by(() => {
    const m = new Map<string, number>();
    for (const e of entries) {
      const needle = `(${dictHref(e.id)})`;
      m.set(e.id, $notes.filter((n) => n.id !== e.id && n.content.includes(needle)).length);
    }
    return m;
  });

  let newWord = $state('');
  let newTldr = $state('');
  let adding = $state(false);
  async function add() {
    if (!newWord.trim() || !newTldr.trim()) return;
    await createEntry(newWord, newTldr);
    newWord = ''; newTldr = ''; adding = false;
  }
</script>

<div class="view">
  <header class="head">
    <div>
      <h1>Dictionary</h1>
      <p class="subtitle">{entries.length} {entries.length === 1 ? 'entry' : 'entries'} · select a word in a doc and press “Define” to add one</p>
    </div>
    <button class="add" onclick={() => (adding = !adding)}>{adding ? 'Cancel' : 'New entry'}</button>
  </header>

  {#if adding}
    <div class="card form">
      <input class="field" bind:value={newWord} placeholder="Word or concept" />
      <textarea class="field" rows="3" bind:value={newTldr} placeholder="Short explanation…"></textarea>
      <button class="add primary" disabled={!newWord.trim() || !newTldr.trim()} onclick={add}>Create</button>
    </div>
  {/if}

  <input class="field search" bind:value={query} placeholder="Search entries…" />

  {#if entries.length === 0}
    <p class="empty">No entries yet. Select a word in a doc or in a todo’s notes, then press the book icon in the toolbar.</p>
  {:else if shown.length === 0}
    <p class="empty">No entry matches.</p>
  {:else}
    <div class="list">
      {#each shown as n (n.id)}
        {@const p = splitEntry(n.content)}
        <div class="card">
          <div class="top">
            <span class="title">{n.title}</span>
            {#if uses.get(n.id)}<span class="uses">linked in {uses.get(n.id)} {uses.get(n.id) === 1 ? 'doc' : 'docs'}</span>{/if}
          </div>
          <div class="tldr">{p.tldr || 'No explanation yet.'}</div>
          <button class="open" onclick={() => openEntryPage(n.id)}>{p.article ? 'Open full page →' : 'Edit'}</button>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .view { height: 100%; overflow-y: auto; padding: 28px 32px 24px; display: flex; flex-direction: column; gap: 14px; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  h1 { font-size: 1.6rem; font-weight: 700; color: var(--text-1); }
  .subtitle { color: var(--text-6); font-size: 0.875rem; margin-top: 2px; }
  .add {
    height: 34px; padding: 0 14px; border-radius: 9px; cursor: pointer; flex-shrink: 0;
    border: 1px solid var(--border-2); background: transparent; color: var(--text-3);
    font-size: 0.82rem; font-family: inherit;
  }
  .add:hover { border-color: var(--accent); color: var(--accent); }
  .add.primary { align-self: flex-end; background: var(--accent); border-color: var(--accent); color: #fff; }
  .add.primary:disabled { opacity: 0.45; cursor: default; }
  .field {
    box-sizing: border-box; padding: 8px 12px; border-radius: 9px;
    border: 1px solid var(--border-2); background: var(--surface); color: var(--text-1);
    font-family: inherit; font-size: 0.85rem; resize: vertical;
  }
  .field:focus { outline: none; border-color: var(--accent); }
  .search { max-width: 360px; }
  .empty { color: var(--text-6); font-size: 0.875rem; }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 12px 14px; display: flex; flex-direction: column; gap: 6px;
  }
  .form { max-width: 480px; }
  .top { display: flex; align-items: baseline; gap: 8px; }
  .title { flex: 1; min-width: 0; font-weight: 700; color: var(--text-1); overflow-wrap: anywhere; }
  .uses { font-size: 0.68rem; color: var(--text-7); white-space: nowrap; }
  .tldr { font-size: 0.85rem; line-height: 1.45; color: var(--text-3); white-space: pre-wrap; overflow-wrap: anywhere; }
  .open {
    align-self: flex-start; margin-top: 2px; padding: 0; border: none; background: transparent;
    color: var(--accent); cursor: pointer; font-family: inherit; font-size: 0.78rem;
  }
  .open:hover { text-decoration: underline; }
  @media (max-width: 700px) { .view { padding: 16px; } }
</style>
