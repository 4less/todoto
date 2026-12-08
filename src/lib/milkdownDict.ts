import type { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { dictDefine, dictHref } from './dictionary';

// Adds a "Define" button to Milkdown's selection toolbar. It links the
// selected word to a dictionary entry (see dictionary.ts); choosing or writing
// the entry happens in DictHost.

const DEFINE_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4"/><path d="M9 8h6M9 12h4"/></svg>`;

function requestDefine(editor: Crepe) {
  editor.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const { from, to, empty } = view.state.selection;
    if (empty) return;
    const word = view.state.doc.textBetween(from, to, ' ').trim();
    if (!word || word.length > 80) return;
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    dictDefine.set({
      word,
      x: start.left,
      y: Math.max(start.bottom, end.bottom) + 6,
      apply(entryId) {
        const link = view.state.schema.marks.link;
        if (!link) return;
        // The selection may have moved while the entry was written; the range is the one defined.
        const size = view.state.doc.content.size;
        if (to > size) return;
        view.dispatch(view.state.tr.removeMark(from, to, link).addMark(from, to, link.create({ href: dictHref(entryId) })));
        view.focus();
      },
    });
  });
}

/** Returns a function that removes the button's observer. */
export function installDefineButton(editor: Crepe): () => void {
  function inject() {
    document.querySelectorAll<HTMLElement>('.milkdown-toolbar').forEach((tb) => {
      if (tb.querySelector('.define-item')) return;
      const items = Array.from(tb.querySelectorAll<HTMLElement>('.toolbar-item'));
      if (items.length === 0) return;
      const btn = items[items.length - 1].cloneNode(true) as HTMLElement;
      btn.classList.remove('codebox-item', 'active');
      btn.classList.add('define-item');
      btn.title = 'Define: link this word to a dictionary entry';
      btn.innerHTML = DEFINE_SVG;
      btn.addEventListener('pointerdown', (e) => {
        e.stopImmediatePropagation();
        e.preventDefault();
        requestDefine(editor);
      }, true);
      tb.appendChild(btn);
    });
  }
  // The toolbar is rebuilt on each selection and can render outside the editor root.
  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n instanceof HTMLElement && (n.matches('.milkdown-toolbar') || n.querySelector('.milkdown-toolbar') || n.closest('.milkdown-toolbar'))) {
          inject();
          return;
        }
      }
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
  inject();
  return () => obs.disconnect();
}
