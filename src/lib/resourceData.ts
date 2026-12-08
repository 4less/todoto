import { derived, get } from 'svelte/store';
import { api } from './api';
import { todos, notes, whiteboards, linkedFiles, resourceUsage } from './stores';
import { parseLinks } from './links';
import { isFileResource, setLinkedFileTags } from './fileLinks';
import type { ResourceData } from './resources';

// The store-backed side of resources: the live data every lookup needs, and
// the writes that change a resource (as opposed to a todo's reference to it).

/** Everything resolveResource / collectResources read, as one store. */
export const resourceData = derived(
  [todos, notes, whiteboards, linkedFiles, resourceUsage],
  ([$todos, $notes, $boards, $files, $usage]): ResourceData => ({
    todos: $todos, notes: $notes, boards: $boards, files: $files, usage: $usage,
  })
);

/** Replaces a resource's own tags, wherever that kind of resource keeps them. */
export async function setResourceTags(token: string, tags: string[]): Promise<void> {
  if (isFileResource(token)) return setLinkedFileTags(token, tags);
  const link = parseLinks(token)[0];
  if (!link) return;
  if (link.kind === 'note') {
    const note = get(notes).find((n) => n.id === link.id);
    if (!note) return;
    const updated = await api.saveNote({ ...note, tags });
    notes.update((ns) => ns.map((n) => (n.id === updated.id ? updated : n)));
  } else if (link.kind === 'board') {
    const next = get(whiteboards).map((b) => (b.id === link.id ? { ...b, tags, updated_at: new Date().toISOString() } : b));
    whiteboards.set(next);
    await api.saveWhiteboards(next);
  } else {
    const todo = get(todos).find((t) => t.id === link.id);
    if (!todo) return;
    const updated = await api.saveTodo({ ...todo, tags });
    todos.update((ts) => ts.map((t) => (t.id === updated.id ? updated : t)));
  }
}

/** Pins or unpins a doc; pinned docs show on their project's dashboard card. */
export async function setNotePinned(id: string, pinned: boolean): Promise<void> {
  const note = get(notes).find((n) => n.id === id);
  if (!note) return;
  const updated = await api.saveNote({ ...note, pinned });
  notes.update((ns) => ns.map((n) => (n.id === updated.id ? updated : n)));
}

/** Deletes a whiteboard for good. */
export async function deleteBoard(id: string): Promise<void> {
  const next = get(whiteboards).filter((b) => b.id !== id);
  whiteboards.set(next);
  await api.saveWhiteboards(next);
}
