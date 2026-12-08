<script lang="ts">
  // An empty, dashed slot the size of a resource tile: the "add one here"
  // action at the end of a row of resources.
  let { label, icon, title = '', onclick }: {
    label: string;
    icon: 'doc' | 'attach';
    title?: string;
    onclick: () => void;
  } = $props();
</script>

<button class="add" {onclick} {title}>
  <span class="art">
    <svg width="40" height="48" viewBox="0 0 40 48" fill="none" aria-hidden="true">
      {#if icon === 'doc'}
        <path d="M6 1h19l12 12v30a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4z" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/>
        <path d="M20 21v12M14 27h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      {:else}
        <rect x="3" y="4" width="34" height="40" rx="6" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/>
        <path d="M26.5 23.2l-6.9 6.9a4.5 4.5 0 0 1-6.4-6.4l6.9-6.9a3 3 0 0 1 4.2 4.2l-6.9 6.9a1.5 1.5 0 0 1-2.1-2.1l6.4-6.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      {/if}
    </svg>
  </span>
  <span class="label">{label}</span>
</button>

<style>
  .add {
    width: 96px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 5px;
    padding: 8px 4px 6px; border-radius: 10px; border: 1px solid transparent;
    background: transparent; color: var(--text-6); cursor: pointer; font-family: inherit;
  }
  .add:hover { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
  .art { height: 48px; display: flex; align-items: center; justify-content: center; }
  .label { font-size: 0.74rem; line-height: 1.25; }
</style>
