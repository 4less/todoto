import { get } from 'svelte/store';
import { api } from './api';
import { journal } from './stores';
import type { DayEntry, Todo } from './types';

// Until this hour the evening review still belongs to the previous day, so a
// review written just after midnight lands on the day it describes.
const REVIEW_ROLLOVER_HOUR = 4;

/** YYYY-MM-DD for a local Date. */
export function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day the evening review is about: today, or yesterday shortly after midnight. */
export function reviewDayKey(): string {
  const d = new Date();
  if (d.getHours() < REVIEW_ROLLOVER_HOUR) d.setDate(d.getDate() - 1);
  return dayKeyOf(d);
}

/** Whether a todo counted as done by the end of `day` (YYYY-MM-DD). */
export function doneBy(todo: Todo, day: string): boolean {
  if (!todo.done) return false;
  return !todo.finished_at || dayKeyOf(new Date(todo.finished_at)) <= day;
}

/** Minutes of work logged on a todo in sessions that started on `day`. */
export function minutesOn(todo: Todo, day: string): number {
  let ms = 0;
  for (const s of todo.work_sessions ?? []) {
    if (dayKeyOf(new Date(s.start)) === day) ms += new Date(s.end).getTime() - new Date(s.start).getTime();
  }
  return Math.round(ms / 60_000);
}

export function fmtMinutes(m: number): string {
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export function emptyDay(id: string): DayEntry {
  const now = new Date().toISOString();
  return {
    id,
    items: [],
    planned_at: null,
    reviewed_at: null,
    focus: 0,
    productivity: 0,
    what_happened: '',
    prepare_tomorrow: '',
    created_at: now,
    updated_at: now,
  };
}

export function findDay(id: string): DayEntry | null {
  return get(journal).find((d) => d.id === id) ?? null;
}

/** The latest entry strictly before `id` — "yesterday" even across skipped days. */
export function previousDay(id: string): DayEntry | null {
  let best: DayEntry | null = null;
  for (const d of get(journal)) if (d.id < id && (!best || d.id > best.id)) best = d;
  return best;
}

/** Inserts or replaces the entry for its day and persists the journal. */
export async function saveDay(entry: DayEntry): Promise<void> {
  const stamped = { ...entry, updated_at: new Date().toISOString() };
  const next = [...get(journal).filter((d) => d.id !== stamped.id), stamped];
  journal.set(next);
  await api.saveJournal(next);
}
