import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { changedFields, sameValue, useSyncedDraft } from './useSyncedDraft';

interface Draft {
  name: string;
  ids: string[];
  certs: { org: string; achievedOn?: string | null }[];
}

const saved: Draft = { name: 'Jane', ids: ['a'], certs: [{ org: 'csia' }] };

describe('sameValue', () => {
  it('compares lists and objects by content', () => {
    expect(sameValue(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(
      sameValue({ org: 'csia', achievedOn: undefined }, { org: 'csia' }),
    ).toBe(true);
    expect(sameValue({ org: 'csia' }, { org: 'casi' })).toBe(false);
    expect(sameValue([], {})).toBe(false);
    expect(sameValue(null, {})).toBe(false);
  });
});

describe('changedFields', () => {
  it('keeps only the fields that differ', () => {
    expect(
      changedFields({ ...saved, ids: ['a', 'b'] }, { ...saved, ids: ['a'] }),
    ).toEqual({ ids: ['a', 'b'] });
    expect(changedFields(saved, { ...saved })).toEqual({});
  });
});

describe('useSyncedDraft', () => {
  it('follows new saved data except for edited fields', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useSyncedDraft(value),
      { initialProps: { value: saved } },
    );
    act(() => result.current.edit({ name: 'Janet' }));
    rerender({ value: { ...saved, name: 'Jo', ids: ['b'] } });

    expect(result.current.value).toEqual({
      name: 'Janet',
      ids: ['b'],
      certs: [{ org: 'csia' }],
    });
  });

  it('keeps typing that happened after the sent values', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useSyncedDraft(value),
      { initialProps: { value: saved } },
    );
    act(() => result.current.edit({ name: 'Janet' }));
    const sent = result.current.value;
    act(() => result.current.edit({ ids: ['a', 'c'] }));
    rerender({ value: { ...saved, name: 'Janet' } });
    act(() => result.current.settle(sent));
    rerender({ value: { ...saved, name: 'Jo', ids: ['z'] } });

    expect(result.current.value).toEqual({
      name: 'Jo',
      ids: ['a', 'c'],
      certs: [{ org: 'csia' }],
    });
  });
});
