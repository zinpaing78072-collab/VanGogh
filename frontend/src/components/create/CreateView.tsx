import { useState } from "react";
import {
  addTypedCreateSeed,
  clearCreateNewProject,
  clearCreateSeeds,
  dismissCreateNotice,
  failCreateGeneration,
  openProjects,
  removeCreateSeed,
  seedFromLibraryItem,
  setCreateAngle,
  setCreateDestination,
  setCreateGeneration,
  setCreateLanguage,
  setCreateNewProject,
  setCreateSeedFilter,
  setCreateTemplate,
  startCreateGeneration,
  toggleCreateSeed,
} from "../../app/actions";
import { useStore } from "../../app/store";
import { useProjectsLoad } from "../../hooks/useCreate";
import type { CreateKind, CreateSeedRef, LibraryForm } from "../../app/types";
import { requestCreate } from "../../bridge/commands";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  CREATE_KINDS,
  CREATE_LANGUAGES,
  SEED_FILTERS,
  folderName,
  kindMeta,
  languageLabel,
  seedMeta,
} from "../../lib/create";
import { CreateIcon } from "./CreateIcon";

/**
 * The run sheet: up to five seeds, one of five fixed templates, one optional
 * angle, one destination. Generate is the only model call, and the skeleton
 * shows the artifact's shape while it runs.
 */
export function CreateView({ hidden }: { hidden: boolean }) {
  const create = useStore((state) => state.create);
  const libraryArt = useStore((state) => state.library.art);
  const items = useStore((state) => state.library.items);

  const [typedDraft, setTypedDraft] = useState("");
  const [destOpen, setDestOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState("");

  // The project list is read when this screen opens, not at app launch.
  useProjectsLoad(!hidden);

  const savedSeeds = items.map(seedFromLibraryItem);
  const conceptSeeds = create.seeds.filter((seed) => seed.form === "concept");
  const visibleSaved = savedSeeds.filter(
    (seed) => create.seedFilter === "all" || seed.form === create.seedFilter
  );
  const picked = create.seeds.length;
  const template = create.template ? kindMeta(create.template) : null;
  const pendingName = create.newProjectName.trim();
  const destinationLabel = pendingName || create.destination || "No project";
  const destinationProject = create.projects.find(
    (project) => project.name === create.destination
  );
  const destinationMeta = pendingName
    ? "New project · created with the first concept"
    : destinationProject
      ? `${destinationProject.concepts.length} ${destinationProject.concepts.length === 1 ? "concept" : "concepts"}`
      : "Choose a project";
  const hasDestination = pendingName !== "" || create.destination !== "";
  const folderMissing = create.status === "unavailable";
  const canGenerate =
    picked > 0 &&
    template !== null &&
    hasDestination &&
    !create.generating &&
    !create.failure &&
    !folderMissing;

  const runReason = folderMissing
    ? "Concept folder unavailable"
    : create.generating
    ? "Working…"
    : create.failure
      ? "Retry or change the run"
      : picked === 0
        ? "Add a seed"
        : template === null
          ? "Pick a template"
          : !hasDestination
            ? "Choose a destination"
            : "Ready";

  async function generate() {
    if (!template || !hasDestination || picked === 0 || create.generating) return;
    const destination = pendingName || create.destination;
    startCreateGeneration();
    try {
      const generation = await requestCreate({
        kind: template.id,
        seeds: create.seeds.map((seed) => ({
          title: seed.title,
          form: seed.form,
          year: seed.year,
          meta: seed.meta,
          overview: seed.overview,
          fields: seed.fields,
        })),
        angle: create.angle.trim(),
        language: create.language,
        destination,
        existingProject: pendingName === "",
      });
      setCreateGeneration(generation);
    } catch (error) {
      failCreateGeneration(messageOf(error));
    }
  }

  function submitTyped(event: React.FormEvent) {
    event.preventDefault();
    addTypedCreateSeed(typedDraft);
    setTypedDraft("");
  }

  function submitProject(event: React.FormEvent) {
    event.preventDefault();
    if (!newProjectDraft.trim()) return;
    setCreateNewProject(newProjectDraft);
    setNewProjectDraft("");
    setNewProjectOpen(false);
    setDestOpen(false);
  }

  function pickDestination(name: string) {
    setCreateDestination(name);
    setNewProjectOpen(false);
    setDestOpen(false);
  }

  function pickTemplate(kind: CreateKind) {
    setCreateTemplate(kind);
  }

  function seedChip(seed: CreateSeedRef) {
    const on = create.seeds.some((pickedSeed) => pickedSeed.id === seed.id);
    const art = libraryArt[seed.id];
    return (
      <button
        key={seed.id}
        type="button"
        className={cn("cg-seed", on && "is-on")}
        aria-pressed={on}
        onClick={() => toggleCreateSeed(seed)}
      >
        {art ? (
          <img
            className={cn("cg-seed-art", seed.form === "music" && "is-square")}
            src={art}
            alt=""
            loading="lazy"
          />
        ) : (
          <span
            className={cn(
              "cg-seed-art",
              "is-icon",
              seed.form === "music" && "is-square"
            )}
          >
            <CreateIcon name={weightIcon(seed)} />
          </span>
        )}
        <span className="cg-seed-copy">
          <span className="cg-seed-title">{seed.title}</span>
          <span className="cg-seed-meta">{seedMeta(seed)}</span>
        </span>
        <span className="cg-seed-check" aria-hidden="true">
          {on ? <CreateIcon name="check" /> : null}
        </span>
      </button>
    );
  }

  function weightIcon(seed: CreateSeedRef): string {
    if (seed.form === "concept") return kindMeta(seed.meta).icon;
    if (seed.form === "typed") return "spark";
    return seed.form;
  }

  if (hidden) return null;

  return (
    <div className="cg-page" id="createView">
      {create.notice ? (
        <div className="cg-notice" role="status">
          <CreateIcon name="spark" />
          <p>{create.notice}</p>
          {create.noticeKind === "collection" ? (
            <button type="button" className="cg-link" onClick={() => setDestOpen(true)}>
              Choose different seeds
            </button>
          ) : null}
          <button
            type="button"
            className="cg-notice-x"
            aria-label="Dismiss"
            onClick={dismissCreateNotice}
          >
            <CreateIcon name="x" />
          </button>
        </div>
      ) : null}

      <div className="cg-workspace">
        <div className="cg-stack">
          {create.generating ? (
            artifactSkeleton(template)
          ) : (
            <>
              <section className="cg-panel" id="seedsPanel">
                <header className="cg-panel-head">
                  <div className="cg-panel-title">
                    <span className="cg-step">01</span>
                    <h2>Seeds</h2>
                    <span className="cg-count">{picked} / 5 picked</span>
                  </div>
                  <div className="cg-filters" role="group" aria-label="Filter saved works">
                    {SEED_FILTERS.map((filter) => (
                      <button
                        key={filter.id}
                        type="button"
                        className={cn("cg-chip", create.seedFilter === filter.id && "is-on")}
                        aria-pressed={create.seedFilter === filter.id}
                        onClick={() => setCreateSeedFilter(filter.id as "all" | LibraryForm)}
                      >
                        {filter.label}
                      </button>
                    ))}
                  </div>
                </header>
                {conceptSeeds.length > 0 ? (
                  <div className="cg-seed-extra">
                    <span className="cg-label">From your concepts</span>
                    <div className="cg-seedgrid">{conceptSeeds.map(seedChip)}</div>
                  </div>
                ) : null}
                <div className="cg-seedgrid is-scroll">
                  {visibleSaved.map(seedChip)}
                  {visibleSaved.length === 0 ? (
                    <p className="cg-hint">
                      No saved {create.seedFilter === "all" ? "works" : create.seedFilter} yet.
                      Type a seed below, or save something from a form.
                    </p>
                  ) : null}
                </div>
                <form className="cg-typed" onSubmit={submitTyped}>
                  <label className="cg-label" htmlFor="typedSeedInput">
                    Add a typed seed
                  </label>
                  <div className="cg-typed-row">
                    <input
                      className="cg-input"
                      id="typedSeedInput"
                      name="seed"
                      type="text"
                      placeholder="A place, a feeling, a title…"
                      autoComplete="off"
                      value={typedDraft}
                      onChange={(event) => setTypedDraft(event.target.value)}
                    />
                    <button type="submit" className="cg-btn" disabled={picked >= 5}>
                      Add
                    </button>
                  </div>
                  {create.seeds.some((seed) => seed.form === "typed") ? (
                    <div className="cg-typed-list">
                      {create.seeds
                        .filter((seed) => seed.form === "typed")
                        .map((seed) => (
                          <span className="cg-typed-chip" key={seed.id}>
                            {seed.title}
                            <button
                              type="button"
                              className="cg-typed-x"
                              aria-label={`Remove typed seed ${seed.title}`}
                              onClick={() => removeCreateSeed(seed.id)}
                            >
                              <CreateIcon name="x" />
                            </button>
                          </span>
                        ))}
                    </div>
                  ) : null}
                </form>
                {picked >= 5 ? <p className="cg-hint">Five seeds maximum.</p> : null}
              </section>

              <section className="cg-panel cg-template-panel">
                <header className="cg-panel-head">
                  <div className="cg-panel-title">
                    <span className="cg-step">02</span>
                    <h2>Template</h2>
                  </div>
                </header>
                <div className="cg-templates">
                  {CREATE_KINDS.map((kind) => {
                    const on = create.template === kind.id;
                    return (
                      <button
                        key={kind.id}
                        type="button"
                        className={cn("cg-template", on && "is-on")}
                        aria-pressed={on}
                        onClick={() => pickTemplate(kind.id)}
                      >
                        <span className="cg-template-icon">
                          <CreateIcon name={kind.icon} />
                        </span>
                        <span className="cg-template-copy">
                          <span className="cg-template-name">{kind.label}</span>
                          <span className="cg-template-blurb">{kindBlurb(kind.id)}</span>
                          <span className="cg-template-fields">{kind.fields.join(" · ")}</span>
                        </span>
                        <span className="cg-template-mark">
                          {on ? <CreateIcon name="check" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="cg-panel">
                <header className="cg-panel-head">
                  <div className="cg-panel-title">
                    <span className="cg-step">03</span>
                    <h2>Run</h2>
                  </div>
                </header>
                <div className="cg-formfield">
                  <label className="cg-label" htmlFor="angleInput">
                    Angle <span className="cg-label-soft">optional, one line</span>
                  </label>
                  <input
                    className="cg-input"
                    id="angleInput"
                    type="text"
                    value={create.angle}
                    autoComplete="off"
                    placeholder="A tone, a point of view, a constraint…"
                    onChange={(event) => setCreateAngle(event.target.value)}
                  />
                </div>
                <div className="cg-formfield">
                  <span className="cg-label">
                    Language <span className="cg-label-soft">prose only</span>
                  </span>
                  <div className="cg-filters" role="group" aria-label="Concept language">
                    {CREATE_LANGUAGES.map((language) => (
                      <button
                        key={language.id}
                        type="button"
                        className={cn("cg-chip", create.language === language.id && "is-on")}
                        aria-pressed={create.language === language.id}
                        onClick={() => setCreateLanguage(language.id)}
                      >
                        {language.label}
                      </button>
                    ))}
                  </div>
                  <p className="cg-hint">
                    Labels and names stay English; values and prose follow this.
                  </p>
                </div>
                <div className="cg-dest-wrap">
                  <span className="cg-label">Destination</span>
                  <div className="cg-dest">
                    <button
                      type="button"
                      className="cg-dest-btn"
                      aria-expanded={destOpen}
                      onClick={() => setDestOpen((open) => !open)}
                    >
                      <CreateIcon name="folder" />
                      <span className="cg-dest-copy">
                        <span className="cg-dest-name">{destinationLabel}</span>
                        <span className="cg-dest-meta">{destinationMeta}</span>
                      </span>
                      <CreateIcon name="chevron" />
                    </button>
                    {destOpen ? (
                      <div className="cg-dest-menu" role="listbox" aria-label="Destination project">
                        {create.projects.map((project) => {
                          const on = project.name === create.destination && !pendingName;
                          return (
                            <button
                              key={project.name}
                              type="button"
                              className={cn("cg-dest-option", on && "is-on")}
                              onClick={() => pickDestination(project.name)}
                            >
                              <CreateIcon name="folder" />
                              <span className="cg-dest-option-copy">
                                <span>{project.name}</span>
                                <span className="cg-dest-option-meta">
                                  {project.concepts.length}{" "}
                                  {project.concepts.length === 1 ? "concept" : "concepts"}
                                </span>
                              </span>
                              {on ? (
                                <span className="cg-dest-option-check">
                                  <CreateIcon name="check" />
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                        <div className="cg-dest-divider" />
                        <button
                          type="button"
                          className="cg-dest-option cg-dest-new"
                          onClick={() => {
                            setNewProjectOpen(true);
                            setDestOpen(false);
                          }}
                        >
                          <CreateIcon name="plus" />
                          <span className="cg-dest-option-copy">
                            <span>New project…</span>
                            <span className="cg-dest-option-meta">
                              The folder is created with the first concept
                            </span>
                          </span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {newProjectOpen || !hasDestination ? (
                    <>
                      <form className="cg-newform" onSubmit={submitProject}>
                        <input
                          className="cg-input"
                          type="text"
                          placeholder="Project name"
                          value={newProjectDraft}
                          autoComplete="off"
                          aria-label="New project name"
                          onChange={(event) => setNewProjectDraft(event.target.value)}
                        />
                        <button type="submit" className="cg-btn primary">
                          Use this name
                        </button>
                        <button
                          type="button"
                          className="cg-btn ghost"
                          onClick={() => {
                            setNewProjectOpen(false);
                            setNewProjectDraft("");
                            clearCreateNewProject();
                          }}
                        >
                          Cancel
                        </button>
                      </form>
                      <p className="cg-hint">
                        No folder is made yet. The first concept creates it.
                      </p>
                    </>
                  ) : null}
                  {create.root ? (
                    <span className="cg-dest-root" title={create.root}>
                      Saving to {folderName(create.root)}
                    </span>
                  ) : null}
                  {folderMissing ? (
                    <p className="cg-root-error" role="alert">
                      Your concept folder isn’t available.{" "}
                      <button
                        type="button"
                        className="cg-link"
                        onClick={() => openProjects()}
                      >
                        Change it in Projects
                      </button>
                    </p>
                  ) : null}
                </div>
              </section>
            </>
          )}
        </div>

        <div className="cg-rail-col">
          <aside className="cg-rail" aria-label="Run summary">
            <div className="cg-rail-head">
              <span className="cg-step">04</span>
              <h2>Run sheet</h2>
              {picked > 0 ? (
                <button
                  type="button"
                  className="cg-link cg-rail-clear"
                  onClick={clearCreateSeeds}
                >
                  Deselect all
                </button>
              ) : null}
            </div>
            <ol className="cg-rail-seeds">
              {[0, 1, 2, 3, 4].map((index) => {
                const seed = create.seeds[index];
                return seed ? (
                  <li className="cg-rail-seed" key={seed.id}>
                    <span className="cg-rail-num">{String(index + 1).padStart(2, "0")}</span>
                    <span className="cg-rail-seed-title">{seed.title}</span>
                    <button
                      type="button"
                      className="cg-rail-x"
                      aria-label={`Remove ${seed.title}`}
                      onClick={() => removeCreateSeed(seed.id)}
                    >
                      <CreateIcon name="x" />
                    </button>
                  </li>
                ) : (
                  <li className="cg-rail-slot" key={`slot-${index}`}>
                    <span className="cg-rail-num">{String(index + 1).padStart(2, "0")}</span>
                    <span>Pick a seed</span>
                  </li>
                );
              })}
            </ol>
            <dl className="cg-rail-meta">
              <div>
                <dt>Template</dt>
                <dd>
                  {template ? (
                    <span className="cg-rail-value">
                      <CreateIcon name={template.icon} />
                      {template.label}
                    </span>
                  ) : (
                    <span className="cg-rail-empty">Not chosen</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Angle</dt>
                <dd>
                  {create.angle.trim() ? (
                    <>“{create.angle.trim()}”</>
                  ) : (
                    <span className="cg-rail-empty">None</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{languageLabel(create.language)}</dd>
              </div>
              <div>
                <dt>Destination</dt>
                <dd>
                  <span className="cg-rail-value">
                    <CreateIcon name="folder" />
                    {destinationLabel}
                  </span>
                </dd>
              </div>
            </dl>
            {create.failure ? (
              <div className="cg-failure" role="alert">
                <CreateIcon name="alert" />
                <div>
                  <strong>Generation failed.</strong>
                  <span>{create.failure}</span>
                </div>
                <button
                  type="button"
                  className="cg-link"
                  onClick={() => {
                    startCreateGeneration();
                    void generate();
                  }}
                >
                  Retry
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className="cg-btn primary cg-generate"
              disabled={!canGenerate}
              onClick={() => void generate()}
            >
              {create.generating ? (
                <>
                  <span className="cg-spinner" aria-hidden="true" /> Making a concept…
                </>
              ) : (
                <>
                  <CreateIcon name="spark" /> Generate concept
                </>
              )}
            </button>
            <p className={cn("cg-run-reason", canGenerate && "is-ready")}>{runReason}</p>
            {create.generating ? (
              <div className="cg-run-progress" role="status">
                <span />
              </div>
            ) : null}
          </aside>

          <div className="cg-page-tools">
            <button type="button" className="cg-btn" onClick={openProjects}>
              <CreateIcon name="folder" /> Projects
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function artifactSkeleton(template: ReturnType<typeof kindMeta> | null) {
  const rows = template ? template.fields : ["Field", "Field", "Field", "Field", "Field"];
  return (
    <article className="cg-doc cg-skel-doc" aria-label="Generating a concept" aria-busy="true">
      <header className="cg-doc-head">
        <span className="cg-skel cg-skel-tag" />
        <span className="cg-skel cg-skel-title" />
        <span className="cg-skel cg-skel-prov" />
      </header>
      <div className="cg-fieldgrid">
        {rows.map((label, index) => (
          <div className="cg-field is-skel" key={`${label}-${index}`}>
            <span className="cg-skel cg-skel-label" />
            <span className="cg-skel cg-skel-line" />
            <span className="cg-skel cg-skel-line short" />
          </div>
        ))}
      </div>
      <div className="cg-prose">
        <span className="cg-skel cg-skel-para" />
        <span className="cg-skel cg-skel-para" />
        <span className="cg-skel cg-skel-para short" />
      </div>
      <p className="cg-status">
        <span className="cg-spinner" aria-hidden="true" /> Making a{" "}
        {template ? template.label.toLowerCase() : "concept"}…
      </p>
    </article>
  );
}

function kindBlurb(kind: CreateKind): string {
  switch (kind) {
    case "world":
      return "A place with rules, a tension and one key location.";
    case "faction":
      return "A group with a creed, a method and a weakness.";
    case "character":
      return "A person with a want, a need, a wound and a voice.";
    case "storyline":
      return "A premise, five beats and the turn that costs something.";
    case "conflict":
      return "Two sides, their stakes and the flashpoint.";
  }
}
