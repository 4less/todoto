<script lang="ts">
  import { onMount } from 'svelte';
  import { notes } from '$lib/stores';
  import {
    dictCard, dictDefine, dictIdOf, isDictEntry, splitEntry, findEntryByWord,
    createEntry, saveEntryTldr, openEntryPage,
  } from '$lib/dictionary';

  // Mounted once for the whole app. Shows the flashcard of a dictionary link
  // (`[word](dict:<id>)`) on hover or click, wherever the link is rendered, and
  // the small "define this word" form the editors' Define button asks for.

  const CARD_W = 320;
  const LINK = 'a[href^="dict:"]';

  // ── Flashcard ──────────────────────────────────────────────────────────────
  let entry = $derived($dictCard ? $notes.find((n) => n.id === $dictCard!.id) : undefined);
  let parts = $derived(splitEntry(entry?.content ?? ''));
  let editing = $state(false);
  let draft = $state('');
  let overCard = false;
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let hoveredLink: Element | null = null;

  const clamp = (x: number, w: number) => Math.max(8, Math.min(x, window.innerWidth - w - 8));
  function clear(t: ReturnType<typeof setTimeout> | null) { if (t) clearTimeout(t); }

  function show(link: Element, sticky: boolean) {
    const id = dictIdOf(link.getAttribute('href'));
    if (!id) return;
    const rect = link.getBoundingClientRect();
    editing = false;
    dictCard.set({ id, x: rect.left, y: rect.bottom + 6, sticky });
  }
  function closeCard() { clear(showTimer); clear(hideTimer); editing = false; dictCard.set(null); }
  function scheduleHide() {
    clear(hideTimer);
    hideTimer = setTimeout(() => {
      if (!overCard && $dictCard && !$dictCard.sticky && !editing) dictCard.set(null);
    }, 250);
  }

  function linkAt(e: Event): Element | null {
    return e.target instanceof Element ? e.target.closest(LINK) : null;
  }

  function onMouseMove(e: MouseEvent) {
    const link = linkAt(e);
    if (link === hoveredLink) {
      // Keeps the editor's own link tooltip from also opening over a dictionary link.
      if (link && e.buttons === 0) e.stopPropagation();
      return;
    }
    hoveredLink = link;
    clear(showTimer);
    if (link) {
      if (e.buttons === 0) e.stopPropagation();
      clear(hideTimer);
      if ($dictCard?.sticky || $dictDefine) return;
      showTimer = setTimeout(() => { if (hoveredLink === link && link.isConnected) show(link, false); }, 300);
    } else {
      scheduleHide();
    }
  }

  function onClick(e: MouseEvent) {
    const link = linkAt(e);
    if (link) {
      e.preventDefault();
      e.stopPropagation();
      clear(showTimer);
      show(link, true);
      return;
    }
    const inside = e.target instanceof Element && e.target.closest('.dict-card, .dict-define');
    if (!inside) {
      if ($dictCard) closeCard();
      // The form opens on the Define button's pointerdown; the click that
      // completes that same press must not count as a click outside it.
      if ($dictDefine && defineArmed) dictDefine.set(null);
    }
  }

  // Runs before the Define button's own handler, so the press that opens the form never arms it.
  function onPointerDown() { if ($dictDefine) defineArmed = true; }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if ($dictDefine) { e.stopPropagation(); dictDefine.set(null); }
    else if ($dictCard) { e.stopPropagation(); closeCard(); }
  }

  onMount(() => {
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeydown, true);
    return () => {
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeydown, true);
    };
  });

  function startEdit() {
    draft = parts.tldr;
    editing = true;
    dictCard.update((c) => (c ? { ...c, sticky: true } : c));
  }
  async function saveEdit() {
    if (!$dictCard) return;
    await saveEntryTldr($dictCard.id, draft);
    editing = false;
  }

  // ── Define form ────────────────────────────────────────────────────────────
  let word = $state('');
  let tldr = $state('');
  let saving = $state(false);
  let seeded: object | null = null;
  // False until a new press starts after the form opened.
  let defineArmed = false;
  $effect(() => {
    const req = $dictDefine;
    if (req === seeded) return;
    seeded = req;
    word = req?.word ?? '';
    tldr = '';
    saving = false;
    if (req) { defineArmed = false; closeCard(); }
  });

  let exact = $derived(findEntryByWord(word, $notes));
  let similar = $derived.by(() => {
    const w = word.trim().toLowerCase();
    if (!w || exact) return [];
    return $notes.filter((n) => isDictEntry(n) && (n.title.toLowerCase().includes(w) || w.includes(n.title.toLowerCase()))).slice(0, 3);
  });

  function link(id: string) {
    $dictDefine?.apply(id);
    dictDefine.set(null);
  }
  async function createAndLink() {
    if (!word.trim() || !tldr.trim() || saving) return;
    saving = true;
    try {
      const note = await createEntry(word, tldr);
      link(note.id);
    } finally {
      saving = false;
    }
  }
  function focusOnMount(el: HTMLElement) { el.focus(); }
</script>

{#if $dictCard}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="dict-card" role="dialog" aria-label="Dictionary entry" tabindex="-1"
    style="left:{clamp($dictCard.x, CARD_W)}px; top:{Math.min($dictCard.y, window.innerHeight - 140)}px; width:{CARD_W}px"
    onmouseenter={() => { overCard = true; clear(hideTimer); }}
    onmouseleave={() => { overCard = false; scheduleHide(); }}>
    {#if !entry}
      <div class="missing">This dictionary entry no longer exists.</div>
    {:else}
      <div class="top">
        <span class="title">{entry.title}</span>
        {#if !editing}
          <button class="ghost" onclick={startEdit} title="Edit the short explanation">Edit</button>
        {/if}
      </div>
      {#if editing}
        <textarea class="field" rows="4" bind:value={draft} use:focusOnMount
          onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void saveEdit(); } }}></textarea>
        <div class="actions">
          <button class="ghost" onclick={() => openEntryPage(entry!.id)} title="Open this entry as a full page to write a longer article">
            {parts.article ? 'Open full page' : 'Write an article'}
          </button>
          <span class="spacer"></span>
          <button class="ghost" onclick={() => (editing = false)}>Cancel</button>
          <button class="primary" onclick={saveEdit}>Save</button>
        </div>
      {:else}
        <div class="tldr" class:empty={!parts.tldr}>{parts.tldr || 'No explanation yet.'}</div>
        {#if parts.article}
          <div class="actions">
            <button class="more" onclick={() => openEntryPage(entry!.id)}>Open full page →</button>
          </div>
        {/if}
      {/if}
    {/if}
  </div>
{/if}

{#if $dictDefine}
  <div class="dict-define" role="dialog" aria-label="Define a word"
    style="left:{clamp($dictDefine.x, CARD_W)}px; top:{Math.min($dictDefine.y, window.innerHeight - 260)}px; width:{CARD_W}px">
    <div class="label">Dictionary entry</div>
    <input class="field word" bind:value={word} placeholder="Word or concept" />
    {#if exact}
      <div class="tldr">{splitEntry(exact.content).tldr || 'No explanation yet.'}</div>
      <div class="actions">
        <span class="spacer"></span>
        <button class="ghost" onclick={() => dictDefine.set(null)}>Cancel</button>
        <button class="primary" use:focusOnMount onclick={() => link(exact!.id)}>Link to this entry</button>
      </div>
    {:else}
      <textarea class="field" rows="3" bind:value={tldr} use:focusOnMount placeholder="Short explanation (shown on the flashcard)…"
        onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void createAndLink(); } }}></textarea>
      {#if similar.length > 0}
        <div class="similar">
          <span class="label">Or link to</span>
          {#each similar as n (n.id)}
            <button class="chip" onclick={() => link(n.id)} title={splitEntry(n.content).tldr}>{n.title}</button>
          {/each}
        </div>
      {/if}
      <div class="actions">
        <span class="hint">Enter saves · Shift+Enter new line</span>
        <span class="spacer"></span>
        <button class="ghost" onclick={() => dictDefine.set(null)}>Cancel</button>
        <button class="primary" disabled={!word.trim() || !tldr.trim() || saving} onclick={createAndLink}>Create and link</button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .dict-card, .dict-define {
    position: fixed; z-index: 395;
    background: var(--surface); border: 1px solid var(--border-2); border-radius: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    padding: 12px; display: flex; flex-direction: column; gap: 8px;
  }
  .top { display: flex; align-items: baseline; gap: 8px; }
  .title { flex: 1; min-width: 0; font-weight: 700; font-size: 0.95rem; color: var(--text-1); overflow-wrap: anywhere; }
  .tldr { font-size: 0.85rem; line-height: 1.45; color: var(--text-2); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 220px; overflow-y: auto; }
  .tldr.empty, .missing { color: var(--text-7); font-size: 0.82rem; }
  .label { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-6); }
  .field {
    width: 100%; box-sizing: border-box; padding: 7px 9px; border-radius: 8px;
    border: 1px solid var(--border-2); background: var(--bg); color: var(--text-1);
    font-family: inherit; font-size: 0.85rem; line-height: 1.4; resize: vertical;
  }
  .field:focus { outline: none; border-color: var(--accent); }
  .word { font-weight: 600; }
  .actions { display: flex; align-items: center; gap: 6px; }
  .spacer { flex: 1; }
  .hint { font-size: 0.68rem; color: var(--text-7); }
  .ghost, .primary, .more, .chip {
    border-radius: 7px; cursor: pointer; font-family: inherit; font-size: 0.78rem; padding: 5px 9px;
  }
  .ghost { border: none; background: transparent; color: var(--text-5); }
  .ghost:hover { color: var(--accent); background: var(--accent-bg); }
  .primary { border: 1px solid var(--accent); background: var(--accent); color: #fff; }
  .primary:disabled { opacity: 0.45; cursor: default; }
  .more { border: none; background: transparent; color: var(--accent); padding-left: 0; }
  .more:hover { text-decoration: underline; }
  .similar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .chip { border: 1px solid var(--border-2); background: transparent; color: var(--text-3); }
  .chip:hover { border-color: var(--accent); color: var(--accent); }

  /* Dictionary links, wherever markdown is rendered. */
  :global(a[href^="dict:"]) {
    color: inherit !important; text-decoration: underline dotted var(--accent) !important;
    text-underline-offset: 3px; cursor: help;
  }
  :global(a[href^="dict:"]:hover) { background: var(--accent-bg); border-radius: 3px; }
</style>
