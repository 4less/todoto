<script lang="ts">
  import { linkedFiles, notes } from '$lib/stores';
  import { parseLinks } from '$lib/links';
  import { filePathOf, forgetLinkedFile, canLinkFiles, openWithApps, openLinkedFileWith, type OpenWithApp } from '$lib/fileLinks';
  import { resourceUsage } from '$lib/stores';
  import { resourceMenu, resolveResource, openResource, displayNameOf } from '$lib/resources';
  import { resourceData, setResourceTags, setNotePinned, deleteBoard } from '$lib/resourceData';
  import { isFolderResource } from '$lib/fileLinks';
  import { vaultKey, showSettings } from '$lib/stores';
  import { vaultStatus, VAULT_LABEL, saveEncryptedCopy, restoreFromCopy, removeEncryptedCopy } from '$lib/vault';
  import TagInput from './TagInput.svelte';

  // The right-click menu of a resource tile, mounted once for the whole app.
  // Its main job is tags: a resource's tags decide which projects it shows in,
  // so adding one here is how a doc, board, file or folder joins a project.

  const WIDTH = 280;

  let r = $derived($resourceMenu ? resolveResource($resourceMenu.token, $resourceData) : null);
  let id = $derived(r && r.kind !== 'file' ? parseLinks(r.token)[0]?.id ?? '' : '');
  let note = $derived(r?.kind === 'note' ? $notes.find((n) => n.id === id) : undefined);
  let hasEntry = $derived(!!r && r.kind === 'file' && $linkedFiles.some((f) => f.id === filePathOf(r.token)));

  // Edited locally and saved on every change; re-seeded whenever the menu opens.
  let tags = $state<string[]>([]);
  let confirmDelete = $state(false);
  // Encrypted copy in the repo (files only, desktop app only).
  let path = $derived(r && r.kind === 'file' ? filePathOf(r.token) : '');
  let copy = $derived(path ? $linkedFiles.find((f) => f.id === path)?.vault : undefined);
  let status = $derived(copy ? $vaultStatus[path] : undefined);
  let canVault = $derived(!!r && r.kind === 'file' && !isFolderResource(r.token) && canLinkFiles());
  let vaultBusy = $state('');
  let vaultError = $state('');
  let confirmVault = $state<'overwrite' | 'remove' | null>(null);
  async function vault(label: string, fn: (path: string) => Promise<void>) {
    vaultBusy = label; vaultError = ''; confirmVault = null;
    try { await fn(path); }
    catch (e) { vaultError = e instanceof Error ? e.message : String(e); }
    finally { vaultBusy = ''; }
  }

  // "Open with": the app list is fetched when the row is first expanded.
  let apps = $state<OpenWithApp[] | null>(null);
  let appsError = $state('');
  let appsOpen = $state(false);
  let seededFor: string | null = null;
  $effect(() => {
    const token = $resourceMenu?.token ?? null;
    if (token === seededFor) return;
    seededFor = token;
    tags = r ? [...r.tags] : [];
    confirmDelete = false;
    apps = null; appsError = ''; appsOpen = false;
    vaultBusy = ''; vaultError = ''; confirmVault = null;
  });

  async function toggleApps() {
    appsOpen = !appsOpen;
    if (!appsOpen || apps || !r) return;
    try { apps = await openWithApps(r.token); }
    catch (e) { appsError = e instanceof Error ? e.message : String(e); apps = []; }
  }
  async function openWith(app: OpenWithApp) {
    const token = r!.token;
    try {
      await openLinkedFileWith(token, app.id);
      resourceUsage.update((u) => ({ ...u, [token]: Date.now() }));
      close();
    } catch (e) { appsError = e instanceof Error ? e.message : String(e); }
  }

  // Kept inside the window: the menu opens at the pointer but never off-screen.
  let left = $derived($resourceMenu ? Math.max(8, Math.min($resourceMenu.x, window.innerWidth - WIDTH - 8)) : 0);
  let top = $derived($resourceMenu ? Math.max(8, Math.min($resourceMenu.y, window.innerHeight - 260)) : 0);

  function close() { resourceMenu.set(null); }
  async function act(fn: () => Promise<unknown> | unknown) {
    close();
    try { await fn(); } catch { /* a failed open is reported where the resource is listed */ }
  }
</script>

<svelte:window onkeydown={(e) => { if ($resourceMenu && e.key === 'Escape') close(); }} />

{#if $resourceMenu && r}
  <div class="backdrop" onclick={close} oncontextmenu={(e) => { e.preventDefault(); close(); }} aria-hidden="true"></div>

  <div class="menu" role="menu" aria-label="Resource" style="left:{left}px; top:{top}px; width:{WIDTH}px; max-height:calc(100vh - {top + 8}px)">
    <div class="head">
      <div class="name">{displayNameOf(r)}</div>
      {#if r.subtitle}<div class="sub">{r.subtitle}</div>{/if}
    </div>

    <div class="section">
      <div class="label">Tags</div>
      <TagInput bind:value={tags} placeholder="Add a tag…" autofocus onchange={(next) => setResourceTags(r!.token, next)} />
      <div class="hint">A tag shared with a project puts this in that project.</div>
    </div>

    {#if canVault || copy}
      <div class="section">
        <div class="label">Encrypted copy</div>
        {#if vaultBusy}
          <div class="hint">{vaultBusy}…</div>
        {:else if !copy}
          {#if $vaultKey}
            <button class="vault-btn" onclick={() => vault('Encrypting and uploading', saveEncryptedCopy)}>Keep encrypted copy in repo</button>
            <div class="hint">Backs the file up to your storage repo, readable only with your key.</div>
          {:else}
            <button class="vault-btn" onclick={() => { close(); showSettings.set(true); }}>Set up encryption in Settings…</button>
          {/if}
        {:else}
          <div class="vault-state {status ?? ''}">{status ? VAULT_LABEL[status] : 'Checking…'}</div>
          {#if status === 'locked'}
            <button class="vault-btn" onclick={() => { close(); showSettings.set(true); }}>Enter the key in Settings…</button>
          {:else if confirmVault === 'overwrite'}
            <button class="vault-btn danger" onclick={() => vault('Downloading and decrypting', restoreFromCopy)}>Really replace the file on this computer</button>
          {:else if confirmVault === 'remove'}
            <button class="vault-btn danger" onclick={() => vault('Removing', removeEncryptedCopy)}>Really delete the encrypted copy</button>
          {:else if status && status !== 'unavailable'}
            {#if status === 'missing'}
              <button class="vault-btn" onclick={() => vault('Downloading and decrypting', restoreFromCopy)}>Restore here</button>
            {/if}
            {#if status === 'local-newer' || status === 'conflict'}
              <button class="vault-btn" onclick={() => vault('Encrypting and uploading', saveEncryptedCopy)}>Update repo copy</button>
            {/if}
            {#if status === 'repo-newer' || status === 'conflict'}
              <button class="vault-btn" onclick={() => (confirmVault = 'overwrite')}>Update local file…</button>
            {/if}
            <button class="vault-btn quiet" onclick={() => (confirmVault = 'remove')}>Delete encrypted copy…</button>
          {/if}
        {/if}
        {#if vaultError}<div class="hint err">{vaultError}</div>{/if}
      </div>
    {/if}

    <div class="items">
      <button class="item" role="menuitem" onclick={() => act(() => openResource(r!.token))}>Open</button>
      {#if r.kind === 'file' && canLinkFiles()}
        <button class="item sub-toggle" role="menuitem" aria-expanded={appsOpen} onclick={toggleApps}>
          Open with… <span class="chev" class:open={appsOpen}>›</span>
        </button>
        {#if appsOpen}
          <div class="apps">
            {#if apps === null}
              <div class="note">Looking for apps…</div>
            {:else}
              {#each apps as app (app.id)}
                <button class="item app" role="menuitem" onclick={() => openWith(app)}>{app.name}</button>
              {/each}
              {#if appsError}<div class="note err">{appsError}</div>
              {:else if apps.length === 0}<div class="note">No other apps found for this file type.</div>{/if}
            {/if}
          </div>
        {/if}
      {/if}
      {#if note}
        <button class="item" role="menuitem" onclick={() => act(() => setNotePinned(note!.id, !note!.pinned))}>
          {note.pinned ? 'Unpin from dashboard' : 'Pin to dashboard'}
        </button>
      {/if}
      {#if hasEntry && !copy}
        <button class="item" role="menuitem" title="Drops its tags; the file itself stays where it is"
          onclick={() => act(() => forgetLinkedFile(r!.token))}>Remove from resources</button>
      {/if}
      {#if r.kind === 'board'}
        {#if confirmDelete}
          <button class="item danger" role="menuitem" onclick={() => act(() => deleteBoard(id))}>Really delete this whiteboard</button>
        {:else}
          <button class="item danger" role="menuitem" onclick={() => (confirmDelete = true)}>Delete whiteboard…</button>
        {/if}
      {/if}
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 380; }
  .menu {
    position: fixed; z-index: 381;
    background: var(--surface); border: 1px solid var(--border-2); border-radius: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    display: flex; flex-direction: column; overflow-y: auto;
  }
  .head { padding: 10px 12px 8px; border-bottom: 1px solid var(--border); min-width: 0; }
  .name { color: var(--text-1); font-size: 0.85rem; font-weight: 600; overflow-wrap: anywhere; }
  .sub { color: var(--text-7); font-size: 0.7rem; margin-top: 2px; overflow-wrap: anywhere; }

  .section { padding: 10px 12px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-6); }
  .hint { font-size: 0.7rem; color: var(--text-7); }

  .hint.err { color: var(--red); }
  .vault-state { font-size: 0.76rem; color: var(--text-4); }
  .vault-state.synced { color: var(--green); }
  .vault-state.local-newer, .vault-state.repo-newer, .vault-state.conflict { color: var(--yellow); }
  .vault-btn {
    text-align: left; padding: 6px 9px; border-radius: 7px; cursor: pointer;
    border: 1px solid var(--border-2); background: transparent; color: var(--text-2);
    font-size: 0.8rem; font-family: inherit;
  }
  .vault-btn:hover { border-color: var(--accent); color: var(--accent); background: var(--accent-bg); }
  .vault-btn.quiet { border-color: transparent; color: var(--text-6); padding-left: 0; }
  .vault-btn.quiet:hover { background: transparent; color: var(--red); }
  .vault-btn.danger { border-color: var(--red); color: var(--red); }
  .vault-btn.danger:hover { background: var(--red-bg); color: var(--red); }
  .items { padding: 4px; display: flex; flex-direction: column; }
  .item {
    text-align: left; padding: 7px 8px; border-radius: 7px; border: none;
    background: transparent; color: var(--text-2); cursor: pointer;
    font-size: 0.82rem; font-family: inherit;
  }
  .item:hover { background: var(--accent-bg); color: var(--accent); }
  .sub-toggle { display: flex; justify-content: space-between; align-items: center; }
  .chev { color: var(--text-6); transition: transform 0.12s; }
  .chev.open { transform: rotate(90deg); }
  .apps { display: flex; flex-direction: column; max-height: 200px; overflow-y: auto; margin: 0 0 4px 8px; padding-left: 4px; border-left: 1px solid var(--border); }
  .note { padding: 6px 8px; font-size: 0.75rem; color: var(--text-7); }
  .note.err { color: var(--red); }
  .item.danger { color: var(--red); }
  .item.danger:hover { background: var(--red-bg); color: var(--red); }
</style>
