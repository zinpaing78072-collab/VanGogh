import { useCallback, useState } from "react";
import {
  readPlayerPrefs,
  writePlayerPrefs,
  type PlayerPrefs,
} from "../lib/playerPrefs";

/**
 * The movie player's preferences as page state.
 *
 * The skip buttons, the arrow keys, auto-play-next and the default volume all
 * read the same object, and a change is persisted for every later film and
 * episode. The player reads the values live, so changing one while an episode
 * runs never restarts the player.
 */
export function usePlayerPrefs(): [PlayerPrefs, (patch: Partial<PlayerPrefs>) => void] {
  const [prefs, setPrefs] = useState<PlayerPrefs>(readPlayerPrefs);

  const change = useCallback((patch: Partial<PlayerPrefs>) => {
    setPrefs((current) => writePlayerPrefs({ ...current, ...patch }));
  }, []);

  return [prefs, change];
}
