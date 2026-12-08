import { writable, get } from 'svelte/store';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './backend/idb';
import { api } from './api';
import { todos, linkedFiles, activeProject } from './stores';
import { attachResources } from './todoActions';

// Linked files and folders: a resource of the form `file:<absolute path>`. The
// file is never copied into the app or the sync repo — only its path is stored
// — so a link opens only on a computer where that path exists, and only in the
// desktop app (a browser never learns a dropped file's path). A folder's path
// ends with a slash, which is how it is told apart without touching the disk.

const PREFIX = 'file:';

export function isFileResource(token: string): boolean {
  return token.startsWith(PREFIX);
}
export function isFolderResource(token: string): boolean {
  return token.startsWith(PREFIX) && /[\\/]$/.test(token);
}
export function fileResource(path: string): string {
  return PREFIX + path;
}
export function filePathOf(token: string): string {
  return token.slice(PREFIX.length);
}
export function fileNameOf(token: string): string {
  const path = filePathOf(token).replace(/[\\/]+$/, '');
  return path.split(/[\\/]/).pop() || path;
}

/** Whether linked files can be dropped and opened here (desktop app only). */
export const canLinkFiles = isTauri;

/** Opens a linked file or folder with the system's default app. Rejects with a readable reason. */
export async function openLinkedFile(token: string): Promise<void> {
  if (!isTauri()) throw new Error('Linked files open only in the desktop app');
  await invoke('open_path', { path: filePathOf(token) });
}

export interface OpenWithApp { id: string; name: string }

/** The apps that can open a linked file or folder (Linux desktop app only; empty elsewhere). */
export async function openWithApps(token: string): Promise<OpenWithApp[]> {
  if (!isTauri()) return [];
  const apps = await invoke<Array<[string, string]>>('open_with_apps', { path: filePathOf(token) });
  return apps.map(([id, name]) => ({ id, name }));
}

/** Opens a linked file or folder with a specific app from `openWithApps`. */
export async function openLinkedFileWith(token: string, app: string): Promise<void> {
  await invoke('open_with', { path: filePathOf(token), app });
}

/**
 * Sets the tags a linked file or folder carries (creating its entry in the
 * synced list). Tags are what put a file into a project.
 */
export async function setLinkedFileTags(token: string, tags: string[]): Promise<void> {
  const id = filePathOf(token);
  const now = new Date().toISOString();
  const all = get(linkedFiles);
  const existing = all.find((f) => f.id === id);
  const next = existing
    ? all.map((f) => (f.id === id ? { ...f, tags, updated_at: now } : f))
    : [...all, { id, tags, created_at: now, updated_at: now }];
  linkedFiles.set(next);
  await api.saveLinkedFiles(next);
}

/** Forgets a linked file's own entry (and so its tags). The file itself is untouched. */
export async function forgetLinkedFile(token: string): Promise<void> {
  const next = get(linkedFiles).filter((f) => f.id !== filePathOf(token));
  linkedFiles.set(next);
  await api.saveLinkedFiles(next);
}

// ── Drag and drop from the file manager ──────────────────────────────────────

// What a file drag is currently hovering — drives the drop highlight. Either a
// todo (the files get attached to it) or the project's resources ('project':
// the files get the project's tags).
export const fileDropTodoId = writable<string | null>(null);
export const fileDropOnProject = writable(false);

type DropTarget = { todoId: string } | { project: true } | null;

function dropTargetAt(x: number, y: number): DropTarget {
  // Tauri reports physical pixels; the DOM works in CSS pixels.
  const ratio = window.devicePixelRatio || 1;
  const el = document.elementFromPoint(x / ratio, y / ratio);
  const todoId = el?.closest<HTMLElement>('[data-todo-id]')?.dataset.todoId;
  if (todoId) return { todoId };
  return el?.closest('[data-drop-resources]') ? { project: true } : null;
}

function showTarget(target: DropTarget) {
  fileDropTodoId.set(target && 'todoId' in target ? target.todoId : null);
  fileDropOnProject.set(!!target && 'project' in target);
}

/** Dropped paths as resource tokens, folders marked with a trailing slash. */
async function toResources(paths: string[]): Promise<string[]> {
  return Promise.all(paths.map(async (path) => {
    const isDir = await invoke<boolean>('is_dir', { path }).catch(() => false);
    return fileResource(isDir && !/[\\/]$/.test(path) ? `${path}/` : path);
  }));
}

/**
 * Starts listening for files and folders dragged in from the file manager.
 * Dropped on a todo they are attached to it; dropped on a project's resources
 * they get the project's tags. Returns a function that stops listening; a
 * no-op outside the desktop app.
 */
export async function listenForFileDrops(): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent(async (event) => {
    const p = event.payload;
    if (p.type === 'leave') { showTarget(null); return; }
    const target = dropTargetAt(p.position.x, p.position.y);
    if (p.type === 'enter' || p.type === 'over') { showTarget(target); return; }
    showTarget(null);
    if (!target || p.paths.length === 0) return;
    const tokens = await toResources(p.paths);
    if ('todoId' in target) {
      const todo = get(todos).find((t) => t.id === target.todoId);
      if (todo) await attachResources(todo, tokens);
      return;
    }
    const project = get(activeProject);
    if (!project) return;
    for (const token of tokens) {
      const own = get(linkedFiles).find((f) => f.id === filePathOf(token))?.tags ?? [];
      await setLinkedFileTags(token, [...new Set([...own, ...project.tags])]);
    }
  });
}
