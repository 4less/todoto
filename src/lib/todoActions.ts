import { get } from 'svelte/store';
import { api } from './api';
import { todos, activeTimers } from './stores';
import { linkToken, parseLinks } from './links';
import type { Todo, WorkSession } from './types';

// Todo mutations shared by more than one view.

/** Tick or untick a todo, closing a running timer and logging the effort. */
export async function toggleTodoDone(todo: Todo): Promise<Todo> {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const markingDone = !todo.done;
  const timers = get(activeTimers);

  if (timers.has(todo.id)) {
    const startMs = timers.get(todo.id)!;
    activeTimers.update((m) => { m.delete(todo.id); return m; });
    const session: WorkSession = { start: new Date(startMs).toISOString(), end: now };
    todo = { ...todo, work_sessions: [...(todo.work_sessions ?? []), session] };
  } else if (markingDone) {
    // Completing a task with no running timer still logs effort: a 1-minute
    // session ending at the moment it's marked done.
    const session: WorkSession = { start: new Date(nowMs - 60_000).toISOString(), end: now };
    todo = { ...todo, work_sessions: [...(todo.work_sessions ?? []), session] };
  }

  const updated = await api.saveTodo({
    ...todo,
    done: markingDone,
    finished_at: markingDone ? now : null,
    started_at: !markingDone ? now : (todo.started_at ?? null),
  });
  todos.update((ts) => ts.map((t) => (t.id === updated.id ? updated : t)));
  return updated;
}

/** Pin a todo to the top of its project card on the dashboard (or unpin it). */
export async function setTodoPinned(todo: Todo, pinned: boolean): Promise<Todo> {
  const updated = await api.saveTodo({ ...todo, pinned });
  todos.update((ts) => ts.map((t) => (t.id === updated.id ? updated : t)));
  return updated;
}

/** Attach resources (link tokens) to a todo, skipping duplicates and the todo itself. */
export async function attachResources(todo: Todo, tokens: string[]): Promise<Todo> {
  const self = linkToken('todo', todo.id);
  const next = [...(todo.resources ?? [])];
  for (const raw of tokens) {
    const token = raw.startsWith('file:') ? raw : parseLinks(raw)[0]?.token;
    if (token && token !== self && !next.includes(token)) next.push(token);
  }
  const updated = await api.saveTodo({ ...todo, resources: next });
  todos.update((ts) => ts.map((t) => (t.id === updated.id ? updated : t)));
  return updated;
}

/** Remove one attached resource from a todo. The resource itself is not deleted. */
export async function detachResource(todo: Todo, token: string): Promise<Todo> {
  const updated = await api.saveTodo({ ...todo, resources: (todo.resources ?? []).filter((t) => t !== token) });
  todos.update((ts) => ts.map((t) => (t.id === updated.id ? updated : t)));
  return updated;
}
