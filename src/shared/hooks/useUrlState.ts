import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

type Changes = Record<string, string | number | null | undefined>;

/**
 * The part of a screen's state that says where you are in it (which tab,
 * which filter, which page of a list, which file is open), kept in the
 * address.
 *
 * Kept there, it survives a refresh and a link to it opens the same view.
 * Kept in the component, it was gone on refresh: the People tab of Admin
 * came back as Overview.
 *
 * A change replaces the current entry in the browser's history and does not
 * add one. Moving between tabs or typing in a filter is not a trail of
 * places to walk back through with the Back button.
 */
export function useUrlState() {
  const [params, setParams] = useSearchParams();
  /** Set several keys in one go. An empty value takes the key out. */
  const set = useCallback(
    (changes: Changes) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === "")
              next.delete(key);
            else next.set(key, String(value));
          }
          return next;
        },
        { replace: true }
      );
    },
    [setParams]
  );
  return { params, set };
}

/** The value in the address if it is one of the allowed ones, or the default. */
export function oneOf<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T
): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * One choice from a fixed list (a tab, a filter), kept in the address under
 * `key`. The default is left out of the address, so an ordinary link to the
 * screen stays a plain one.
 */
export function useUrlChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): [T, (next: T) => void] {
  const { params, set } = useUrlState();
  const value = oneOf(params.get(key), allowed, fallback);
  const choose = useCallback(
    (next: T) => set({ [key]: next === fallback ? null : next }),
    [set, key, fallback]
  );
  return [value, choose];
}
