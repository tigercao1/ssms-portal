import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getViewAs,
  loadViewAsForThisTab,
  setViewAs,
  viewAsEpoch,
  type ViewAsState,
} from './viewAs';

const KEY = 'ssms.viewAs.v1';
const STATE: ViewAsState = {
  sessionId: 'sess-1',
  expiresAt: '2027-01-01T04:00:00Z',
  actorUserId: 'auth-admin',
  instructor: { id: 'inst-1', name: 'Vera', email: 'viewed@example.com' },
};
const NOW = Date.parse('2027-01-01T03:45:00Z');

function navigation(type: string) {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { type } as PerformanceNavigationTiming,
  ]);
}

describe('view-as tab state', () => {
  beforeEach(() => {
    sessionStorage.clear();
    setViewAs(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the session in sessionStorage only and bumps the epoch on every change', () => {
    const before = viewAsEpoch();
    setViewAs(STATE);
    expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual(STATE);
    expect(localStorage.getItem(KEY)).toBeNull();
    setViewAs(null);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(viewAsEpoch()).toBe(before + 2);
  });

  it('survives a reload of the same tab', () => {
    sessionStorage.setItem(KEY, JSON.stringify(STATE));
    navigation('reload');
    loadViewAsForThisTab(NOW);
    expect(getViewAs()).toEqual(STATE);
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it.each(['navigate', 'back_forward', 'prerender'])(
    'is dropped when a tab opens by %s, even with a copied sessionStorage',
    (type) => {
      sessionStorage.setItem(KEY, JSON.stringify(STATE));
      navigation(type);
      loadViewAsForThisTab(NOW);
      expect(getViewAs()).toBeNull();
      expect(sessionStorage.getItem(KEY)).toBeNull();
    },
  );

  it('drops an expired or malformed session on reload', () => {
    navigation('reload');
    sessionStorage.setItem(KEY, JSON.stringify(STATE));
    loadViewAsForThisTab(Date.parse(STATE.expiresAt) + 1);
    expect(getViewAs()).toBeNull();
    sessionStorage.setItem(KEY, '{"sessionId":1}');
    loadViewAsForThisTab(NOW);
    expect(getViewAs()).toBeNull();
    sessionStorage.setItem(KEY, 'not json');
    loadViewAsForThisTab(NOW);
    expect(getViewAs()).toBeNull();
  });
});
