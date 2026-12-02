import { useMemo, useSyncExternalStore } from "react";

/**
 * The files on their way into a class: listed as "Uploading" until each is
 * kept or turned away.
 *
 * Kept here and not in the tab that shows them. The tab is taken down when
 * another is opened, and the files go on uploading without it: coming back
 * showed none of them (as if the drop had been lost), and dropping them
 * again stored each twice, which now counts twice against what the person
 * may keep.
 */
export interface Upload {
  /** Numbered, because two can have the same name. */
  id: number;
  classId: string;
  name: string;
  size: number;
}

let list: Upload[] = [];
let last = 0;
const watchers = new Set<() => void>();

function change(next: Upload[]): void {
  list = next;
  watchers.forEach((watcher) => watcher());
}

const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};
const read = () => list;

/** List these files as on their way into a class. Each comes back with the
 *  number it is listed under. */
export function began(
  classId: string,
  files: File[]
): { id: number; file: File }[] {
  const lot = files.map((file) => ({ id: ++last, file }));
  change([
    ...list,
    ...lot.map(({ id, file }) => ({
      id,
      classId,
      name: file.name,
      size: file.size,
    })),
  ]);
  return lot;
}

/** One of them has been kept, or turned away. */
export function ended(...ids: number[]): void {
  if (ids.length) change(list.filter((upload) => !ids.includes(upload.id)));
}

/** The files on their way into one class as things stand, in the order
 *  they were added. */
export const onTheirWay = (classId: string): Upload[] =>
  list.filter((upload) => upload.classId === classId);

/** The same, for a screen: drawn again whenever the list changes. */
export function useOnTheirWay(classId: string): Upload[] {
  const all = useSyncExternalStore(watch, read, read);
  return useMemo(
    () => all.filter((upload) => upload.classId === classId),
    [all, classId]
  );
}

/** For tests: nothing on its way. */
export function forgetAll(): void {
  last = 0;
  change([]);
}
