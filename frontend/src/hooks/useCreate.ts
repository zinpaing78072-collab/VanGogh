import { useEffect, useRef } from "react";
import {
  chooseConceptFolder,
  chooseConceptRoot,
  loadConcept,
  loadProjects,
  pollAdjust,
  pollCreate,
  resetConceptRoot,
} from "../bridge/commands";
import {
  cancelRootConfirm,
  closeCreateArtifact,
  discardThen,
  failArtifactAdjust,
  failArtifactLoad,
  failCreateGeneration,
  failCreateLoad,
  failCreateUnavailable,
  failRootPick,
  finishArtifactAdjust,
  finishArtifactLoad,
  finishCreateGeneration,
  finishCreateLoad,
  openRootConfirm,
  startCreateLoad,
} from "../app/actions";
import { getState, useStore } from "../app/store";
import { messageOf } from "../lib/format";

/**
 * Create's two long-lived jobs: the project list (one read at launch, refreshed
 * after a write) and the generation drain (polled while a run is in flight).
 *
 * The kickoff command returns a generation synchronously; this hook owns the
 * polling so views only paint state. A newer run supersedes the older drain,
 * which stops quietly.
 */

const POLL_MS = 100;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function refreshProjects(): Promise<void> {
  try {
    const reply = await loadProjects();
    if (reply.status === "ok") {
      finishCreateLoad(reply.root, reply.defaultRoot, reply.projects ?? []);
    } else if (reply.status === "unavailable") {
      failCreateUnavailable(reply.root, reply.defaultRoot, reply.error);
    } else {
      failCreateLoad(reply.error || "Could not read your projects.");
    }
  } catch (error) {
    failCreateLoad(messageOf(error));
  }
}

/**
 * Ask the OS for a folder. The pick is only a proposal: the confirm dialog
 * explains what a switch does before anything is stored.
 */
export async function pickConceptFolder(): Promise<void> {
  try {
    const path = await chooseConceptFolder();
    if (!path) return;
    openRootConfirm(path);
  } catch (error) {
    failRootPick(messageOf(error));
  }
}

/**
 * Confirmed: store the folder and list its projects. An open artifact belongs
 * to the folder it was opened under, so a dirty one asks first and any open one
 * is closed — after the switch its relative path would point at nothing.
 */
export async function switchConceptRoot(path: string): Promise<void> {
  cancelRootConfirm();
  if (getState().create.artifact.dirty) {
    discardThen(() => void applyConceptRoot(path));
    return;
  }
  await applyConceptRoot(path);
}

async function applyConceptRoot(path: string): Promise<void> {
  try {
    const reply = await chooseConceptRoot(path);
    if (reply.status !== "ok") {
      failRootPick(reply.error || "That folder cannot hold concepts.");
      return;
    }
    closeCreateArtifact();
    startCreateLoad();
    await refreshProjects();
  } catch (error) {
    failRootPick(messageOf(error));
  }
}

/** Back to Documents/VanGogh; the chosen folder is left untouched on disk. */
export async function restoreDefaultConceptRoot(): Promise<void> {
  if (getState().create.artifact.dirty) {
    discardThen(() => void applyDefaultConceptRoot());
    return;
  }
  await applyDefaultConceptRoot();
}

async function applyDefaultConceptRoot(): Promise<void> {
  try {
    const reply = await resetConceptRoot();
    if (reply.status !== "ok") {
      failRootPick(reply.error || "Could not use the default folder.");
      return;
    }
    closeCreateArtifact();
    startCreateLoad();
    await refreshProjects();
  } catch (error) {
    failRootPick(messageOf(error));
  }
}

/**
 * Read the project list when a Create screen opens, not at launch. The read is
 * a synchronous fold over the concept folder, so a page load that never shows
 * Create must not pay for it.
 *
 * The view stays clear of a reload loop by latching per activation: opening the
 * screen reads once, leaving resets the latch so the next opening is fresh.
 */
export function useProjectsLoad(active: boolean): void {
  const loaded = useRef(false);
  useEffect(() => {
    if (!active) {
      loaded.current = false;
      return;
    }
    if (loaded.current) return;
    loaded.current = true;
    startCreateLoad();
    void refreshProjects();
  }, [active]);
}

export function useCreate(): void {
  const generating = useStore((state) => state.create.generating);
  const generation = useStore((state) => state.create.generation);
  const adjusting = useStore((state) => state.create.artifact.adjustBusy);
  const adjustGeneration = useStore(
    (state) => state.create.artifact.adjustGeneration
  );

  useEffect(() => {
    // A run's generation is set only after requestCreate returned it; polling
    // an earlier generation would read another request's slot.
    if (!generating || generation <= 0) return;
    let cancelled = false;

    void (async () => {
      while (!cancelled) {
        let reply;
        try {
          reply = await pollCreate(generation);
        } catch (error) {
          if (!cancelled) failCreateGeneration(messageOf(error));
          return;
        }
        if (cancelled) return;
        if (reply.status === "done" && reply.concept) {
          finishCreateGeneration(reply.concept);
          void refreshProjects();
          return;
        }
        if (reply.status === "error") {
          failCreateGeneration(reply.error || "The model did not return a concept.");
          return;
        }
        if (reply.status === "superseded") return;
        await sleep(POLL_MS);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [generating, generation]);

  useEffect(() => {
    if (!adjusting || adjustGeneration <= 0) return;
    let cancelled = false;

    void (async () => {
      while (!cancelled) {
        let reply;
        try {
          reply = await pollAdjust(adjustGeneration);
        } catch (error) {
          if (!cancelled) failArtifactAdjust(messageOf(error));
          return;
        }
        if (cancelled) return;
        if (reply.status === "done" && reply.concept) {
          finishArtifactAdjust(reply.concept);
          void refreshProjects();
          return;
        }
        if (reply.status === "error") {
          failArtifactAdjust(reply.error || "The model did not rewrite the concept.");
          return;
        }
        if (reply.status === "superseded") return;
        await sleep(POLL_MS);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [adjusting, adjustGeneration]);
}

/**
 * Read the open artifact from disk whenever the artifact view gains focus.
 * The file is the truth: a hand edit made outside the app shows up on return.
 * A dirty editor is not reloaded underneath the user.
 */
export function useArtifactLoad(active: boolean): void {
  const path = useStore((state) => state.create.artifact.path);
  const dirty = useStore((state) => state.create.artifact.dirty);
  // Read on focus only. A save or an Adjust clears the dirty flag; re-reading
  // then would wipe the "Saved" notice and race the just-written file.
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!active || !path || dirtyRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const reply = await loadConcept(path);
        if (cancelled) return;
        if (reply.status === "ok" && reply.concept) {
          finishArtifactLoad(reply.concept);
        } else if (reply.status === "vanished") {
          failArtifactLoad(reply.error || "This file is no longer here.", true);
        } else {
          failArtifactLoad(reply.error || "Could not read this file.");
        }
      } catch (error) {
        if (!cancelled) failArtifactLoad(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, path]);
}
