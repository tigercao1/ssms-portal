export interface ViewAsTarget {
  id: string;
  name: string | null;
  email: string;
}

export interface ViewAsState {
  sessionId: string;
  expiresAt: string;
  actorUserId: string;
  instructor: ViewAsTarget;
}

export type ViewAsEndReason = 'exit' | 'ended' | 'expired' | 'signed_out';

const STORAGE_KEY = 'ssms.viewAs.v1';

let state: ViewAsState | null = null;
let epoch = 0;
const listeners = new Set<() => void>();
const endedListeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isState(value: unknown): value is ViewAsState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<ViewAsState>;
  return (
    typeof v.sessionId === 'string' &&
    typeof v.expiresAt === 'string' &&
    typeof v.actorUserId === 'string' &&
    typeof v.instructor?.id === 'string' &&
    typeof v.instructor.email === 'string'
  );
}

function isReload(): boolean {
  try {
    const [entry] = performance.getEntriesByType('navigation') as
      | PerformanceNavigationTiming[]
      | [];
    return entry?.type === 'reload';
  } catch {
    return false;
  }
}

export function loadViewAsForThisTab(now = Date.now()): void {
  const store = storage();
  const raw = store?.getItem(STORAGE_KEY) ?? null;
  store?.removeItem(STORAGE_KEY);
  state = null;
  if (!raw || !isReload()) return;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isState(parsed) && Date.parse(parsed.expiresAt) > now) {
      state = parsed;
      store?.setItem(STORAGE_KEY, raw);
    }
  } catch {
    state = null;
  }
}

export function getViewAs(): ViewAsState | null {
  return state;
}

export function viewAsSessionId(): string | null {
  return state?.sessionId ?? null;
}

export function viewAsEpoch(): number {
  return epoch;
}

export function isViewingAs(): boolean {
  return state !== null;
}

export function subscribeViewAs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setViewAs(next: ViewAsState | null): void {
  state = next;
  epoch += 1;
  const store = storage();
  try {
    if (next) store?.setItem(STORAGE_KEY, JSON.stringify(next));
    else store?.removeItem(STORAGE_KEY);
  } finally {
    notify();
  }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function onViewAsEnded(listener: () => void): () => void {
  endedListeners.add(listener);
  return () => endedListeners.delete(listener);
}

export function reportViewAsEnded(): void {
  endedListeners.forEach((listener) => listener());
}

loadViewAsForThisTab();
