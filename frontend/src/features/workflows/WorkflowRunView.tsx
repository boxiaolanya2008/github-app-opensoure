import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  describeWorkflowRunTrigger,
  describeWorkflowTriggerSummary,
  repositoryFullName,
  workflowRunStatusLabel,
  workflowRunStepStatusLabel,
  workflowStepKindLabel,
  type Workflow,
  type WorkflowRun,
  type WorkflowRunStep,
} from '@shared/domain/workflows';
import { cx, formatDate, timeAgo } from '@/lib/utils';
import { WorkflowDialog } from './WorkflowDialog';
import { loadRuns, removeRun, removeWorkflow, runWorkflow, stopRun, toggleWorkflowEnabled, useWorkflowDomain, loadWorkflows } from './workflowStore';

interface WorkflowRunViewProps {
  workflowId: string;
  runId?: string;
}

function statusTone(status: string): string {
  if (status === 'running' || status === 'pending' || status === 'queued') return 'text-attention';
  if (status === 'succeeded') return 'text-success';
  if (status === 'failed') return 'text-danger';
  return 'text-muted';
}

function StepCard({ step, index }: { step: WorkflowRunStep; index: number }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-medium border border-muted p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-body-ui font-medium text-default">
          {index + 1}. {step.title || workflowStepKindLabel(step.kind)}
        </span>
        <span className={cx('text-body-small font-medium', statusTone(step.status))}>{workflowRunStepStatusLabel(step.status)}</span>
        {step.exitCode !== null && step.exitCode !== undefined ? <span className="text-body-small text-muted">exit {step.exitCode}</span> : null}
      </div>
      {step.kind === 'run_command' && step.command ? (
        <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-medium bg-muted px-2 py-1.5 font-mono text-body-small text-default">
          $ {step.command}
        </pre>
      ) : null}
      {step.kind === 'prompt' && step.prompt ? <p className="whitespace-pre-wrap break-words text-body-small text-muted">{step.prompt}</p> : null}
      {step.output ? (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-medium bg-muted px-2 py-1.5 text-body-small text-default">{step.output}</pre>
      ) : null}
      {step.error ? <span className="whitespace-pre-wrap break-words text-body-small text-danger">{step.error}</span> : null}
      {step.logs.length > 0 ? (
        <details className="text-body-small text-muted">
          <summary className="cursor-pointer">Log ({step.logs.length})</summary>
          <ul className="mt-1 flex flex-col gap-0.5 font-mono">
            {step.logs.map((log, index) => (
              <li key={index} className={log.level === 'error' ? 'text-danger' : undefined}>
                {formatDate(log.timestamp)} {log.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function RunDetail({
  run,
  workflow,
  busy,
  onDeleteRun,
}: {
  run: WorkflowRun;
  workflow: Workflow;
  busy: boolean;
  onDeleteRun: () => void;
}) {
  const steps = run.steps ?? [];
  const isActive = run.status === 'running' || run.status === 'queued' || run.status === 'pending';
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cx('text-body-ui font-medium', statusTone(run.status))}>{workflowRunStatusLabel(run.status)}</span>
          <span className="text-body-small text-muted">{describeWorkflowRunTrigger(run.trigger)}</span>
          {run.startedAt ? <span className="text-body-small text-muted">{formatDate(run.startedAt)}</span> : null}
          {!isActive ? (
            <button
              type="button"
              className="ml-auto rounded-medium border border-default px-2 py-1 text-body-small text-danger hover:bg-muted disabled:opacity-50"
              onClick={onDeleteRun}
              disabled={busy}
            >
              Delete run
            </button>
          ) : null}
        </div>
        {run.summary ? <p className="whitespace-pre-wrap break-words text-body-ui text-default">{run.summary}</p> : null}
        {run.error ? (
          <div className="flex min-w-0 flex-col gap-2 rounded-medium border border-muted bg-muted px-3 py-2">
            <span className="whitespace-pre-wrap break-words text-body-small text-danger">{run.error}</span>
            <button
              type="button"
              className="w-fit rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-default"
              onClick={() => void navigator.clipboard?.writeText(run.error ?? '')}
            >
              Copy error
            </button>
          </div>
        ) : null}
        {steps.length > 0 ? (
          <section className="flex min-w-0 flex-col gap-2">
            <h2 className="text-body-ui font-semibold text-default">Steps</h2>
            <ol className="flex min-w-0 flex-col gap-2">
              {steps.map((step, index) => (
                <StepCard key={step.id} step={step} index={index} />
              ))}
            </ol>
          </section>
        ) : null}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-small">
          <dt className="text-muted">Trigger</dt>
          <dd className="text-default">{describeWorkflowRunTrigger(run.trigger)}</dd>
          <dt className="text-muted">Requested</dt>
          <dd className="text-default">{run.startedAt ? formatDate(run.startedAt) : 'Not recorded'}</dd>
          <dt className="text-muted">Started</dt>
          <dd className="text-default">{run.startedAt ? formatDate(run.startedAt) : 'Not recorded'}</dd>
          {run.finishedAt ? (
            <>
              <dt className="text-muted">Finished</dt>
              <dd className="text-default">{formatDate(run.finishedAt)}</dd>
            </>
          ) : null}
          {run.status === 'failed' ? (
            <>
              <dt className="text-muted">Blocked</dt>
              <dd className="text-default">{run.blockedActions ? `${run.blockedActions} blocked actions` : 'Not recorded'}</dd>
              <dt className="text-muted">Marked failed</dt>
              <dd className="text-default">{run.finishedAt ? formatDate(run.finishedAt) : 'Not recorded'}</dd>
            </>
          ) : null}
          <dt className="text-muted">Repository</dt>
          <dd className="text-default">{workflow.repository ? repositoryFullName(workflow.repository) : 'No repository'}</dd>
          <dt className="text-muted">Workspace</dt>
          <dd className="text-default">{run.workspaceId ?? workflow.workspaceId ?? 'No workspace'}</dd>
        </dl>
      </div>
    </div>
  );
}

export function WorkflowRunView({ workflowId, runId }: WorkflowRunViewProps) {
  const navigate = useNavigate();
  const workflows = useWorkflowDomain((s) => s.workflows);
  const runsByWorkflow = useWorkflowDomain((s) => s.runs);
  const runsError = useWorkflowDomain((s) => s.runsError);
  const isLoading = useWorkflowDomain((s) => s.isLoading);
  const hasLoaded = useWorkflowDomain((s) => s.hasLoaded);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingRuns, setLoadingRuns] = useState(false);

  const workflow = useMemo(() => workflows.find((item) => item.id === workflowId), [workflows, workflowId]);
  const runs = runsByWorkflow[workflowId] ?? [];
  const activeRun = runs.find((run) => run.id === runId) ?? runs[0];

  useEffect(() => {
    if (!hasLoaded) void loadWorkflows();
  }, [hasLoaded]);

  useEffect(() => {
    if (!workflowId) return;
    setLoadingRuns(true);
    void loadRuns(workflowId).finally(() => setLoadingRuns(false));
  }, [workflowId]);

  const withAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!hasLoaded && isLoading) {
    return <div className="flex h-full items-center justify-center text-body-ui text-muted">Loading automation…</div>;
  }

  if (!workflow) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="text-body-large font-semibold text-default">Automation not found</span>
        <span className="text-body-small text-muted">That automation wasn&apos;t found. Choose another automation from the list.</span>
        <Link to="/workflows" className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted">
          Back to automations
        </Link>
      </div>
    );
  }

  const isRunning = Boolean(activeRun && (activeRun.status === 'running' || activeRun.status === 'queued' || activeRun.status === 'pending'));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-muted px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link to="/workflows" className="text-body-small text-muted hover:underline">
            Automations
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="min-w-0 truncate text-title-medium font-semibold text-default">{workflow.name}</h1>
            <span className="shrink-0 rounded-full border border-muted px-2 py-0.5 text-body-small text-muted">
              {describeWorkflowTriggerSummary(workflow.triggers)}
            </span>
          </div>
          <span className="text-body-small text-muted">
            {workflow.repository ? repositoryFullName(workflow.repository) : 'No repository'}
            {workflow.disabled ? ' · Disabled' : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isRunning && activeRun ? (
            <button
              type="button"
              className="rounded-medium bg-button-danger-rest px-3 py-1.5 text-body-ui font-medium text-default"
              data-testid="scheduled-run-stop"
              onClick={() => void withAction(async () => { await stopRun(activeRun.id); })}
              disabled={busy}
            >
              Stop automation
            </button>
          ) : (
            <button
              type="button"
              className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-ui font-medium text-default disabled:opacity-50"
              onClick={() => void withAction(async () => { await runWorkflow(workflow.id); })}
              disabled={busy || workflow.disabled}
            >
              Run automation
            </button>
          )}
          <button type="button" className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted" data-testid="scheduled-task-edit" onClick={() => setDialogOpen(true)} disabled={busy}>
            Edit...
          </button>
          <button
            type="button"
            className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted"
            onClick={() => void withAction(() => toggleWorkflowEnabled(workflow.id))}
            disabled={busy}
          >
            {workflow.disabled ? 'Enable' : 'Disable'}
          </button>
          <button
            type="button"
            className="rounded-medium px-3 py-1.5 text-body-ui text-danger hover:bg-muted"
            onClick={() => void withAction(() => removeWorkflow(workflow.id).then(() => navigate('/workflows')))}
            disabled={busy}
          >
            Delete
          </button>
        </div>
      </header>

      {error ? (
        <div className="flex items-center justify-between gap-3 border-b border-muted px-4 py-2">
          <span className="text-body-small text-danger">{error}</span>
        </div>
      ) : null}
      {workflow.disabled ? (
        <div className="border-b border-muted px-4 py-2 text-body-small text-muted">Enable this automation before starting a run.</div>
      ) : null}
      {runsError ? (
        <div className="flex items-center justify-between gap-3 border-b border-muted px-4 py-2">
          <span className="text-body-small text-danger">{runsError}</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1" data-testid="workflow-run-canvas-split-container">
        <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-muted">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <h2 className="text-body-ui font-semibold text-default">Runs</h2>
            <button
              type="button"
              className="rounded-medium px-2 py-1 text-body-small text-muted hover:bg-muted"
              onClick={() => {
                setLoadingRuns(true);
                void loadRuns(workflowId).finally(() => setLoadingRuns(false));
              }}
            >
              Retry
            </button>
          </div>
          {loadingRuns && runs.length === 0 ? <p className="px-4 py-2 text-body-small text-muted">Loading runs…</p> : null}
          {!loadingRuns && runs.length === 0 ? (
            <div className="flex flex-col items-start gap-2 px-4 py-2">
              <p className="text-body-ui text-muted">This automation hasn&apos;t run yet</p>
              <p className="text-body-small text-muted">Start a run to see its output and conversation history here.</p>
              <button
                type="button"
                className="rounded-medium bg-button-primary-rest px-3 py-1.5 text-body-ui font-medium text-default disabled:opacity-50"
                onClick={() => void withAction(async () => { await runWorkflow(workflow.id); })}
                disabled={busy || workflow.disabled}
              >
                Run automation
              </button>
            </div>
          ) : (
            <ul className="flex min-w-0 flex-col gap-1 px-2 pb-2">
              {runs.map((run) => (
                <li key={run.id}>
                  <Link
                    to={`/workflows/${encodeURIComponent(workflow.id)}/runs/${encodeURIComponent(run.id)}`}
                    data-testid="workflow-run-row"
                    className={cx(
                      'flex min-w-0 flex-col gap-1 rounded-medium px-3 py-2 text-body-ui hover:bg-muted',
                      activeRun?.id === run.id ? 'bg-control-transparent-selected' : '',
                    )}
                  >
                    <span className={cx('text-body-small font-medium', statusTone(run.status))}>{workflowRunStatusLabel(run.status)}</span>
                    <span className="min-w-0 truncate text-body-small text-muted">
                      {describeWorkflowRunTrigger(run.trigger)} · {timeAgo(run.startedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {activeRun ? (
            <RunDetail
              run={activeRun}
              workflow={workflow}
              busy={busy}
              onDeleteRun={() =>
                void withAction(async () => {
                  await removeRun(activeRun.id, workflow.id);
                  navigate(`/workflows/${encodeURIComponent(workflow.id)}`, { replace: true });
                })
              }
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="text-body-large font-semibold text-default">This automation hasn&apos;t run yet</span>
              <span className="text-body-small text-muted">Start a run to see its output and conversation history here.</span>
            </div>
          )}
        </main>
      </div>

      <WorkflowDialog
        open={dialogOpen}
        editing={workflow}
        onClose={() => setDialogOpen(false)}
        onDeleted={() => navigate('/workflows')}
      />
    </div>
  );
}
