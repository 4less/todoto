import { writable } from 'svelte/store';
import type { LinkedFile, Note, Project, Todo, Whiteboard } from './types';
import { parseLinks, resolveLink, openLinkTarget, linkToken, type LinkKind } from './links';
import { isFileResource, isFolderResource, fileNameOf, filePathOf, fileResource, openLinkedFile } from './fileLinks';
import { resourceUsage } from './stores';

// One model for everything that can be attached to a todo or belong to a
// project: docs, whiteboards, other todos and linked files or folders. A
// resource is identified by its token (`@n:<id>`, `@b:<id>`, `@t:<id>`,
// `file:<path>`).

export type ResourceKind = LinkKind | 'file';

export interface Resource {
  token: string;
  kind: ResourceKind;
  title: string;
  /** Folder of a doc, item count of a board, full path of a file. */
  subtitle: string;
  /** The resource's own tags — what decides which projects it shows in. */
  tags: string[];
  /** Last opened on this device, else last changed. Epoch ms, 0 if unknown. */
  lastUsed: number;
  /** How many todos have it attached. */
  usedBy: number;
  missing?: boolean;
}

/** Everything a resource lookup needs, gathered so call sites stay short. */
export interface ResourceData {
  todos: Todo[];
  notes: Note[];
  boards: Whiteboard[];
  files: LinkedFile[];
  usage: Record<string, number>;
}

function time(iso: string | null | undefined): number {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
}

/** Looks up one resource token. Null for a string that isn't a resource token. */
export function resolveResource(token: string, d: ResourceData): Resource | null {
  if (isFileResource(token)) {
    const entry = d.files.find((f) => f.id === filePathOf(token));
    return {
      token, kind: 'file', title: fileNameOf(token), subtitle: filePathOf(token),
      tags: entry?.tags ?? [], lastUsed: d.usage[token] ?? time(entry?.updated_at), usedBy: 0,
    };
  }
  const link = parseLinks(token)[0];
  if (!link) return null;
  const target = resolveLink(link, d.todos, d.notes, d.boards);
  let changed = 0;
  if (link.kind === 'note') changed = time(d.notes.find((n) => n.id === link.id)?.updated_at);
  else if (link.kind === 'board') changed = time(d.boards.find((b) => b.id === link.id)?.updated_at);
  else changed = time(d.todos.find((t) => t.id === link.id)?.updated_at);
  return {
    token: link.token, kind: link.kind, title: target.title, subtitle: target.subtitle,
    tags: target.tags, lastUsed: d.usage[link.token] ?? changed, usedBy: 0, missing: target.missing,
  };
}

/** Most recently used first; ties fall back to the title. */
export function byLastUsed(a: Resource, b: Resource): number {
  return b.lastUsed - a.lastUsed || a.title.localeCompare(b.title);
}

/**
 * A project's resources, most recently used first: every doc, whiteboard and
 * linked file or folder carrying one of the project's tags, plus whatever is
 * attached to the project's todos. With no project, every resource in the app.
 * Links to other todos are connections rather than resources, so they are
 * left out.
 */
export function collectResources(project: Project | null, d: ResourceData): Resource[] {
  const inScope = (tags: string[]) => !project || project.tags.some((t) => tags.includes(t));
  const out = new Map<string, Resource>();
  const add = (token: string) => {
    if (out.has(token)) return out.get(token)!;
    const r = resolveResource(token, d);
    if (r && r.kind !== 'todo' && !r.missing) out.set(r.token, r);
    return r && out.get(r.token);
  };

  // Dictionary entries are docs too, but they have their own view and would bury the files here.
  for (const n of d.notes) if (n.folder !== 'dictionary' && inScope(n.tags)) add(linkToken('note', n.id));
  for (const b of d.boards) if (inScope(b.tags)) add(linkToken('board', b.id));
  for (const f of d.files) if (inScope(f.tags)) add(fileResource(f.id));
  for (const t of d.todos) {
    if (!t.resources?.length || !inScope(t.tags)) continue;
    for (const token of t.resources) {
      const r = add(token);
      if (!r) continue;
      r.usedBy += 1;
      // A file known only through a todo has no date of its own: borrow the todo's.
      if (r.kind === 'file' && !d.usage[r.token]) r.lastUsed = Math.max(r.lastUsed, time(t.updated_at));
    }
  }
  return [...out.values()].sort(byLastUsed);
}

/** Opens a resource and remembers that it was just used. */
export async function openResource(token: string): Promise<void> {
  resourceUsage.update((u) => ({ ...u, [token]: Date.now() }));
  if (isFileResource(token)) return openLinkedFile(token);
  const link = parseLinks(token)[0];
  if (link) openLinkTarget(link.kind, link.id);
}

// The right-click menu of a resource: which one, and where on screen. One menu
// (ResourceMenu) is mounted for the whole app.
export const resourceMenu = writable<{ token: string; x: number; y: number } | null>(null);

// ── What a resource looks like ───────────────────────────────────────────────

export type FileType = 'folder' | 'pdf' | 'doc' | 'sheet' | 'slides' | 'image' | 'archive' | 'code' | 'media' | 'file';

const EXTENSIONS: Record<Exclude<FileType, 'file' | 'folder'>, string[]> = {
  pdf: ['pdf'],
  doc: ['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'tex', 'pages'],
  sheet: ['xls', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'numbers'],
  slides: ['ppt', 'pptx', 'odp', 'key'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'tif', 'tiff', 'heic'],
  archive: ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar'],
  code: ['py', 'r', 'rs', 'js', 'ts', 'sh', 'json', 'yaml', 'yml', 'toml', 'html', 'css', 'ipynb', 'nf', 'c', 'cpp', 'h', 'java', 'go', 'sql'],
  media: ['mp3', 'wav', 'flac', 'm4a', 'mp4', 'mov', 'mkv', 'avi', 'webm'],
};
const TYPE_OF = new Map<string, FileType>(
  (Object.entries(EXTENSIONS) as Array<[FileType, string[]]>).flatMap(([type, exts]) => exts.map((e) => [e, type] as [string, FileType]))
);

/** The kind of file a name's extension suggests; 'file' when unknown. */
export function fileTypeOf(name: string): FileType {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? TYPE_OF.get(name.slice(dot + 1).toLowerCase()) ?? 'file' : 'file';
}

/** What to draw for a resource: its kind, or for a linked file its file type. */
export type ResourceGlyph = Exclude<LinkKind, 'note'> | FileType;

/** A doc is a markdown file, so it is drawn (and badged) as one. */
export function glyphOf(r: Pick<Resource, 'kind' | 'token' | 'title'>): ResourceGlyph {
  if (r.kind === 'note') return 'doc';
  if (r.kind !== 'file') return r.kind;
  return isFolderResource(r.token) ? 'folder' : fileTypeOf(r.title);
}

// One colour per glyph — mid-tones that stay legible on light and dark themes.
export const GLYPH_COLOR: Record<ResourceGlyph, string> = {
  board: 'var(--accent-purple)', todo: 'var(--text-5)', folder: '#eab308',
  pdf: '#ef4444', doc: '#3b82f6', sheet: '#10b981', slides: '#f59e0b',
  image: '#a855f7', archive: '#b45309', code: '#06b6d4', media: '#ec4899', file: '#64748b',
};

/** The name shown under an icon. A doc is stored as `<title>.md`, so it reads that way. */
export function displayNameOf(r: Pick<Resource, 'kind' | 'title'>): string {
  return r.kind === 'note' ? `${r.title}.md` : r.title;
}

/** Short label for the badge on a large icon: the file extension. */
export function badgeOf(r: Pick<Resource, 'kind' | 'token' | 'title'>): string {
  if (r.kind === 'note') return 'MD';
  if (r.kind !== 'file' || isFolderResource(r.token)) return '';
  const dot = r.title.lastIndexOf('.');
  return dot > 0 ? r.title.slice(dot + 1).toUpperCase().slice(0, 4) : '';
}
