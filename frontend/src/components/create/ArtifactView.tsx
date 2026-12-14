import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  beginCreateInProject,
  failArtifactAdjust,
  failArtifactLoad,
  failArtifactSave,
  finishArtifactLoad,
  finishArtifactSave,
  openProject,
  setArtifactAdjustGeneration,
  setArtifactConflict,
  setArtifactNotice,
  setAdjustNote,
  startArtifactAdjust,
  updateArtifactField,
  updateArtifactProse,
  updateArtifactRaw,
  startCreateFromConcept,
} from "../../app/actions";
import { useStore } from "../../app/store";
import {
  deleteConcept,
  loadConcept,
  requestAdjust,
  revealConcept,
  saveConcept,
} from "../../bridge/commands";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import { dateLabel, isRawConcept, kindMeta, saveDraftFrom } from "../../lib/create";
import { useArtifactLoad, refreshProjects } from "../../hooks/useCreate";
import { CreateIcon } from "./CreateIcon";

/**
 * One concept file, opened whole. Fields and prose edit in place and one Save
 * (or Cmd-S) writes the entire artifact. The loaded mtime is the guard: a hand
 * edit on disk turns Save into a conflict with Reload / Overwrite.
 */
export function ArtifactView({ hidden }: { hidden: boolean }) {
  const artifact = useStore((state) => state.create.artifact);
  const concept = artifact.concept;

  useArtifactLoad(!hidden);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copyNote, setCopyNote] = useState("");

  const locked = artifact.adjustBusy;

  async function save(force = false): Promise<void> {
    if (!concept || locked) return;
    try {
      const reply = await saveConcept(saveDraftFrom(concept, force));
      if (reply.status === "ok" && reply.concept) {
        finishArtifactSave(reply.concept);
      } else if (reply.status === "conflict") {
        setArtifactConflict(true);
      } else if (reply.status === "vanished") {
        failArtifactLoad(reply.error || "This file is no longer here.", true);
      } else {
        failArtifactSave(reply.error || "Could not save this file.");
      }
    } catch (error) {
      failArtifactSave(messageOf(error));
    }
  }

  async function reload(): Promise<void> {
    if (!concept) return;
    try {
      const reply = await loadConcept(concept.path);
      if (reply.status === "ok" && reply.concept) {
        finishArtifactLoad(reply.concept);
      } else if (reply.status === "vanished") {
        failArtifactLoad(reply.error || "This file is no longer here.", true);
      } else {
        failArtifactLoad(reply.error || "Could not read this file.");
      }
    } catch (error) {
      failArtifactLoad(messageOf(error));
    }
  }

  async function adjust(): Promise<void> {
    if (!concept || locked || !artifact.adjustNote.trim()) return;
    startArtifactAdjust();
    try {
      const generation = await requestAdjust({
        path: concept.path,
        note: artifact.adjustNote.trim(),
      });
      setArtifactAdjustGeneration(generation);
    } catch (error) {
      failArtifactAdjust(messageOf(error));
    }
  }

  async function remove(): Promise<void> {
    if (!concept) return;
    setConfirmDelete(false);
    try {
      const reply = await deleteConcept(concept.path);
      if (reply.status === "ok" || reply.status === "vanished") {
        await refreshProjects();
        openProject(concept.project);
      } else {
        setArtifactNotice(reply.error || "Could not delete this file.");
      }
    } catch (error) {
      setArtifactNotice(messageOf(error));
    }
  }

  async function copyPath(): Promise<void> {
    if (!concept) return;
    try {
      await navigator.clipboard.writeText(concept.path);
      setCopyNote("Path copied.");
    } catch {
      setCopyNote("Copy failed; select the path by hand.");
    }
  }

  async function reveal(): Promise<void> {
    if (!concept) return;
    try {
      const reply = await revealConcept(concept.path);
      if (reply.status !== "ok") {
        setArtifactNotice(reply.error || "Could not reveal this file.");
      }
    } catch (error) {
      setArtifactNotice(messageOf(error));
    }
  }

  // Cmd-S writes the whole artifact from anywhere in the document.
  useEffect(() => {
    if (hidden || !concept) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (artifact.dirty && !artifact.adjustBusy) void save();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // `save` closes over the current concept and lock state by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, concept, artifact.dirty, artifact.adjustBusy]);

  // Escape closes the delete dialog first, then returns to the project.
  useEffect(() => {
    if (hidden) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmDelete) {
        setConfirmDelete(false);
        return;
      }
      const project = concept?.project ?? projectFromPath(artifact.path);
      if (project) openProject(project);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hidden, confirmDelete, concept, artifact.path]);

  if (hidden) return null;

  if (artifact.status === "vanished" || artifact.status === "error") {
    const vanished = artifact.status === "vanished";
    const project = concept?.project ?? projectFromPath(artifact.path);
    return (
      <div className="cg-page cg-artifact-page" id="artifactView">
        <div className="cg-toprow">
          {project ? (
            <button type="button" className="cg-back" onClick={() => openProject(project)}>
              <CreateIcon name="arrowLeft" /> Back to {project}
            </button>
          ) : null}
        </div>
        <div className="cg-vanished">
          <span className="cg-vanished-icon">
            <CreateIcon name="alert" />
          </span>
          <h1>{vanished ? "This file is no longer here." : "This file could not be opened."}</h1>
          {artifact.error ? <p>{artifact.error}</p> : null}
          <div className="cg-vanished-actions">
            {project ? (
              <button type="button" className="cg-btn" onClick={() => openProject(project)}>
                <CreateIcon name="arrowLeft" /> Back to {project}
              </button>
            ) : null}
            {project ? (
              <button
                type="button"
                className="cg-btn primary"
                onClick={() => beginCreateInProject(project)}
              >
                <CreateIcon name="spark" /> New creation
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (!concept) {
    return (
      <div className="cg-page cg-artifact-page" id="artifactView">
        <p className="cg-status">
          <span className="cg-spinner" aria-hidden="true" /> Reading the file…
        </p>
      </div>
    );
  }

  const kind = kindMeta(concept.kind);
  const raw = isRawConcept(concept);
  const rows = kind.fields.map((label) => {
    const found = concept.fields.find(
      (field) => field.label.toLowerCase() === label.toLowerCase()
    );
    return { label, value: found?.value ?? "", missing: !found };
  });
  const paragraphs = concept.prose.length > 0 ? concept.prose : [""];

  return (
    <div className="cg-page cg-artifact-page" id="artifactView">
      <div className="cg-toprow">
        <button
          type="button"
          className="cg-back"
          onClick={() => openProject(concept.project)}
        >
          <CreateIcon name="arrowLeft" /> Back to {concept.project}
        </button>
        <nav className="cg-crumb" aria-label="Breadcrumb">
          <button type="button" onClick={() => openProject(concept.project)}>
            {concept.project}
          </button>
          <span>/</span>
          <span>{kind.plural}</span>
        </nav>
      </div>

      <article className={cn("cg-doc", locked && "is-locked")}>
        <header className="cg-doc-head">
          <span className="cg-kindtag">
            <CreateIcon name={kind.icon} />
            {kind.label}
          </span>
          <h1 className="cg-doc-title">{concept.title}</h1>
          <div className="cg-prov">
            <div className="cg-prov-group">
              <span className="cg-prov-label">Seeds</span>
              <div className="cg-prov-seeds">
                {concept.seeds.length > 0 ? (
                  concept.seeds.map((seed, index) => (
                    <span className="cg-tag" key={`${seed}-${index}`}>
                      {seed}
                    </span>
                  ))
                ) : (
                  <span className="cg-muted">None</span>
                )}
              </div>
            </div>
            <div className="cg-prov-group">
              <span className="cg-prov-label">Angle</span>
              <span className="cg-prov-text">
                {concept.angle ? `“${concept.angle}”` : <span className="cg-muted">None</span>}
              </span>
            </div>
            <div className="cg-prov-group">
              <span className="cg-prov-label">Created</span>
              <span className="cg-prov-text">{dateLabel(concept.created)}</span>
            </div>
          </div>
          <div className="cg-pathrow">
            <span className="cg-prov-label">File</span>
            <code className="cg-path">{concept.path}</code>
            <span className="cg-path-actions">
              <button type="button" className="cg-mini" onClick={() => void copyPath()}>
                <CreateIcon name="copy" /> Copy path
              </button>
              <button type="button" className="cg-mini" onClick={() => void reveal()}>
                <CreateIcon name="folder" /> Reveal in Finder
              </button>
            </span>
          </div>
          {copyNote ? <p className="cg-hint">{copyNote}</p> : null}
        </header>

        {artifact.conflict ? (
          <div className="cg-conflict" role="alert">
            <CreateIcon name="alert" />
            <div>
              <strong>This file changed on disk.</strong>
              <span>
                The version you loaded is out of date. Reload it, or keep your edits and
                overwrite it.
              </span>
            </div>
            <div className="cg-conflict-actions">
              <button type="button" className="cg-mini" onClick={() => void reload()}>
                Reload from disk
              </button>
              <button
                type="button"
                className="cg-mini is-danger"
                onClick={() => void save(true)}
              >
                Overwrite anyway
              </button>
            </div>
          </div>
        ) : null}

        {raw ? (
          <div className="cg-partial">
            <CreateIcon name="alert" />
            <div>
              <strong>No field labels recognised.</strong> The body is shown as editable
              Markdown. Add the labels by hand if you want the fields back.
            </div>
          </div>
        ) : null}

        <div className="cg-edit-note">
          <span className="cg-label">Fields</span>
          <span className="cg-edit-tools">
            <span className={cn("cg-doc-status", artifact.dirty && "is-dirty")}>
              {locked
                ? "Locked while adjusting"
                : artifact.dirty
                  ? "Unsaved changes"
                  : "All changes saved"}
            </span>
            <button
              type="button"
              className="cg-btn cg-save"
              disabled={!artifact.dirty || locked}
              onClick={() => void save()}
            >
              Save
            </button>
          </span>
        </div>

        {artifact.error ? (
          <div className="cg-failure" role="alert">
            <CreateIcon name="alert" />
            <div>
              <strong>Could not save.</strong>
              <span>{artifact.error}</span>
            </div>
          </div>
        ) : null}

        {artifact.notice ? <p className="cg-status is-ok">{artifact.notice}</p> : null}

        {raw ? (
          <AutoTextarea
            className="cg-raw"
            value={concept.raw}
            disabled={locked}
            aria-label="Raw Markdown"
            onChange={updateArtifactRaw}
          />
        ) : (
          <>
            <div className="cg-fieldgrid">
              {rows.map((row) => (
                <div className={cn("cg-field", row.missing && "is-missing")} key={row.label}>
                  <div className="cg-field-label">{row.label}</div>
                  <AutoTextarea
                    className="cg-field-value"
                    value={row.value}
                    disabled={locked}
                    placeholder="Add this field"
                    aria-label={row.label}
                    onChange={(value) => updateArtifactField(row.label, value)}
                  />
                </div>
              ))}
            </div>
            <div className="cg-prose">
              {paragraphs.map((paragraph, index) => (
                <AutoTextarea
                  key={index}
                  className="cg-prose-input"
                  value={paragraph}
                  disabled={locked}
                  aria-label={`Paragraph ${index + 1}`}
                  onChange={(value) => updateArtifactProse(index, value)}
                />
              ))}
            </div>
          </>
        )}

        <form
          className="cg-adjust"
          onSubmit={(event) => {
            event.preventDefault();
            void adjust();
          }}
        >
          <div className="cg-adjust-head">
            <span className="cg-label">Adjust in place</span>
            <span className="cg-hint">Overwrites the file · no history</span>
          </div>
          <div className="cg-adjust-row">
            <input
              className="cg-input"
              type="text"
              value={artifact.adjustNote}
              disabled={locked}
              placeholder="e.g. Make the tension economic, not military."
              autoComplete="off"
              aria-label="Adjustment note"
              onChange={(event) => setAdjustNote(event.target.value)}
            />
            <button
              type="submit"
              className="cg-btn primary"
              disabled={!artifact.adjustNote.trim() || locked}
            >
              {locked ? "Adjusting…" : "Adjust"}
            </button>
          </div>
          {locked ? (
            <p className="cg-status">
              <span className="cg-spinner" aria-hidden="true" /> Adjusting…
            </p>
          ) : null}
        </form>

        <footer className="cg-doc-actions">
          <button
            type="button"
            className="cg-btn primary"
            onClick={() => startCreateFromConcept(concept)}
          >
            <CreateIcon name="spark" /> Use as a seed
          </button>
          <button
            type="button"
            className="cg-btn"
            onClick={() => beginCreateInProject(concept.project)}
          >
            <CreateIcon name="pen" /> New creation
          </button>
          <button
            type="button"
            className="cg-btn danger"
            onClick={() => setConfirmDelete(true)}
          >
            <CreateIcon name="trash" /> Delete
          </button>
        </footer>
      </article>

      {confirmDelete ? (
        <div
          className="cg-modal-backdrop"
          role="presentation"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="cg-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cgDeleteTitle"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="cgDeleteTitle">Delete this concept?</h2>
            <p>
              {concept.title} is a file in {concept.project}. Deleting it cannot be undone
              here.
            </p>
            <div className="cg-modal-actions">
              <button type="button" className="cg-btn" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button type="button" className="cg-btn danger" onClick={() => void remove()}>
                Delete file
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function projectFromPath(path: string): string {
  const at = path.indexOf("/");
  return at > 0 ? path.slice(0, at) : "";
}

interface AutoTextareaProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

/** A textarea that grows to its content, so a field reads like a block of text. */
function AutoTextarea({
  value,
  onChange,
  className,
  placeholder,
  disabled,
  ...rest
}: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      className={className}
      value={value}
      rows={1}
      placeholder={placeholder}
      disabled={disabled}
      spellCheck={false}
      aria-label={rest["aria-label"]}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}