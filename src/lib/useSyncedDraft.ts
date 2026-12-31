import { useCallback, useMemo, useState } from 'react';

function definedKeys(value: object): string[] {
  return Object.keys(value).filter(
    (k) => (value as Record<string, unknown>)[k] !== undefined,
  );
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keysA = definedKeys(a);
  const keysB = definedKeys(b);
  return (
    keysA.length === keysB.length &&
    keysA.every((k) =>
      sameValue(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
      ),
    )
  );
}

export function changedFields<T extends object>(next: T, saved: T): Partial<T> {
  const changed: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (!sameValue(next[key], saved[key])) changed[key] = next[key];
  }
  return changed;
}

export function useSyncedDraft<T extends object>(saved: T) {
  const [edits, setEdits] = useState<Partial<T>>({});
  const value = useMemo(() => ({ ...saved, ...edits }), [saved, edits]);

  const edit = useCallback(
    (patch: Partial<T>) =>
      setEdits((e) => ({ ...e, ...changedFields(patch, { ...saved, ...e }) })),
    [saved],
  );

  const settle = useCallback(
    (sent: T) =>
      setEdits((e) => {
        const kept: Partial<T> = {};
        for (const key of Object.keys(e) as (keyof T)[]) {
          if (!sameValue(e[key], sent[key])) kept[key] = e[key];
        }
        return kept;
      }),
    [],
  );

  return { value, edit, settle };
}
