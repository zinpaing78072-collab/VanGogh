import {
  beginCreateInProject,
  beginCreateInProjectKind,
  openArtifact,
  openProjects,
  setCreateFilter,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { CreateKind } from "../../app/types";
import { cn } from "../../lib/cn";
import { CREATE_KINDS, kindMeta, relativeTime } from "../../lib/create";
import { refreshProjects } from "../../hooks/useCreate";
import { CreateIcon } from "./CreateIcon";

const ROMAN = ["I", "II", "III", "IV", "V"];

/**
 * One project folder as a shelf. Sections keep the fixed kind order whatever
 * the filter; an empty section still shows its slot, so the first concept of
 * any kind is one click away.
 */
export function ProjectView({ hidden }: { hidden: boolean }) {
  const create = useStore((state) => state.create);
  const name = create.projectName;
  const project = create.projects.find((entry) => entry.name === name);

  if (hidden) return null;

  if (!project) {
    return (
      <div className="cg-page cg-project-page" id="projectView">
        <div className="cg-toprow">
          <button type="button" className="cg-back" onClick={openProjects}>
            <CreateIcon name="arrowLeft" /> Back to Projects
          </button>
        </div>
        <div className="cg-vanished">
          <span className="cg-vanished-icon">
            <CreateIcon name="folder" />
          </span>
          <h1>{name ? "This project has no concepts." : "No project is open."}</h1>
          <p>
            {name
              ? "Its last concept was deleted or moved, so the folder is no longer listed."
              : "Pick a project from the list."}
          </p>
          <div className="cg-vanished-actions">
            <button type="button" className="cg-btn" onClick={openProjects}>
              <CreateIcon name="arrowLeft" /> Back to Projects
            </button>
            <button
              type="button"
              className="cg-btn"
              onClick={() => void refreshProjects()}
            >
              Refresh
            </button>
            {name ? (
              <button
                type="button"
                className="cg-btn primary"
                onClick={() => beginCreateInProject(name)}
              >
                <CreateIcon name="spark" /> New creation
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const filter = create.filterKind;
  const counts = (kind: "all" | CreateKind) =>
    kind === "all"
      ? project.concepts.length
      : project.concepts.filter((concept) => concept.kind === kind).length;
  const visible = project.concepts.filter(
    (concept) => filter === "all" || concept.kind === filter
  );
  const sections = filter === "all" ? CREATE_KINDS : CREATE_KINDS.filter((kind) => kind.id === filter);

  return (
    <div className="cg-page cg-project-page" id="projectView">
      <div className="cg-toprow">
        <button type="button" className="cg-back" onClick={openProjects}>
          <CreateIcon name="arrowLeft" /> Back to Projects
        </button>
        <nav className="cg-crumb" aria-label="Breadcrumb">
          <button type="button" onClick={openProjects}>
            Projects
          </button>
          <span>/</span>
          <span>{project.name}</span>
        </nav>
        <div className="cg-head-actions cg-top-actions">
          <button
            type="button"
            className="cg-btn primary"
            onClick={() => beginCreateInProject(project.name)}
          >
            <CreateIcon name="spark" /> New creation
          </button>
        </div>
      </div>

      <div className="cg-project-head">
        <h1 className="cg-project-title">{project.name}</h1>
        <span className="cg-project-total">
          {project.concepts.length} {project.concepts.length === 1 ? "concept" : "concepts"}
        </span>
      </div>

      <div className="cg-project-bar">
        <div className="cg-filters" role="group" aria-label="Filter by kind">
          {(["all", ...CREATE_KINDS.map((kind) => kind.id)] as ("all" | CreateKind)[]).map(
            (kind) => {
              const on = filter === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  className={cn("cg-chip", on && "is-on")}
                  aria-pressed={on}
                  onClick={() => setCreateFilter(kind)}
                >
                  {kind === "all" ? "All" : kindMeta(kind).plural}{" "}
                  <span className="cg-chip-count">{counts(kind)}</span>
                </button>
              );
            }
          )}
        </div>
      </div>

      {sections.map((kind, index) => {
        const items = visible.filter((concept) => concept.kind === kind.id);
        return (
          <section className="cg-shelf" key={kind.id}>
            <header className="cg-shelf-head">
              <span className="cg-numeral">{filter === "all" ? ROMAN[index] : "—"}</span>
              <h2>{kind.plural}</h2>
              <span className="cg-rule" />
              <span className="cg-count">{items.length}</span>
            </header>
            <div className="cg-cards">
              {items.map((concept) => (
                <button
                  key={concept.path}
                  type="button"
                  className="cg-concept"
                  onClick={() => openArtifact(concept.path)}
                >
                  <span className="cg-concept-kind">
                    <CreateIcon name={kind.icon} /> {kind.label}
                  </span>
                  <span className="cg-concept-title">{concept.title}</span>
                  <span className="cg-concept-copy">{concept.excerpt}</span>
                  <span className="cg-concept-foot">
                    <span>
                      {concept.fieldCount} {concept.fieldCount === 1 ? "field" : "fields"}
                    </span>
                    <span>{relativeTime(concept.modified)}</span>
                  </span>
                </button>
              ))}
              {items.length === 0 ? (
                <button
                  type="button"
                  className="cg-slot"
                  onClick={() => beginCreateInProjectKind(project.name, kind.id)}
                >
                  <span className="cg-slot-plus">
                    <CreateIcon name="plus" />
                  </span>
                  <span>Start a {kind.label.toLowerCase()}</span>
                </button>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}