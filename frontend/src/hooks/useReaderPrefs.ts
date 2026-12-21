import { useCallback, useEffect, useState } from "react";
import {
  readReaderPrefs,
  subscribeReaderPrefs,
  writeReaderPrefs,
  type ReaderPrefs,
} from "../lib/readerPrefs";

/**
 * The PDF reader's preferences as page state.
 *
 * Settings' Reading card and the reader strip both mount this hook, so a
 * change in either place reaches the other through `subscribeReaderPrefs`.
 */
export function useReaderPrefs(): [ReaderPrefs, (patch: Partial<ReaderPrefs>) => void] {
  const [prefs, setPrefs] = useState<ReaderPrefs>(readReaderPrefs);

  useEffect(() => subscribeReaderPrefs(setPrefs), []);

  const change = useCallback((patch: Partial<ReaderPrefs>) => {
    writeReaderPrefs({ ...readReaderPrefs(), ...patch });
  }, []);

  return [prefs, change];
}
