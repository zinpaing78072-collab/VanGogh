import { beginNewCreateProject, openCreate, openProject } from "../../app/actions";
import { useStore } from "../../app/store";
import {
  pickConceptFolder,
  restoreDefaultConceptRoot,
  useProjectsLoad,
} from "../../hooks/useCreate";
import { folderName, relativeTime } from "../../lib/create";
import { CreateIcon } from "./CreateIcon";

/**
 * Projects: only folders with at least one concept are listed, newest first.
 * An empty folder is the user's to remove in Finder; the app never deletes it.
 *
 * The header owns the concept folder — one control, and the states below explain
 * what it holds. A chosen folder that is gone is its own state, never an empty
 * list: showing a different library in its place would look like data loss.
 */
export function ProjectsView({ hidden }: { hidden: boolean }) {
  const create = useStore((state) => state.create);
  useProjectsLoad(!hidden);
  const projects = create.projects;
  const total = projects.reduce((sum, project) => sum + project.concepts.length, 0);
  const missing = create.status === "unavailable";
  const failed = create.status === "error";
  const folder = create.root ? folderName(create.root) : "your concept folder";

  if (hidden) return null;

  return (
    <div className="cg-page cg-projects-page" id="projectsView">
      <div className="cg-projects-head">
        <h1>Projects</h1>
        {projects.length > 0 ? (
          <span className="cg-project-total">
            {projects.length} {projects.length === 1 ? "project" : "projects"} · {total}{" "}
            {total === 1 ? "concept" : "concepts"}
          </span>
        ) : null}
      </div>

      <div className="cg-rootbar">
        <button
          type="button"
          className="cg-root-btn"
          onClick={() => void pickConceptFolder()}
          title={create.root || "Choose where concepts live"}
        >
          <CreateIcon name="folder" />
          <span className="cg-root-name">{create.root ? folder : "Concept folder"}</span>
          <span className="cg-root-action">Change</span>
        </button>
        {create.root && create.defaultRoot && create.root !== create.defaultRoot ? (
          <button
            type="button"
            className="cg-link"
            onClick={() => void restoreDefaultConceptRoot()}
          >
            Use the default
          </button>
        ) : null}
      </div>

      {create.rootError ? (
        <p className="cg-root-error" role="alert">
          {create.rootError}
        </p>
      ) : null}

      {missing ? (
        <div className="cg-failure cg-root-missing" role="alert">
          <CreateIcon name="alert" />
          <div>
            <strong>Your concept folder isn’t available.</strong>
            <span className="cg-root-path">{create.root}</span>
            <span>
              {create.error ||
                "It may have been moved, renamed, or on a drive that isn’t connected."}
            </span>
          </div>
        </div>
      ) : null}

      {failed ? (
        <div className="cg-failure" role="alert">
          <CreateIcon name="alert" />
          <div>
            <strong>Could not read your projects.</strong>
            <span>{create.error}</span>
          </div>
        </div>
      ) : null}

      {projects.length > 0 ? (
        <div className="cg-page-tools">
          <button type="button" className="cg-btn primary" onClick={beginNewCreateProject}>
            <CreateIcon name="plus" /> New project
          </button>
          <span className="cg-hint">
            Names a project; the first creation makes the folder.
          </span>
        </div>
      ) : null}

      {projects.length === 0 && !missing && !failed ? (
        <div className="cg-empty cg-empty-projects">
          <span className="cg-empty-icon">
            <CreateIcon name="folder" />
          </span>
          <h2>No projects yet.</h2>
          <p>Concepts you create land in {folder}.</p>
          <button type="button" className="cg-btn primary" onClick={beginNewCreateProject}>
            <CreateIcon name="spark" /> Start a creation
          </button>
          <button type="button" className="cg-link" onClick={() => openCreate()}>
            Or open Create with the run sheet
          </button>
        </div>
      ) : null}

      {projects.length > 0 ? (
        <div className="cg-project-list">
          {projects.map((project) => (
            <button
              key={project.name}
              type="button"
              className="cg-project-row"
              onClick={() => openProject(project.name)}
            >
              <span className="cg-project-icon">
                <CreateIcon name="folder" />
              </span>
              <span className="cg-project-copy">
                <span className="cg-project-name">{project.name}</span>
                <span className="cg-project-meta">
                  {project.concepts.length}{" "}
                  {project.concepts.length === 1 ? "concept" : "concepts"} · modified{" "}
                  {relativeTime(project.modified)}
                </span>
              </span>
              <span className="cg-project-chev">
                <CreateIcon name="chevron" />
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
