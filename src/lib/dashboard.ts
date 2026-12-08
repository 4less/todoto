import type { Project, Todo } from './types';

// Project dashboard: what is waiting in each project, kept deliberately short.
// Everything here is derived from the todos — nothing extra is stored except the
// `pinned` flag on a todo.

/** An open todo nobody touched for this long drops out of the card ("parked"). */
export const PARK_AFTER_DAYS = 30;
/** How many waiting todos a card shows before "+N more". Pinned ones always show. */
export const CARD_LIMIT = 3;

const DAY_MS = 86_400_000;
const PRIORITY_RANK: Record<Todo['priority'], number> = { high: 0, medium: 1, low: 2, none: 3 };

export interface ProjectSummary {
  project: Project;
  /** Shown on the card: every pinned todo, then the best of the rest up to CARD_LIMIT. */
  top: Todo[];
  /** Waiting todos that didn't fit on the card. */
  more: number;
  /** Open but untouched for PARK_AFTER_DAYS — hidden behind a count. */
  parked: Todo[];
  /** Most recently finished todo or subtask, for the "done → next" line. */
  lastDone: Todo | null;
  /** Subtask progress per top-level todo id (only for todos that have subtasks). */
  subtasks: Map<string, { done: number; total: number }>;
}

function time(iso: string | null | undefined): number {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
}

/** Same rule the Tasks view uses for its project prefilter. */
export function inProject(todo: Todo, project: Project): boolean {
  return project.tags.some((tag) => todo.tags.includes(tag));
}

function compareWaiting(a: Todo, b: Todo): number {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (pr) return pr;
  if (a.due_date !== b.due_date) {
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date.localeCompare(b.due_date);
  }
  const ao = a.order ?? Infinity, bo = b.order ?? Infinity;
  if (ao !== bo) return ao - bo;
  return a.created_at.localeCompare(b.created_at);
}

export function summarizeProject(project: Project, all: Todo[], nowMs: number): ProjectSummary {
  const children = new Map<string, Todo[]>();
  for (const t of all) {
    if (!t.parent_id) continue;
    const list = children.get(t.parent_id);
    if (list) list.push(t); else children.set(t.parent_id, [t]);
  }

  const tops = all.filter((t) => !t.parent_id && inProject(t, project));
  const subtasks = new Map<string, { done: number; total: number }>();
  let lastDone: Todo | null = null;
  const considerDone = (t: Todo) => {
    if (t.done && t.finished_at && (!lastDone || time(t.finished_at) > time(lastDone.finished_at))) lastDone = t;
  };

  const waiting: Todo[] = [];
  const parked: Todo[] = [];
  const cutoff = nowMs - PARK_AFTER_DAYS * DAY_MS;
  for (const t of tops) {
    const kids = children.get(t.id) ?? [];
    considerDone(t);
    kids.forEach(considerDone);
    if (t.done) continue;
    if (kids.length) subtasks.set(t.id, { done: kids.filter((k) => k.done).length, total: kids.length });
    // Working on a subtask counts as touching the todo.
    const touched = Math.max(time(t.updated_at), ...kids.map((k) => time(k.updated_at)));
    if (!t.pinned && touched < cutoff) parked.push(t); else waiting.push(t);
  }

  waiting.sort(compareWaiting);
  parked.sort((a, b) => time(b.updated_at) - time(a.updated_at));
  const pinnedCount = waiting.filter((t) => t.pinned).length;
  const top = waiting.slice(0, Math.max(CARD_LIMIT, pinnedCount));
  return { project, top, more: waiting.length - top.length, parked, lastDone, subtasks };
}

/** "today", "yesterday", "5 days ago", "3 weeks ago", "4 months ago". */
export function relativeDay(iso: string, nowMs: number): string {
  const days = Math.max(0, Math.floor((nowMs - time(iso)) / DAY_MS));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
