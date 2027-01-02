import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  describeWorkflowTriggerSummary,
  repositoryFullName,
  workflowRunStatusLabel,
  type CloudWorkflow,
  type CloudWorkflowTrigger,
  type Workflow,
  type WorkflowGroup,
  type WorkflowRun,
} from '@shared/domain/workflows';
import { CloudEmptyState, CloudError, CloudLoading } from '@/features/cloud';
import { useCloudStore, loadWorkflows as loadCloudWorkflows, refreshStatus, startWorkflowRun } from '@/stores/cloudStore';
import { cx, timeAgo } from '@/lib/utils';
import { WorkflowDialog } from '@/features/workflows/WorkflowDialog';
import { WorkflowRunView } from '@/features/workflows/WorkflowRunView';
import { createCloudWorkflow, deleteCloudWorkflow, updateCloudWorkflow } from '@/features/workflows/cloudActions';
import {
  changeGroupMembership,
  createGroup,
  loadWorkflows,
  refreshWorkflowDomain,
  removeGroup,
  removeWorkflow,
  runWorkflow,
  toggleWorkflowEnabled,
  useWorkflowDomain,
} from '@/features/workflows/workflowStore';

type SourceFilter = 'all' | 'local' | 'cloud';
type StatusFilter = 'all' | 'enabled' | 'disabled';

interface DialogState {
  open: boolean;
  editing?: Workflow | null;
}

function statusClass(status: string): string {
  if (status === 'running' || status === 'pending' || status === 'queued') return 'text-attention';
  if (status === 'succeeded') return 'text-success';
  if (status === 'failed') return 'text-danger';
  return 'text-muted';
}

function matchesStatus(disabled: boolean, filter: StatusFilter): boolean {
  if (filter === 'enabled' && disabled) return false;
  if (filter === 'disabled' && !disabled) return false;
  return true;
}

function cloudTriggerSummary(triggers: CloudWorkflowTrigger[]): string {
  if (triggers.length === 0) return 'Manual';
  return triggers
    .map((trigger) => {
      if (trigger.label) return trigger.label;
      if (trigger.cron) return `Scheduled (${trigger.cron})`;
      if (trigger.event) return trigger.event;
      return 'Manual';
    })
    .join(', ');
}

function LocalWorkflowRow({
  workflow,
  lastRun,
  busy,
  onEdit,
  onRun,
  onToggle,
  onDelete,
}: {
  workflow: Workflow;
  lastRun?: WorkflowRun;
  busy: boolean;
  onEdit: () => void;
  onRun: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div data-testid="automation-list-row" className="@container/row relative w-full min-w-0 rounded-medium bg-default px-4 pt-2.5 pb-2 group/run-row">
      <div className="grid min-w-0 grid-cols-1 items-center gap-y-1 @sm/row:grid-cols-[minmax(0,1fr)_fit-content(50%)] @sm/row:gap-x-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cx('flex h-5 shrink-0 items-center gap-1 text-body-small', workflow.disabled ? 'text-muted' : 'text-default')}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-neutral-emphasis" />
            {workflow.disabled ? 'Disabled' : 'Enabled'}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Link
              to={`/workflows/${encodeURIComponent(workflow.id)}`}
              data-testid="automation-card-title"
              className="min-w-0 truncate font-medium text-default hover:underline"
            >
              {workflow.name}
            </Link>
            <span className="min-w-0 truncate text-body-small text-muted">
              {describeWorkflowTriggerSummary(workflow.triggers)}
              {workflow.repository ? ` · ${repositoryFullName(workflow.repository)}` : ''}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-body-small text-muted">
            {lastRun ? (
              <>
                <span>Last run:</span>
                <span className={statusClass(lastRun.status)}>{workflowRunStatusLabel(lastRun.status)}</span>
              </>
            ) : (
              <span>No runs yet</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted" onClick={onRun} disabled={busy || workflow.disabled}>
              Run
            </button>
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted" onClick={onEdit} disabled={busy}>
              Edit...
            </button>
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted" onClick={onToggle} disabled={busy}>
              {workflow.disabled ? 'Enable' : 'Disable'}
            </button>
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-danger hover:bg-muted" onClick={onDelete} disabled={busy}>
              Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CloudWorkflowRow({
  workflow,
  busy,
  onRun,
  onToggle,
  onDelete,
}: {
  workflow: CloudWorkflow;
  busy: boolean;
  onRun: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div data-testid="automation-list-row" data-automation-source="cloud" className="@container/row relative w-full min-w-0 rounded-medium bg-default px-4 pt-2.5 pb-2 group/run-row">
      <div className="grid min-w-0 grid-cols-1 items-center gap-y-1 @sm/row:grid-cols-[minmax(0,1fr)_fit-content(50%)] @sm/row:gap-x-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cx('flex h-5 shrink-0 items-center gap-1 text-body-small', workflow.disabled ? 'text-muted' : 'text-default')}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-neutral-emphasis" />
            {workflow.disabled ? 'Disabled' : 'Enabled'}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Link
              to={`/cloud/${workflow.id}`}
              data-testid="automation-card-title"
              className="min-w-0 truncate font-medium text-default hover:underline"
            >
              {workflow.name}
            </Link>
            <span className="min-w-0 truncate text-body-small text-muted">
              {cloudTriggerSummary(workflow.triggers)}
              {workflow.repository ? ` · ${repositoryFullName(workflow.repository)}` : ''}
              {workflow.updatedAt ? ` · Updated ${timeAgo(workflow.updatedAt)}` : ''}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-body-small text-muted">
            <span>Cloud</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted" onClick={onRun} disabled={busy || workflow.disabled}>
              Run now
            </button>
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted" onClick={onToggle} disabled={busy}>
              {workflow.disabled ? 'Enable' : 'Disable'}
            </button>
            <Link to={`/cloud/${encodeURIComponent(workflow.id)}`} className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted">
              Open
            </Link>
            <button type="button" className="rounded-medium px-2 py-1 text-body-small text-danger hover:bg-muted" onClick={onDelete} disabled={busy}>
              Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function GroupSummary({
  group,
  workflows,
  busy,
  onDelete,
  onMembership,
}: {
  group: WorkflowGroup;
  workflows: Workflow[];
  busy: boolean;
  onDelete: () => void;
  onMembership: (automationId: string, attached: boolean) => Promise<void>;
}) {
  const members = workflows.filter((workflow) => group.memberIds.includes(workflow.id));
  const candidates = workflows.filter((workflow) => !group.memberIds.includes(workflow.id));
  const [selectedId, setSelectedId] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);

  const changeMembership = async (automationId: string, attached: boolean) => {
    setMemberBusy(true);
    setMemberError(null);
    try {
      await onMembership(automationId, attached);
      setSelectedId('');
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : String(err));
    } finally {
      setMemberBusy(false);
    }
  };

  return (
    <div data-testid="automation-group-summary" className="flex min-w-0 flex-col gap-2 rounded-medium border border-muted p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="min-w-0 truncate font-semibold text-default">{group.name}</span>
          <span className="text-body-small text-muted">{group.description || 'Automations that work together in this group.'}</span>
        </div>
        <button type="button" className="shrink-0 rounded-medium px-2 py-1 text-body-small text-danger hover:bg-muted" onClick={onDelete} disabled={busy}>
          Delete group
        </button>
      </div>
      {members.length === 0 ? (
        <p className="text-body-small text-muted">Set up automations to do this group&apos;s work.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {members.map((member) => (
            <div key={member.id} className="flex min-w-0 items-center justify-between gap-2 rounded-medium border border-muted px-3 py-1.5">
              <Link to={`/workflows/${encodeURIComponent(member.id)}`} className="min-w-0 truncate text-body-ui text-default hover:underline">
                {member.name}
              </Link>
              <button
                type="button"
                className="shrink-0 rounded-medium px-2 py-0.5 text-body-small text-muted hover:bg-muted disabled:opacity-50"
                onClick={() => void changeMembership(member.id, false)}
                disabled={busy || memberBusy}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Add automation to group"
          className="w-48 max-w-full rounded-medium border border-default bg-default px-2 py-1 text-body-small text-default"
          value={selectedId}
          onChange={(event) => setSelectedId(event.target.value)}
          disabled={busy || memberBusy || candidates.length === 0}
        >
          <option value="">{candidates.length === 0 ? 'All automations are in this group' : 'Add existing automation...'}</option>
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-muted disabled:opacity-50"
          onClick={() => selectedId && void changeMembership(selectedId, true)}
          disabled={busy || memberBusy || !selectedId}
        >
          Add automation to group
        </button>
      </div>
      {memberError ? <p className="text-body-small text-danger">{memberError}</p> : null}
    </div>
  );
}

function WorkflowsGalleryContent() {
  const localWorkflows = useWorkflowDomain((state) => state.workflows);
  const runs = useWorkflowDomain((state) => state.runs);
  const groups = useWorkflowDomain((state) => state.groups);
  const localLoading = useWorkflowDomain((state) => state.isLoading);
  const localError = useWorkflowDomain((state) => state.loadError);
  const groupError = useWorkflowDomain((state) => state.groupError);

  const cloudWorkflows = useCloudStore((state) => state.workflows);
  const cloudLoading = useCloudStore((state) => state.loading);
  const cloudError = useCloudStore((state) => state.error);
  const cloudStatus = useCloudStore((state) => state.status);

  const [searchParams, setSearchParams] = useSearchParams();
  const initialSource = searchParams.get('source');
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>(
    initialSource === 'local' || initialSource === 'cloud' ? initialSource : 'all',
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dialog, setDialog] = useState<DialogState>({ open: false });
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [cloudFormOpen, setCloudFormOpen] = useState(false);
  const [cloudName, setCloudName] = useState('');
  const [cloudRepository, setCloudRepository] = useState('');
  const [cloudPrompt, setCloudPrompt] = useState('');
  const [creatingCloud, setCreatingCloud] = useState(false);

  const createCloudAutomation = async () => {
    const name = cloudName.trim();
    const match = /^([^/\s]+)\/([^/\s]+)$/.exec(cloudRepository.trim());
    const prompt = cloudPrompt.trim();
    if (!name || !match || !prompt || creatingCloud) return;
    setCreatingCloud(true);
    setActionError(null);
    try {
      await createCloudWorkflow({
        name,
        prompt,
        repository: { owner: match[1], name: match[2] },
      });
      setCloudName('');
      setCloudRepository('');
      setCloudPrompt('');
      setCloudFormOpen(false);
      await loadCloudWorkflows();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingCloud(false);
    }
  };

  useEffect(() => {
    void refreshWorkflowDomain();
  }, []);

  useEffect(() => {
    if (cloudStatus === 'unknown') void refreshStatus();
  }, [cloudStatus]);

  useEffect(() => {
    if (cloudStatus === 'signed_in') void loadCloudWorkflows();
  }, [cloudStatus]);

  const markBusy = (id: string, busy: boolean) => {
    setBusyIds((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const withAction = async (id: string, action: () => Promise<void>) => {
    markBusy(id, true);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      markBusy(id, false);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();

  const filteredLocal = useMemo(() => {
    if (sourceFilter === 'cloud') return [];
    return localWorkflows.filter((workflow) => {
      if (!matchesStatus(workflow.disabled, statusFilter)) return false;
      if (!normalizedQuery) return true;
      return [workflow.name, workflow.description ?? '', workflow.prompt].some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [localWorkflows, normalizedQuery, sourceFilter, statusFilter]);

  const filteredCloud = useMemo(() => {
    if (sourceFilter === 'local') return [];
    return cloudWorkflows.filter((workflow) => {
      if (!matchesStatus(workflow.disabled, statusFilter)) return false;
      if (!normalizedQuery) return true;
      return [workflow.name, workflow.description ?? '', workflow.prompt].some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [cloudWorkflows, normalizedQuery, sourceFilter, statusFilter]);

  const filtersActive = query.trim().length > 0 || sourceFilter !== 'all' || statusFilter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setSourceFilter('all');
    setStatusFilter('all');
    if (searchParams.toString()) setSearchParams({}, { replace: true });
  };

  const refreshAll = async () => {
    await Promise.all([
      refreshWorkflowDomain(),
      cloudStatus === 'signed_in' ? loadCloudWorkflows() : Promise.resolve(),
    ]);
  };

  const createGroupNow = async () => {
    if (!newGroupName.trim()) return;
    setCreatingGroup(true);
    setActionError(null);
    try {
      await createGroup(newGroupName.trim());
      setNewGroupName('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingGroup(false);
    }
  };

  const lastRunFor = (workflowId: string): WorkflowRun | undefined => runs[workflowId]?.[0];
  const showLocal = sourceFilter !== 'cloud';
  const showCloud = sourceFilter !== 'local';

  return (
    <div data-testid="workflow-gallery" className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-muted px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-title-medium font-semibold text-default">Automations</h1>
          <span className="text-body-small text-muted">Use agents to handle recurring work on a cadence you choose or triggered by events.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/templates" className="rounded-medium px-3 py-1.5 text-body-ui text-default hover:bg-muted">
            Templates
          </Link>
          <a href="#groups" className="rounded-medium px-3 py-1.5 text-body-ui text-default hover:bg-muted">
            Groups
          </a>
          <Link to="/dreaming/me/personal/latest" className="rounded-medium px-3 py-1.5 text-body-ui text-default hover:bg-muted">
            Dreaming
          </Link>
          <button
            type="button"
            data-new-automation-action=""
            className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-ui font-medium text-default"
            onClick={() => setDialog({ open: true })}
          >
            New automation
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-muted px-4 py-2">
        <input
          type="search"
          aria-label="Search automations"
          placeholder="Find an automation"
          className="w-56 max-w-full rounded-medium border border-default bg-default px-3 py-1.5 text-body-ui text-default"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Source"
          className="w-40 max-w-full rounded-medium border border-default bg-default px-2 py-1.5 text-body-ui text-default"
          value={sourceFilter}
          onChange={(event) => setSourceFilter(event.target.value as SourceFilter)}
        >
          <option value="all">All sources</option>
          <option value="local">Local</option>
          <option value="cloud">Cloud</option>
        </select>
        <select
          aria-label="Status"
          className="w-40 max-w-full rounded-medium border border-default bg-default px-2 py-1.5 text-body-ui text-default"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
        >
          <option value="all">All statuses</option>
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
        </select>
        {filtersActive ? (
          <button
            type="button"
            className="rounded-medium px-2 py-1.5 text-body-small text-default hover:bg-muted"
            onClick={clearFilters}
          >
            Clear filters
          </button>
        ) : null}
        <button
          type="button"
          className="ml-auto rounded-medium px-2 py-1.5 text-body-small text-muted hover:bg-muted"
          onClick={() => void refreshAll()}
        >
          Refresh automations
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {actionError ? <p className="text-body-small text-danger">{actionError}</p> : null}

        {showCloud ? (
          <section className="flex min-w-0 flex-col gap-1" data-testid="workflow-gallery-cloud">
            {cloudStatus === 'signed_out' || cloudStatus === 'error' ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-medium border border-muted p-3">
                <span className="min-w-0 flex-1 text-body-small text-muted">
                  Sign in to Cloud to view and run cloud automations alongside local automations.
                </span>
                <Link to="/sign-in" className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-small font-medium text-default">
                  Sign in
                </Link>
              </div>
            ) : cloudStatus === 'unknown' ? (
              <div className="flex min-h-24 items-center justify-center">
                <CloudLoading label="Checking your cloud connection…" />
              </div>
            ) : (
              <>
            <div className="flex items-center justify-between gap-2 px-2">
              <h2 className="text-body-small font-medium text-muted">Cloud</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-muted"
                  onClick={() => setCloudFormOpen((open) => !open)}
                  disabled={cloudStatus !== 'signed_in'}
                >
                  {cloudFormOpen ? 'Cancel new cloud automation' : 'New cloud automation'}
                </button>
                {cloudWorkflows.length > 0 ? (
                  <button
                    type="button"
                    className="rounded-medium px-2 py-1 text-body-small text-muted hover:bg-muted"
                    onClick={() => void loadCloudWorkflows()}
                  >
                    Refresh automations
                  </button>
                ) : null}
              </div>
            </div>
            {cloudFormOpen ? (
              <div className="flex min-w-0 flex-col gap-2 rounded-medium border border-muted p-3">
                <input
                  className="rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
                  placeholder="Automation name"
                  aria-label="Cloud automation name"
                  value={cloudName}
                  onChange={(event) => setCloudName(event.target.value)}
                  disabled={creatingCloud}
                />
                <input
                  className="rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
                  placeholder="Repository owner/name"
                  aria-label="Cloud automation repository"
                  value={cloudRepository}
                  onChange={(event) => setCloudRepository(event.target.value)}
                  disabled={creatingCloud}
                />
                <textarea
                  className="min-h-20 rounded-medium border border-default bg-default px-2 py-1.5 text-body-small text-default"
                  placeholder="Describe what this cloud automation should do."
                  aria-label="Cloud automation prompt"
                  value={cloudPrompt}
                  onChange={(event) => setCloudPrompt(event.target.value)}
                  disabled={creatingCloud}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-small font-medium text-default disabled:opacity-50"
                    onClick={() => void createCloudAutomation()}
                    disabled={creatingCloud || !cloudName.trim() || !cloudRepository.trim() || !cloudPrompt.trim()}
                  >
                    {creatingCloud ? 'Creating…' : 'Create cloud automation'}
                  </button>
                </div>
              </div>
            ) : null}
            {cloudError && cloudWorkflows.length > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-medium border border-muted p-3">
                <span className="min-w-0 break-words text-body-small text-danger">{cloudError}</span>
                <button type="button" className="rounded-medium border border-default px-2 py-1 text-body-small text-default" onClick={() => void loadCloudWorkflows()}>
                  Retry
                </button>
              </div>
            ) : null}
            {cloudLoading && cloudWorkflows.length === 0 ? (
              <div className="flex min-h-32 items-center justify-center">
                <CloudLoading label="Loading cloud automation" className="min-h-32" />
              </div>
            ) : cloudError && cloudWorkflows.length === 0 ? (
              <CloudError
                title="Couldn't load cloud automation"
                message={cloudError}
                onRetry={() => void loadCloudWorkflows()}
                retryLabel="Try again"
                className="min-h-32"
              />
            ) : filteredCloud.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-1">
                {filteredCloud.map((workflow) => (
                  <CloudWorkflowRow
                    key={workflow.id}
                    workflow={workflow}
                    busy={busyIds.has(`cloud:${workflow.id}`)}
                    onRun={() =>
                      void withAction(`cloud:${workflow.id}`, async () => {
                        await startWorkflowRun({ workflowId: workflow.id });
                      })
                    }
                    onToggle={() =>
                      void withAction(`cloud:${workflow.id}`, async () => {
                        await updateCloudWorkflow(workflow.id, { disabled: !workflow.disabled });
                        await loadCloudWorkflows();
                      })
                    }
                    onDelete={() =>
                      void withAction(`cloud:${workflow.id}`, async () => {
                        await deleteCloudWorkflow(workflow.id);
                        await loadCloudWorkflows();
                      })
                    }
                  />
                ))}
              </div>
            ) : cloudWorkflows.length > 0 ? (
              <CloudEmptyState
                title="No automations found"
                description="Try a different search or adjust your filters."
                className="min-h-32"
              />
            ) : (
              <CloudEmptyState
                title="No automations to show."
                description="Use agents to handle recurring work on a cadence you choose or triggered by events."
                className="min-h-32"
              />
            )}
              </>
            )}
          </section>
        ) : null}

        {showLocal ? (
          <section className="flex min-w-0 flex-col gap-1">
            <h2 className="px-2 text-body-small font-medium text-muted">Local</h2>
            {localError ? (
              <div className="flex items-center justify-between gap-3 rounded-medium border border-muted p-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-default">Couldn&apos;t load automations</span>
                  <span className="text-body-small text-muted">Something went wrong loading your automations. Check your connection and try again.</span>
                </div>
                <button type="button" className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default" onClick={() => void loadWorkflows()}>
                  Try again
                </button>
              </div>
            ) : null}
            {localLoading && localWorkflows.length === 0 ? (
              <div className="flex min-h-32 items-center justify-center text-body-ui text-muted">Loading automations...</div>
            ) : !localError && filteredLocal.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-1">
                {filteredLocal.map((workflow) => (
                  <LocalWorkflowRow
                    key={workflow.id}
                    workflow={workflow}
                    lastRun={lastRunFor(workflow.id)}
                    busy={busyIds.has(workflow.id)}
                    onEdit={() => setDialog({ open: true, editing: workflow })}
                    onRun={() =>
                      void withAction(workflow.id, async () => {
                        await runWorkflow(workflow.id);
                      })
                    }
                    onToggle={() =>
                      void withAction(workflow.id, async () => {
                        await toggleWorkflowEnabled(workflow.id);
                      })
                    }
                    onDelete={() =>
                      void withAction(workflow.id, async () => {
                        await removeWorkflow(workflow.id);
                      })
                    }
                  />
                ))}
              </div>
            ) : !localError && localWorkflows.length > 0 ? (
              <div className="flex min-h-32 flex-col items-center justify-center gap-2 text-center">
                <span className="font-medium text-default">No automations found</span>
                <span className="text-body-small text-muted">Try a different search or adjust your filters.</span>
                {filtersActive ? (
                  <button
                    type="button"
                    className="rounded-medium px-3 py-1.5 text-body-ui text-default hover:bg-muted"
                    onClick={clearFilters}
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : !localError ? (
              <div className="flex min-h-32 flex-col items-center justify-center gap-2 text-center">
                <span className="font-medium text-default">No automations to show.</span>
                <span className="text-body-small text-muted">Set up automations to do this group&apos;s work.</span>
                <button
                  type="button"
                  className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-ui font-medium text-default"
                  onClick={() => setDialog({ open: true })}
                >
                  Set up automations
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        <section id="groups" className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-body-ui font-semibold text-default">Groups</h2>
            <span className="text-body-small text-muted">Related automations that can share context and build on each other&apos;s work.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="w-48 max-w-full rounded-medium border border-default bg-default px-3 py-1.5 text-body-ui text-default"
              placeholder="Name"
              aria-label="Group name"
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.target.value)}
              disabled={creatingGroup}
            />
            <button
              type="button"
              className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted disabled:opacity-50"
              onClick={() => void createGroupNow()}
              disabled={creatingGroup || !newGroupName.trim()}
            >
              Create group
            </button>
          </div>
          {groupError ? (
            <p className="text-body-small text-danger">{groupError}</p>
          ) : groups.length === 0 ? (
            <p data-testid="automation-group-empty-state" className="text-body-small text-muted">
              No automations found. Set up groups to do this group&apos;s work.
            </p>
          ) : (
            <div className="flex min-w-0 flex-col gap-2">
              {groups.map((group) => (
                <GroupSummary
                  key={group.id}
                  group={group}
                  workflows={localWorkflows}
                  busy={busyIds.has(`group:${group.id}`)}
                  onDelete={() =>
                    void withAction(`group:${group.id}`, async () => {
                      await removeGroup(group.id);
                    })
                  }
                  onMembership={(automationId, attached) => changeGroupMembership(automationId, group.id, attached)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <WorkflowDialog open={dialog.open} editing={dialog.editing} onClose={() => setDialog({ open: false })} />
    </div>
  );
}

export default function WorkflowsPage() {
  const params = useParams<{ workflowId?: string; runId?: string; groupId?: string }>();
  const location = useLocation();
  const segments = location.pathname.split('/').filter(Boolean);

  if (params.workflowId) {
    return <WorkflowRunView workflowId={params.workflowId} runId={params.runId} />;
  }

  if (segments[1] === 'groups' && segments.length < 4) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="text-body-large font-semibold text-default">The group link is incomplete.</span>
      </div>
    );
  }

  return <WorkflowsGalleryContent />;
}
