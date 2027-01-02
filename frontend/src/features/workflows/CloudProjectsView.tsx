import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CloudProject } from '@shared/domain/workflows';
import { Button, Dialog, Field, Input, SearchInput, Spinner, StatusBadge, Textarea, type StatusTone } from '@/components/ui';
import { CloudConnectionGate } from '@/features/cloud';
import { timeAgo } from '@/lib/utils';
import { cloudStore, createProject, loadProjects, useCloudStore } from '@/stores/cloudStore';
import { deleteCloudProject, updateCloudProject } from './cloudActions';

type StateFilter = 'all' | 'active' | 'stopped' | 'pending_setup';

interface NewProjectInput {
  name: string;
  description?: string;
  goal?: string;
  repository?: { owner: string; name: string } | null;
}

type CreateProjectFn = (input: NewProjectInput) => Promise<{ id: string } | null>;

const STATE_FILTERS: Array<{ value: StateFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'stopped', label: 'Stopped' },
  { value: 'pending_setup', label: 'Pending setup' },
];

const PROJECT_STATE_LABELS: Record<string, string> = {
  active: 'Active',
  stopped: 'Stopped',
  starting: 'Starting',
  pending_setup: 'Pending setup',
};

const PROJECT_STATE_TONES: Record<string, StatusTone> = {
  active: 'success',
  stopped: 'muted',
  starting: 'attention',
  pending_setup: 'attention',
};

function projectStateLabel(project: CloudProject): string {
  return PROJECT_STATE_LABELS[project.state] ?? 'Status unknown';
}

function projectStateTone(project: CloudProject): StatusTone {
  return PROJECT_STATE_TONES[project.state] ?? 'neutral';
}

function parseRepository(value: string): { owner: string; name: string } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(trimmed);
  if (!match) return null;
  return { owner: match[1], name: match[2] };
}

function matchesQuery(project: CloudProject, query: string): boolean {
  if (!query) return true;
  const haystack = [
    project.name,
    project.description ?? '',
    project.goal ?? '',
    ...(project.repositories ?? []).map((repo) => repo.fullName),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

function ProjectRow({
  project,
  busy,
  onToggleState,
  onDelete,
}: {
  project: CloudProject;
  busy: boolean;
  onToggleState: () => void;
  onDelete: () => void;
}) {
  const repositories = project.repositories ?? [];
  const updated = project.updatedAt || project.createdAt;
  const branch = repositories.find((repo) => repo.defaultBranch)?.defaultBranch;
  const canResume = project.state === 'stopped' || project.state === 'pending_setup';

  return (
    <article
      data-testid="cloud-project-row"
      className="flex min-w-0 flex-col gap-2 rounded-medium border border-default bg-default p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 truncate text-body-medium font-semibold text-default">
            {project.name || 'Untitled project'}
          </h2>
          <StatusBadge tone={projectStateTone(project)}>{projectStateLabel(project)}</StatusBadge>
        </div>
        {updated ? <span className="shrink-0 text-caption text-muted">Updated {timeAgo(updated)}</span> : null}
      </div>
      {project.description ? <p className="text-body-small text-muted">{project.description}</p> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-body-small text-muted">
        {repositories.length > 0 ? (
          repositories.map((repo) => (
            <span
              key={repo.id || repo.fullName}
              className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-medium border border-muted px-2 py-0.5 text-body-small text-default"
            >
              <span className="min-w-0 truncate">{repo.fullName}</span>
            </span>
          ))
        ) : (
          <span>No repositories</span>
        )}
        {branch ? <span className="text-body-small text-muted">{branch}</span> : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Link
          to="/workflows?source=cloud"
          className="rounded-medium border border-default px-2.5 py-1 text-body-small text-default hover:bg-muted"
        >
          View automations
        </Link>
        <button
          type="button"
          className="rounded-medium border border-default px-2.5 py-1 text-body-small text-default hover:bg-muted disabled:opacity-50"
          onClick={onToggleState}
          disabled={busy}
        >
          {canResume ? 'Resume project' : 'Pause project'}
        </button>
        <button
          type="button"
          className="rounded-medium border border-default px-2.5 py-1 text-body-small text-danger hover:bg-muted disabled:opacity-50"
          onClick={onDelete}
          disabled={busy}
        >
          Delete
        </button>
      </div>
    </article>
  );
}

function CreateProjectDialog({
  open,
  onClose,
  createProject,
}: {
  open: boolean;
  onClose: () => void;
  createProject: CreateProjectFn;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');
  const [repository, setRepository] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repositoryError, setRepositoryError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setGoal('');
    setRepository('');
    setSaving(false);
    setError(null);
    setRepositoryError(null);
  }, [open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const repoText = repository.trim();
    const parsedRepository = parseRepository(repoText);
    if (repoText && !parsedRepository) {
      setRepositoryError('Enter a repository as owner/name.');
      return;
    }
    setRepositoryError(null);
    setError(null);
    setSaving(true);
    try {
      const created = await createProject({
        name: trimmedName,
        description: description.trim() || undefined,
        goal: goal.trim() || undefined,
        repository: parsedRepository,
      });
      if (created) {
        onClose();
        return;
      }
      setError(cloudStore.getState().error || "Couldn't create the cloud project. Try again.");
    } catch {
      setError("Couldn't create the cloud project. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
      title="Create project"
      subtitle="Start with one or more repositories."
      width="large"
      height="auto"
      footer={
        <>
          <Button variant="default" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="cloud-create-project-form" disabled={saving || !name.trim()}>
            {saving ? 'Creating the project' : 'Create project'}
          </Button>
        </>
      }
    >
      <form id="cloud-create-project-form" className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <Field label="Name" htmlFor="cloud-project-name">
          <Input
            id="cloud-project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Project name"
            block
            disabled={saving}
            autoFocus
          />
        </Field>
        <Field label="Description" htmlFor="cloud-project-description" optional>
          <Input
            id="cloud-project-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What this project works on"
            block
            disabled={saving}
          />
        </Field>
        <Field
          label="Goal"
          htmlFor="cloud-project-goal"
          optional
          hint="What this project works toward."
        >
          <Textarea
            id="cloud-project-goal"
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder="e.g., Make checkout reliable: no failed payouts and p95 checkout under 2s."
            disabled={saving}
          />
        </Field>
        <Field
          label="Repository"
          htmlFor="cloud-project-repository"
          optional
          hint="Search for a GitHub repository by owner or name."
          error={repositoryError ?? undefined}
        >
          <Input
            id="cloud-project-repository"
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
            placeholder="owner/name"
            block
            disabled={saving}
            invalid={Boolean(repositoryError)}
          />
        </Field>
        {error ? (
          <p className="text-body-small text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

function CloudProjectsContent() {
  const projects = useCloudStore((state) => state.projects) ?? [];
  const loading = useCloudStore((state) => state.loading);
  const error = useCloudStore((state) => state.error);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [creating, setCreating] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  const withProjectAction = async (id: string, action: () => Promise<void>) => {
    setBusyIds((current) => new Set(current).add(id));
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredProjects = useMemo(
    () =>
      projects.filter(
        (project) =>
          (stateFilter === 'all' || project.state === stateFilter) && matchesQuery(project, normalizedQuery),
      ),
    [projects, stateFilter, normalizedQuery],
  );

  const hasFilters = normalizedQuery.length > 0 || stateFilter !== 'all';
  const initialLoading = loading && projects.length === 0;
  const initialError = Boolean(error) && projects.length === 0;

  const clearFilters = () => {
    setQuery('');
    setStateFilter('all');
  };

  return (
    <div data-testid="cloud-projects-view" className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-6 py-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-title-small font-semibold text-default">Cloud Projects</h1>
            <p className="text-body-ui text-muted">
              Pick repositories and start a project that works on them in the cloud.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => setCreating(true)}
            leadingVisual={
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
              </svg>
            }
          >
            New project
          </Button>
        </header>

        {projects.length > 0 ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <SearchInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onClear={() => setQuery('')}
                clearable
                placeholder="Search projects"
                aria-label="Search projects"
                block
              />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1" role="group" aria-label="Filter projects by state">
              {STATE_FILTERS.map((filter) => {
                const active = stateFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStateFilter(filter.value)}
                    className={
                      active
                        ? 'rounded-medium border border-default bg-neutral-muted px-2.5 py-1 text-body-small font-semibold text-default'
                        : 'rounded-medium border border-transparent px-2.5 py-1 text-body-small text-muted hover:bg-neutral-muted hover:text-default'
                    }
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {initialError ? (
          <div
            data-testid="cloud-projects-error"
            className="flex flex-col items-center justify-center gap-3 rounded-medium border border-default p-6 text-center"
          >
            <span className="text-body-large font-semibold text-default">Couldn't reach Cloud Projects.</span>
            <span className="max-w-md text-body-small text-muted">
              Check your connection and try again.
            </span>
            <Button variant="default" onClick={() => void loadProjects()}>
              Try again
            </Button>
          </div>
        ) : initialLoading ? (
          <div
            data-testid="cloud-projects-loading"
            className="flex items-center justify-center gap-2 p-6 text-body-ui text-muted"
            role="status"
          >
            <Spinner size="small" srText={null} />
            <span>Loading Cloud Projects…</span>
          </div>
        ) : projects.length === 0 ? (
          <div
            data-testid="cloud-projects-empty"
            className="flex flex-col items-center justify-center gap-3 rounded-medium border border-default p-8 text-center"
          >
            <span className="text-body-large font-semibold text-default">Set up your first project</span>
            <span className="max-w-md text-body-small text-muted">
              Pick repositories and start a project that works on them in the cloud.
            </span>
            <Button variant="primary" onClick={() => setCreating(true)}>
              New project
            </Button>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div
            data-testid="cloud-projects-no-results"
            className="flex flex-col items-center justify-center gap-3 rounded-medium border border-default p-6 text-center"
          >
            <span className="text-body-large font-semibold text-default">No projects match your search.</span>
            {hasFilters ? (
              <Button variant="default" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-testid="cloud-projects-list">
            {actionError ? (
              <p role="alert" className="text-body-small text-danger">
                {actionError}
              </p>
            ) : null}
            {filteredProjects.map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                busy={busyIds.has(project.id)}
                onToggleState={() =>
                  void withProjectAction(project.id, async () => {
                    const nextState = project.state === 'stopped' || project.state === 'pending_setup' ? 'active' : 'stopped';
                    await updateCloudProject(project.id, { state: nextState });
                    await loadProjects();
                  })
                }
                onDelete={() => {
                  if (typeof window !== 'undefined' && !window.confirm(`Delete project "${project.name}"? This can't be undone.`)) return;
                  void withProjectAction(project.id, async () => {
                    await deleteCloudProject(project.id);
                    await loadProjects();
                  });
                }}
              />
            ))}
          </div>
        )}

        {error && projects.length > 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-medium border border-default p-3 text-body-small">
            <span className="text-muted">{error}</span>
            <Button variant="default" size="small" onClick={() => void loadProjects()}>
              Try again
            </Button>
          </div>
        ) : null}
      </div>

      <CreateProjectDialog open={creating} onClose={() => setCreating(false)} createProject={createProject} />
    </div>
  );
}

export function CloudProjectsView() {
  return (
    <CloudConnectionGate>
      <CloudProjectsContent />
    </CloudConnectionGate>
  );
}
