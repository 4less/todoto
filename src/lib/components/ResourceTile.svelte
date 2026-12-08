<script lang="ts">
  import { linkedFiles } from '$lib/stores';
  import { filePathOf } from '$lib/fileLinks';
  import { vaultStatus, VAULT_LABEL } from '$lib/vault';
  import { glyphOf, badgeOf, displayNameOf, GLYPH_COLOR, resourceMenu, type Resource } from '$lib/resources';

  // A resource drawn the way a file manager shows a file: a large icon for its
  // type with the name underneath. Used wherever resources are listed, so a doc,
  // a folder and a linked spreadsheet look like one family. Right-clicking a
  // tile opens the resource menu (tags and actions).

  let { r, onopen, failed = '', caption = '', onremove, removeTitle = 'Remove', pinned, onpin, active = false, menu = true }: {
    r: Resource;
    onopen: () => void;
    /** Why the last open attempt failed, if it did. */
    failed?: string;
    /** Small grey line under the name (e.g. when it was last used). */
    caption?: string;
    onremove?: () => void;
    removeTitle?: string;
    /** Pin state. With `onpin` it is a toggle; without, a pinned tile just shows the marker. */
    pinned?: boolean;
    onpin?: () => void;
    /** Highlights the tile, e.g. while what it opens is showing. */
    active?: boolean;
    /** Whether right-click opens the resource menu. */
    menu?: boolean;
  } = $props();

  const glyph = $derived(glyphOf(r));
  const color = $derived(GLYPH_COLOR[glyph]);
  const badge = $derived(badgeOf(r));
  const name = $derived(displayNameOf(r));
  // The lock badge of a file with an encrypted copy in the repo.
  const path = $derived(r.kind === 'file' ? filePathOf(r.token) : '');
  const hasCopy = $derived(!!path && $linkedFiles.some((f) => f.id === path && f.vault));
  const vault = $derived(hasCopy ? $vaultStatus[path] : undefined);
  const tooltip = $derived(
    r.missing ? 'This resource no longer exists'
      : failed ? `${failed}: ${r.subtitle}`
      : [r.kind === 'file' ? r.subtitle : name, r.kind === 'file' ? '' : r.subtitle, r.tags.map((t) => `#${t}`).join(' ')]
          .filter(Boolean).join(' · ')
  );

  function onContextMenu(e: MouseEvent) {
    if (!menu || r.missing) return;
    e.preventDefault();
    resourceMenu.set({ token: r.token, x: e.clientX, y: e.clientY });
  }
</script>

<div class="tile" class:active class:dim={r.missing || !!failed} oncontextmenu={onContextMenu} role="group">
  <button class="open" onclick={onopen} disabled={r.missing} title={tooltip}>
    <span class="art">
      {#if glyph === 'board'}
        <svg width="46" height="48" viewBox="0 0 46 48" fill="none" aria-hidden="true">
          <rect x="2" y="6" width="42" height="28" rx="4" fill="var(--surface)" stroke={color} stroke-width="2"/>
          <rect x="8" y="12" width="11" height="9" rx="1.5" fill={color} opacity="0.85"/>
          <rect x="24" y="16" width="13" height="10" rx="1.5" fill={color} opacity="0.45"/>
          <path d="M23 34v8M14 43h18" stroke={color} stroke-width="2" stroke-linecap="round"/>
        </svg>
      {:else if glyph === 'todo'}
        <svg width="40" height="48" viewBox="0 0 40 48" fill="none" aria-hidden="true">
          <rect x="3" y="7" width="34" height="34" rx="8" fill="var(--surface)" stroke={color} stroke-width="2"/>
          <path d="M12 24l6 6 11-12" stroke={color} stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      {:else if glyph === 'folder'}
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path d="M4 13a4 4 0 0 1 4-4h10.5a3 3 0 0 1 2.3 1.1L23.5 14H40a4 4 0 0 1 4 4v2H4z" fill={color} opacity="0.75"/>
          <path d="M4 19h40v17a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill={color}/>
        </svg>
      {:else}
        <!-- A page with a folded corner; the inside hints at the type and the
             badge names it. -->
        <svg width="40" height="48" viewBox="0 0 40 48" fill="none" aria-hidden="true">
          <path d="M6 1h19l12 12v30a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4z" fill="var(--surface)" stroke="var(--border-2)" stroke-width="1.5"/>
          <path d="M25 1v8a4 4 0 0 0 4 4h8" fill={color} fill-opacity="0.18" stroke="var(--border-2)" stroke-width="1.5" stroke-linejoin="round"/>
          {#if glyph === 'sheet'}
            <path d="M8 17h20v9H8zM8 21.5h20M14.5 17v9M21.5 17v9" stroke={color} stroke-width="1.3" opacity="0.7"/>
          {:else if glyph === 'image'}
            <circle cx="12" cy="18" r="2.2" fill={color} opacity="0.7"/>
            <path d="M8 27l7-6 5 4 4-3 6 5z" fill={color} opacity="0.55"/>
          {:else if glyph === 'slides'}
            <path d="M10 26v-3M15 26v-7M20 26v-5M25 26v-9" stroke={color} stroke-width="2.4" stroke-linecap="round" opacity="0.7"/>
          {:else if glyph === 'code'}
            <path d="M14 17l-5 4.5 5 4.5M24 17l5 4.5-5 4.5" stroke={color} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>
          {:else if glyph === 'media'}
            <path d="M15 16.5v10l9-5z" fill={color} opacity="0.7"/>
          {:else if glyph === 'archive'}
            <path d="M18 14h3M21 17h3M18 20h3M21 23h3" stroke={color} stroke-width="2" stroke-linecap="round" opacity="0.7"/>
          {:else}
            <path d="M8 17h13M8 21.5h20M8 26h16" stroke={color} stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>
          {/if}
          {#if badge}
            <rect x="5" y="31" width="30" height="12" rx="3" fill={color}/>
            <text x="20" y="40" text-anchor="middle" font-size="8" font-weight="700" fill="#fff" font-family="inherit" letter-spacing="0.3">{badge}</text>
          {/if}
        </svg>
      {/if}
      {#if hasCopy}
        <span class="lock {vault ?? ''}" title={vault ? VAULT_LABEL[vault] : 'Encrypted copy in the repo'}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
        </span>
      {/if}
    </span>
    <span class="name">{name}</span>
    {#if caption}<span class="caption">{caption}</span>{/if}
  </button>

  {#if onpin}
    <button class="corner left" class:on={pinned} onclick={onpin}
      title={pinned ? 'Unpin from dashboard' : 'Pin to dashboard'} aria-label={pinned ? 'Unpin from dashboard' : 'Pin to dashboard'}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 4 4v2H6v-2l4-4z"/></svg>
    </button>
  {:else if pinned}
    <span class="corner left on fixed" title="Pinned">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 4 4v2H6v-2l4-4z"/></svg>
    </span>
  {/if}
  {#if onremove}
    <button class="corner right" onclick={onremove} title={removeTitle} aria-label={removeTitle}>✕</button>
  {/if}
</div>

<style>
  .tile { position: relative; width: 96px; flex-shrink: 0; }
  .tile.dim { opacity: 0.5; }

  .open {
    width: 100%; display: flex; flex-direction: column; align-items: center; gap: 5px;
    padding: 8px 4px 6px; border-radius: 10px; border: 1px solid transparent;
    background: transparent; cursor: pointer; font-family: inherit;
  }
  .open:hover:not(:disabled) { background: var(--surface-alt); border-color: var(--border); }
  .open:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .open:disabled { cursor: default; }
  .tile.active .open { background: var(--accent-bg); border-color: var(--accent); }

  .art { position: relative; height: 48px; display: flex; align-items: center; justify-content: center; }
  /* Lock badge: grey = no access here, green = in sync, yellow = needs an update. */
  .lock {
    position: absolute; right: -9px; bottom: -3px; width: 19px; height: 19px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    background: var(--text-6); color: #fff; border: 2px solid var(--surface);
  }
  .lock.synced { background: var(--green); }
  .lock.local-newer, .lock.repo-newer, .lock.conflict { background: var(--yellow); }
  .name {
    width: 100%; text-align: center; color: var(--text-2);
    font-size: 0.74rem; line-height: 1.25; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .open:hover:not(:disabled) .name { color: var(--accent); }
  .tile.dim .name { text-decoration: line-through; }
  .caption { font-size: 0.66rem; color: var(--text-7); white-space: nowrap; }

  .corner {
    position: absolute; top: 3px; width: 20px; height: 20px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--surface); color: var(--text-6);
    cursor: pointer; font-size: 0.6rem; opacity: 0;
    display: flex; align-items: center; justify-content: center;
  }
  .corner.left { left: 3px; }
  .corner.right { right: 3px; }
  .tile:hover .corner, .corner:focus-visible, .corner.on { opacity: 1; }
  .corner.on { color: var(--accent); border-color: var(--accent); }
  .corner.left:hover { color: var(--accent); border-color: var(--accent); }
  .corner.right:hover { color: var(--red); border-color: var(--red); }
  .corner.fixed { cursor: default; pointer-events: none; }

  @media (hover: none) {
    .corner { opacity: 1; }
  }
</style>
