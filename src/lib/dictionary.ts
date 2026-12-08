import { writable, get } from 'svelte/store';
import { api } from './api';
import { notes, selectedNoteId, activeView, openWhiteboardId } from './stores';
import type { Note } from './types';

// Dictionary entries: small flashcards explaining a word or concept, linked
// from the words that use them.
//
// An entry is an ordinary doc in the `dictionary` folder — one markdown file
// per entry in the storage repo, synced, tagged and edited like any other doc.
// Its first paragraph is the TL;DR the flashcard shows; anything after that is
// the article, opened as a full page only when it exists.
//
// A word links to its entry with a plain markdown link, `[friability](dict:<id>)`.
// The id is the doc's uuid, so renaming an entry never breaks a link, and the
// linked word stays readable in any markdown viewer.

export const DICT_FOLDER = 'dictionary';
const SCHEME = 'dict:';

export const isDictEntry = (n: Note) => (n.folder ?? '') === DICT_FOLDER;
export const dictHref = (id: string) => `${SCHEME}${id}`;
export function dictIdOf(href: string | null | undefined): string | null {
  return href && href.startsWith(SCHEME) ? href.slice(SCHEME.length) : null;
}

/** Splits an entry into its TL;DR (first paragraph) and the article after it. */
export function splitEntry(content: string): { tldr: string; article: string } {
  const text = (content ?? '').replace(/\r\n/g, '\n').trim();
  const cut = text.search(/\n\s*\n/);
  if (cut < 0) return { tldr: text, article: '' };
  // A leading rule only separates the two parts; it is not article content.
  const article = text.slice(cut).trim().replace(/^(-{3,}|\*{3,}|_{3,})\s*\n?/, '').trim();
  return { tldr: text.slice(0, cut).trim(), article };
}

/** Replaces an entry's TL;DR, keeping its article. */
export function withTldr(content: string, tldr: string): string {
  const { article } = splitEntry(content);
  const head = tldr.trim().replace(/\n\s*\n/g, '\n');
  return article ? `${head}\n\n${article}` : head;
}

export function findEntryByWord(word: string, all: Note[]): Note | undefined {
  const w = word.trim().toLowerCase();
  return w ? all.find((n) => isDictEntry(n) && n.title.trim().toLowerCase() === w) : undefined;
}

export async function createEntry(title: string, tldr: string): Promise<Note> {
  const note = await api.saveNote({ title: title.trim(), content: tldr.trim(), folder: DICT_FOLDER, pinned: false, tags: [] });
  notes.update((ns) => [...ns, note]);
  return note;
}

export async function saveEntryTldr(id: string, tldr: string): Promise<void> {
  const note = get(notes).find((n) => n.id === id);
  if (!note) return;
  const updated = await api.saveNote({ ...note, content: withTldr(note.content, tldr) });
  notes.update((ns) => ns.map((n) => (n.id === id ? updated : n)));
}

/** Opens an entry as a full page in the doc editor. */
export function openEntryPage(id: string) {
  dictCard.set(null);
  openWhiteboardId.set(null);
  selectedNoteId.set(id);
  activeView.set('docs');
}

/** The flashcard currently showing, anchored under the linked word. */
export const dictCard = writable<{ id: string; x: number; y: number; sticky: boolean } | null>(null);

/**
 * A pending "define this word" request from an editor: the selected text, where
 * it is on screen, and how to turn it into a link once an entry is chosen.
 */
export interface DefineRequest {
  word: string;
  x: number;
  y: number;
  apply: (entryId: string) => void;
}
export const dictDefine = writable<DefineRequest | null>(null);
