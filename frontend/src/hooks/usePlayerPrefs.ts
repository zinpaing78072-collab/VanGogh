import { useCallback, useEffect, useState } from "react";
import {
  readPlayerPrefs,
  subscribePlayerPrefs,
  writePlayerPrefs,
  type PlayerPrefs,
} from "../lib/playerPrefs";

/**
 * The movie player's preferences as page state.
 *
 * The skip buttons, the arrow keys, auto-play-next and the default volume all
 * read the same object, and a change is persisted for every later film and
 * episode. Settings and the player strip both mount this hook, so a change in
 * either place reaches the other through `subscribePlayerPrefs`.
 */
export function usePlayerPrefs(): [PlayerPrefs, (patch: Partial<PlayerPrefs>) => void] {
  const [prefs, setPrefs] = useState<PlayerPrefs>(readPlayerPrefs);

  useEffect(() => subscribePlayerPrefs(setPrefs), []);

  const change = useCallback((patch: Partial<PlayerPrefs>) => {
    writePlayerPrefs(patch);
  }, []);

  return [prefs, change];
}
