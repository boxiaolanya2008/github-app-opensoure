import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CloudTakeoffProject } from '@shared/domain/cloud';
import type { CloudWorkflowRun, TakeoffAutomation } from '@shared/domain/workflows';
import { repositoryFullName, workflowRunStatusLabel } from '@shared/domain/workflows';
import { CloudConnectionGate } from '@/features/cloud';
import { Button, EmptyState, ErrorState } from '@/components/feedback';
import { loadTakeoff, useCloudStore } from '@/stores/cloudStore';
import { cx, timeAgo } from '@/lib/utils';
import {
  createTakeoffProject,
  listTakeoffRuns,
  runTakeoffAutomation,
  setTakeoffAutomationEnabled,
  updateTakeoffProject,
} from './cloudActions';

interface TakeoffProjectViewProps {
  projectId?: string;
}

const STATE_LABELS: Record<CloudTakeoffProject['state'], string> = {
  active: 'Active',
  paused: 'Paused',
  proposal: 'Proposal',
  archived: 'Archived',
};

const AUTONOMY_LABELS: Record<string, string> = {
  supervised: 'Supervised',
  semi_autonomous: 'Semi-autonomous',
  autonomous: 'Autonomous',
  full: 'Full',
};

function stateTone(state: CloudTakeoffProject['state']): string {
  if (state === 'active') return 'text-success';
  if (state === 'proposal') return 'text-attention';
  return 'text-muted';
}

function stateDot(state: CloudTakeoffProject['state']): string {
  if (state === 'active') return 'bg-success-emphasis';
  if (state === 'proposal') return 'bg-attention-emphasis';
  return 'bg-neutral-emphasis';
}

function runTone(status: CloudWorkflowRun['status']): string {
  if (status === 'succeeded') return 'text-success';
  if (status === 'failed') return 'text-danger';
  if (status === 'running' || status === 'queued' || status === 'pending') return 'text-attention';
  return 'text-muted';
}

function parseRepository(value: string): { owner: string; name: string } | null {
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(value.trim());
  return match ? { owner: match[1], name: match[2] } : null;
}

function ProjectCard({ project }: { project: CloudTakeoffProject }) {
  const automations = project.automations ?? [];
  const activeCount = automations.filter((item) => item.enabled).length;
  return (
    <Link
      to={`/takeoff/${encodeURIComponent(project.id)}`}
      data-testid="takeoff-project-card"
      className="flex min-w-0 flex-col gap-2 rounded-large border border-default bg-default p-4 hover:bg-muted"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-body-ui font-semibold text-default">{project.name}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-muted px-2 py-0.5 text-body-small">
          <span aria-hidden="true" className={cx('size-1.5 rounded-full', stateDot(project.state))} />
          <span className={stateTone(project.state)}>{STATE_LABELS[project.state] ?? project.state}</span>
        </span>
      </div>
      {project.description ? <p className="min-w-0 text-body-small text-muted">{project.description}</p> : null}
      {project.repository ? <span className="min-w-0 truncate text-body-small text-muted">{repositoryFullName(project.repository)}</span> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-body-small text-muted">
        <span>{automations.length} automations{automations.length > 0 ? ` · ${activeCount} enabled` : ''}</span>
        <span>Updated {timeAgo(project.updatedAt)}</span>
      </div>
    </Link>
  );
}

function CreateTakeoffForm({ onCreated }: { onCreated: (projectId: string) => void }) {
  const [name, setName] = useState('');
  const [repository, setRepository] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    const parsed = parseRepository(repository);
    if (repository.trim() && !parsed) {
      setError('Enter a repository as owner/name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = (await createTakeoffProject({
        name: trimmedName,
        description: description.trim() || undefined,
        repository: parsed,
      })) as CloudTakeoffProject | null;
      if (created && typeof created.id === 'string') {
        onCreated(created.id);
        setName('');
        setRepository('');
        setDescription('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-2 rounded-large border border-default bg-default p-3">
      <span className="text-body-ui font-semibold text-default">New Takeoff project</span>
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-40 flex-1 rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
          placeholder="Project name"
          aria-label="Takeoff project name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={saving}
        />
        <input
          className="min-w-40 flex-1 rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
          placeholder="owner/name (optional)"
          aria-label="Takeoff repository"
          value={repository}
          onChange={(event) => setRepository(event.target.value)}
          disabled={saving}
        />
        <button
          type="submit"
          className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-small font-medium text-default disabled:opacity-50"
          disabled={saving || !name.trim()}
        >
          {saving ? 'Creating…' : 'Create project'}
        </button>
      </div>
      <input
        className="rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
        placeholder="Description (optional)"
        aria-label="Takeoff description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        disabled={saving}
      />
      {error ? <p className="text-body-small text-danger" role="alert">{error}</p> : null}
    </form>
  );
}

function TakeoffListView() {
  const navigate = useNavigate();
  const takeoffProjects = useCloudStore((state) => state.takeoffProjects);
  const loading = useCloudStore((state) => state.loading);
  const error = useCloudStore((state) => state.error);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadTakeoff().finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const projects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return (takeoffProjects as CloudTakeoffProject[]).filter((project) => {
      if (!normalized) return true;
      return [project.name, project.description ?? '', repositoryFullName(project.repository)]
        .join(' ')
        .toLowerCase()
        .includes(normalized);
    });
  }, [takeoffProjects, query]);
  const busy = loading || refreshing;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-4 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-title-medium font-semibold text-default">Takeoff</h1>
          <p className="text-body-small text-muted">Roll out autonomy for a project one automation at a time.</p>
        </div>
        <input
          type="search"
          className="w-56 max-w-full rounded-medium border border-default bg-default px-3 py-1.5 text-body-small text-default"
          placeholder="Search projects"
          aria-label="Search Takeoff projects"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button size="small" onClick={refresh} disabled={busy}>
          {busy ? 'Checking…' : 'Refresh'}
        </Button>
      </div>

      <CreateTakeoffForm onCreated={(id) => navigate(`/takeoff/${encodeURIComponent(id)}`)} />

      {loading && takeoffProjects.length === 0 ? (
        <div className="flex h-full w-full items-center justify-center text-body-ui text-muted">Loading Takeoff projects…</div>
      ) : error && takeoffProjects.length === 0 ? (
        <ErrorState title="Couldn't load Takeoff projects" description={error} actionLabel="Retry" onAction={refresh} />
      ) : takeoffProjects.length === 0 ? (
        <EmptyState
          title="No Takeoff projects yet"
          description="Create a Takeoff project above to configure its automations and autonomy."
        />
      ) : projects.length === 0 ? (
        <EmptyState title="No projects match your search" description="Try a different name or repository." />
      ) : (
        <>
          {error ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 rounded-large border border-default bg-default px-3 py-2 text-body-small text-danger">
              <span className="min-w-0 flex-1">{error}</span>
              <Button size="small" onClick={refresh}>
                Retry
              </Button>
            </div>
          ) : null}
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function AutomationRow({
  automation,
  busy,
  onToggle,
  onRun,
}: {
  automation: TakeoffAutomation;
  busy: boolean;
  onToggle: () => void;
  onRun: () => void;
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-medium border border-muted px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="min-w-0 truncate text-body-ui font-medium text-default">{automation.name}</span>
        <span className="min-w-0 truncate text-body-small text-muted">
          {repositoryFullName(automation.repository)}
          {automation.schedule ? ` · ${automation.schedule}` : ''}
          {automation.lastRunAt ? ` · Last run ${timeAgo(automation.lastRunAt)}` : ''}
        </span>
        {automation.description ? <span className="min-w-0 text-body-small text-muted">{automation.description}</span> : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <span className={cx('text-body-small', automation.enabled ? 'text-success' : 'text-muted')}>
          {automation.enabled ? 'Enabled' : 'Paused'}
        </span>
        <button
          type="button"
          className="rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-muted disabled:opacity-50"
          onClick={onRun}
          disabled={busy || !automation.enabled}
          title={automation.enabled ? undefined : `Enable ${automation.name} to run it`}
        >
          Run
        </button>
        <button
          type="button"
          className="rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-muted disabled:opacity-50"
          onClick={onToggle}
          disabled={busy}
        >
          {automation.enabled ? 'Pause' : 'Enable'}
        </button>
      </div>
    </li>
  );
}

function TakeoffDetailView({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const takeoffProjects = useCloudStore((state) => state.takeoffProjects);
  const error = useCloudStore((state) => state.error);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [runs, setRuns] = useState<CloudWorkflowRun[]>([]);

  const loadRuns = useCallback(async () => {
    try {
      setRuns(await listTakeoffRuns(projectId));
    } catch {
      setRuns([]);
    }
  }, [projectId]);

  const loadDetail = useCallback(() => {
    setLoading(true);
    void loadTakeoff()
      .then(() => loadRuns())
      .finally(() => {
        setLoading(false);
        setLoaded(true);
      });
  }, [loadRuns]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const project = useMemo(
    () => (takeoffProjects as CloudTakeoffProject[]).find((item) => item.id === projectId) ?? null,
    [takeoffProjects, projectId],
  );

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusyKey(key);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  if ((loading || !loaded) && !project) {
    return (
      <div className="flex h-full w-full items-center justify-center text-body-ui text-muted" data-testid="takeoff-project-loading">
        Loading project…
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="flex h-full w-full">
        <ErrorState title="Couldn't load this project" description={error} actionLabel="Retry" onAction={() => void loadDetail()} />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-full w-full">
        <ErrorState
          title="Project not found"
          description="This project is no longer available. Choose another project from the list."
          actionLabel="Back to Takeoff"
          onAction={() => navigate('/takeoff')}
        />
      </div>
    );
  }

  const automations = project.automations ?? [];
  const settings = project.settings;
  const isPaused = project.state === 'paused';

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-4 overflow-y-auto p-6" data-testid="takeoff-project-view">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-body-small text-muted">
        <Link to="/takeoff" className="hover:underline">
          Takeoff
        </Link>
        <span aria-hidden="true">/</span>
        <span className="min-w-0 truncate text-default">{project.name}</span>
      </nav>

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="min-w-0 truncate text-title-medium font-semibold text-default">{project.name}</h1>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-muted px-2 py-0.5 text-body-small">
              <span aria-hidden="true" className={cx('size-1.5 rounded-full', stateDot(project.state))} />
              <span className={stateTone(project.state)}>{STATE_LABELS[project.state] ?? project.state}</span>
            </span>
          </div>
          {project.description ? <p className="text-body-ui text-muted">{project.description}</p> : null}
          <div className="flex flex-wrap items-center gap-2 text-body-small text-muted">
            {project.repository ? <span className="min-w-0 truncate">{repositoryFullName(project.repository)}</span> : null}
            {project.branch ? <span>{project.branch}</span> : null}
            <span>Updated {timeAgo(project.updatedAt)}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="small" onClick={() => void loadDetail()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-medium border border-default px-2.5 text-body-small font-medium text-default hover:bg-muted disabled:opacity-50"
            onClick={() =>
              void runAction('project-state', async () => {
                await updateTakeoffProject(project.id, { state: isPaused ? 'active' : 'paused' });
                await loadTakeoff();
              })
            }
            disabled={busyKey !== null}
          >
            {isPaused ? 'Resume project' : 'Pause project'}
          </button>
        </div>
      </div>

      {actionError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-large border border-default bg-default px-3 py-2 text-body-small text-danger">
          <span className="min-w-0 flex-1">{actionError}</span>
          <Button size="small" onClick={() => setActionError(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {isPaused ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-large border border-default bg-default px-3 py-2 text-body-ui text-default"
          data-testid="cloud-project-stopped-notice"
        >
          <span className="min-w-0 flex-1">This project is paused. Its automations don&apos;t run until you resume it.</span>
        </div>
      ) : null}

      <section className="flex min-w-0 flex-col gap-3 rounded-large border border-default bg-default p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 text-title-small font-semibold text-default">Automations</h2>
          {automations.length > 0 ? <span className="text-body-small text-muted">{automations.length} automations</span> : null}
        </div>
        {automations.length === 0 ? (
          <p className="text-body-small text-muted">
            No automations have been configured for this project yet. Automations added to this project appear here.
          </p>
        ) : (
          <ul role="list" className="flex min-w-0 flex-col gap-2">
            {automations.map((automation) => (
              <AutomationRow
                key={automation.id}
                automation={automation}
                busy={busyKey !== null || isPaused}
                onToggle={() =>
                  void runAction(`toggle:${automation.id}`, async () => {
                    await setTakeoffAutomationEnabled(project.id, automation.id, !automation.enabled);
                    await loadTakeoff();
                  })
                }
                onRun={() =>
                  void runAction(`run:${automation.id}`, async () => {
                    await runTakeoffAutomation(project.id, automation.id);
                    await loadTakeoff();
                    await loadRuns();
                  })
                }
              />
            ))}
          </ul>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-3 rounded-large border border-default bg-default p-4">
        <h2 className="text-title-small font-semibold text-default">Project settings</h2>
        {settings ? (
          <dl className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-body-small">
            <dt className="text-muted">Autonomy</dt>
            <dd className="text-default">{AUTONOMY_LABELS[settings.autonomy] ?? settings.autonomy}</dd>
            <dt className="text-muted">Code shipping</dt>
            <dd className="text-default">{settings.codeShipping}</dd>
            <dt className="text-muted">Environments</dt>
            <dd className="min-w-0 break-words text-default">
              {settings.environments.length > 0 ? settings.environments.join(', ') : 'None configured'}
            </dd>
            <dt className="text-muted">Connectors</dt>
            <dd className="min-w-0 break-words text-default">
              {settings.connectors.length > 0
                ? settings.connectors.map((connector) => `${connector.name} (${connector.status})`).join(', ')
                : 'None configured'}
            </dd>
          </dl>
        ) : (
          <p className="text-body-small text-muted">No settings have been reported for this project.</p>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-3 rounded-large border border-default bg-default p-4">
        <h2 className="text-title-small font-semibold text-default">Runs</h2>
        {runs.length === 0 ? (
          <p className="text-body-small text-muted">No automation runs have been started for this project yet.</p>
        ) : (
          <ul role="list" className="flex min-w-0 flex-col gap-1.5">
            {runs.map((run) => (
              <li key={run.id} className="flex min-w-0 items-center justify-between gap-2 rounded-medium border border-muted px-3 py-2">
                <div className="flex min-w-0 flex-col">
                  <span className="min-w-0 truncate text-body-small text-default">{run.workflowId}</span>
                  <span className="text-caption text-muted">Started {timeAgo(run.startedAt)}</span>
                </div>
                <span className={cx('shrink-0 text-body-small', runTone(run.status))}>{workflowRunStatusLabel(run.status)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function TakeoffProjectView({ projectId }: TakeoffProjectViewProps = {}) {
  const trimmedId = typeof projectId === 'string' ? projectId.trim() : '';
  return (
    <CloudConnectionGate>
      {trimmedId ? <TakeoffDetailView key={trimmedId} projectId={trimmedId} /> : <TakeoffListView />}
    </CloudConnectionGate>
  );
}
