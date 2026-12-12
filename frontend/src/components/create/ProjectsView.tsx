import { beginNewCreateProject, openCreate, openProject } from "../../app/actions";
import { useStore } from "../../app/store";
import { useProjectsLoad } from "../../hooks/useCreate";
import { relativeTime } from "../../lib/create";
import { CreateIcon } from "./CreateIcon";

/**
 * Projects: only folders with at least one concept are listed, newest first.
 * An empty folder is the user's to remove in Finder; the app never deletes it.
 */
export function ProjectsView({ hidden }: { hidden: boolean }) {
  const create = useStore((state) => state.create);
  useProjectsLoad(!hidden);
  const projects = create.projects;
  const total = projects.reduce((sum, project) => sum + project.concepts.length, 0);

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

      {create.status === "error" ? (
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

      {projects.length === 0 ? (
        <div className="cg-empty cg-empty-projects">
          <span className="cg-empty-icon">
            <CreateIcon name="folder" />
          </span>
          <h2>No projects yet.</h2>
          <p>Your first creation makes one.</p>
          <button type="button" className="cg-btn primary" onClick={beginNewCreateProject}>
            <CreateIcon name="spark" /> Start a creation
          </button>
          <button type="button" className="cg-link" onClick={() => openCreate()}>
            Or open Create with the run sheet
          </button>
        </div>
      ) : (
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
      )}

      {create.root ? (
        <p className="cg-hint" style={{ marginTop: 18 }}>
          Files live in {create.root}
        </p>
      ) : null}
    </div>
  );
}
