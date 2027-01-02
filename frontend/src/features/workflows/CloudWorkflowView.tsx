import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  describeWorkflowRunTrigger,
  repositoryFullName,
  workflowRunStatusLabel,
  type CloudWorkflow,
  type CloudWorkflowRun,
  type WorkflowRunStatus,
} from '@shared/domain/workflows';
import { CloudConnectionGate } from '@/features/cloud';
import { BreadcrumbItem, BreadcrumbSeparator, Breadcrumbs } from '@/features/navigation';
import { Button, Spinner } from '@/components/ui';
import { PlayIcon, RefreshCwIcon, WorkflowIcon } from '@/assets/icons';
import { cx, formatDate, timeAgo } from '@/lib/utils';
import { clearCloudError, loadWorkflows, startWorkflowRun, useCloudStore } from '@/stores/cloudStore';
import {
  cancelCloudWorkflowRun,
  deleteCloudWorkflow,
  deleteCloudWorkflowRun,
  updateCloudWorkflow,
} from './cloudActions';

const CLOUD_BILLING_HELP_URL = 'https://docs.github.com/en/billing/concepts/product-billing/github-actions';
const CLOUD_BILLING_ERROR_PATTERN = /recent account payments have failed|your spending limit needs to be increased/i;
const CLOUD_TERMINAL_STATUSES: ReadonlySet<WorkflowRunStatus> = new Set([
  'succeeded',
  'failed',
  'blocked',
  'completed_with_blocked_actions',
  'cancelled',
  'unavailable',
]);

interface CloudRunLogEntry {
  timestamp?: string | null;
  level?: string;
  message: string;
}

interface CloudRunStep {
  id?: string;
  title?: string;
  name?: string;
  status?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  output?: string;
  error?: string | null;
  logs?: CloudRunLogEntry[];
}

type CloudWorkflowRunRecord = CloudWorkflowRun & {
  steps?: CloudRunStep[];
  logs?: CloudRunLogEntry[];
  automationRevisionId?: string | null;
  lastUpdatedAt?: string | null;
};

interface TimelineStep {
  key: string;
  title: string;
  statusLabel?: string;
  tone: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  detail?: string;
  error?: string | null;
  output?: string;
  logs: CloudRunLogEntry[];
}

function statusToneClass(status: string): string {
  if (status === 'succeeded') return 'text-success';
  if (status === 'failed') return 'text-danger';
  if (status === 'running' || status === 'queued' || status === 'pending') return 'text-attention';
  if (status === 'blocked' || status === 'completed_with_blocked_actions') return 'text-attention';
  return 'text-muted';
}

function statusDotClass(tone: string): string {
  if (tone === 'text-success') return 'bg-success';
  if (tone === 'text-danger') return 'bg-danger';
  if (tone === 'text-attention') return 'bg-attention';
  return 'bg-muted';
}

function formatEventLabel(event: string): string {
  const normalized = event.trim().replace(/[_-]+/g, ' ');
  if (!normalized) return 'Event';
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function cloudTriggerLabels(workflow: CloudWorkflow): string[] {
  const triggers = Array.isArray(workflow.triggers) ? workflow.triggers : [];
  const labels = triggers
    .map((trigger) => {
      const explicit = trigger.label?.trim();
      if (explicit) return explicit;
      if (trigger.cron?.trim()) return 'Scheduled';
      if (trigger.event?.trim()) return formatEventLabel(trigger.event);
      return 'Manual';
    })
    .filter((label): label is string => Boolean(label));
  const unique = Array.from(new Set(labels));
  return unique.length > 0 ? unique : ['Manual'];
}

function runTimestamp(run: CloudWorkflowRun): number {
  const parsed = Date.parse(run.startedAt ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDuration(startedAt: string | null | undefined, finishedAt: string | null | undefined): string {
  const start = startedAt ? Date.parse(startedAt) : Number.NaN;
  if (!Number.isFinite(start)) return '';
  const end = finishedAt ? Date.parse(finishedAt) : Date.now();
  if (!Number.isFinite(end) || end < start) return '';
  const totalSeconds = Math.round((end - start) / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function runDisplayTimestamp(run: CloudWorkflowRun): string {
  return run.startedAt ?? '';
}

function needsBillingHelp(text: string | null | undefined): boolean {
  return Boolean(text && CLOUD_BILLING_ERROR_PATTERN.test(text));
}

function buildTimelineSteps(run: CloudWorkflowRunRecord): TimelineStep[] {
  if (Array.isArray(run.steps) && run.steps.length > 0) {
    return run.steps.map((step, index) => ({
      key: step.id ?? `${index}-${step.title ?? step.name ?? 'step'}`,
      title: step.title?.trim() || step.name?.trim() || `Step ${index + 1}`,
      statusLabel: step.status ? step.status.charAt(0).toUpperCase() + step.status.slice(1) : undefined,
      tone: step.status ? statusToneClass(step.status) : 'text-muted',
      startedAt: step.startedAt,
      finishedAt: step.finishedAt,
      output: step.output,
      error: step.error,
      logs: Array.isArray(step.logs) ? step.logs : [],
    }));
  }

  const steps: TimelineStep[] = [
    {
      key: 'requested',
      title: 'Requested',
      startedAt: run.startedAt,
      tone: 'text-muted',
      detail: run.startedAt ? formatDate(run.startedAt) : 'Not recorded',
      logs: [],
    },
  ];

  const isTerminal = CLOUD_TERMINAL_STATUSES.has(run.status);
  const statusDetail = isTerminal
    ? run.status === 'succeeded'
      ? 'Completed successfully'
      : run.status === 'failed'
        ? run.error ?? 'Run failed'
        : workflowRunStatusLabel(run.status)
    : 'Waiting for run events';
  steps.push({
    key: 'status',
    title: workflowRunStatusLabel(run.status),
    statusLabel: describeWorkflowRunTrigger(run.trigger),
    tone: statusToneClass(run.status),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    detail: statusDetail,
    logs: [],
  });

  if (run.finishedAt) {
    steps.push({
      key: 'finished',
      title: run.status === 'failed' ? 'Marked failed' : 'Finished',
      startedAt: run.finishedAt,
      tone: run.status === 'failed' ? 'text-danger' : 'text-muted',
      detail: formatDate(run.finishedAt),
      logs: [],
    });
  }

  return steps;
}

function collectRunLogs(run: CloudWorkflowRunRecord, steps: TimelineStep[]): CloudRunLogEntry[] {
  const runLogs = Array.isArray(run.logs) ? run.logs : [];
  if (runLogs.length > 0) return runLogs;
  return steps.flatMap((step) => step.logs);
}

function CloudWorkflowLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full min-h-0 items-center justify-center gap-2 text-body-ui text-muted">
      <Spinner size="small" srText={null} />
      <span>{label}</span>
    </div>
  );
}

function BillingHelpLink() {
  return (
    <p className="text-body-small">
      <a
        href={CLOUD_BILLING_HELP_URL}
        target="_blank"
        rel="noreferrer"
        className="text-link underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-default"
        aria-label="GitHub Actions billing help. Opens in a new browser tab."
      >
        GitHub Actions billing help
      </a>
    </p>
  );
}

function RunAttentionNotice({ run }: { run: CloudWorkflowRunRecord }) {
  const headingId = useId();
  const attention = run.attention ?? null;
  const executionError = run.error?.trim() || null;

  if (!attention && !executionError) return null;

  const attentionSummary = attention?.message?.trim() ?? '';
  const attentionFix = attention?.suggested_fix?.trim() ?? '';
  const showBilling =
    needsBillingHelp(attentionSummary) ||
    needsBillingHelp(attentionFix) ||
    (executionError ? needsBillingHelp(executionError) && executionError !== attentionSummary && executionError !== attentionFix : false);

  return (
    <>
      {attention ? (
        <div className="shrink-0 px-6 pt-4" data-selectable="true">
          <div
            className={cx(
              'rounded-medium border bg-muted px-3 py-2',
              attention.severity === 'critical' ? 'border-danger' : 'border-attention',
            )}
          >
            <section
              aria-labelledby={headingId}
              tabIndex={0}
              className="-m-1 flex max-h-66 flex-col gap-1 overflow-y-auto p-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
            >
              <strong id={headingId} className="text-body-ui font-semibold text-default">
                This automation needs attention
              </strong>
              {attentionSummary ? <p className="text-body-small text-default">{attention.message}</p> : null}
              {attentionFix ? <p className="whitespace-pre-wrap text-body-small text-default">Suggested fix: {attention.suggested_fix}</p> : null}
              <p className="text-body-small text-muted">
                {attention.severity === 'critical' ? 'Critical' : 'Warning'} · 1 failure
              </p>
              {showBilling ? <BillingHelpLink /> : null}
            </section>
          </div>
        </div>
      ) : null}
      {executionError && executionError !== attentionSummary && executionError !== attentionFix ? (
        <div className="shrink-0 px-6 pt-4" data-selectable="true">
          <div className="rounded-medium border border-danger bg-muted px-3 py-2">
            <div className="whitespace-pre-wrap text-body-small text-default">
              <strong className="block text-body-ui font-semibold text-default">Run failed</strong>
              <p>{run.error}</p>
              {!attention && showBilling ? <BillingHelpLink /> : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function RunTimer({ label, timerKey }: { label: string; timerKey: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center" data-timer-key={timerKey}>
      <div className="flex items-center gap-2 text-body-ui text-muted">
        <Spinner size="small" srText={null} />
        <span>{label}</span>
      </div>
    </div>
  );
}

function EmptyRunsState({
  workflowName,
  isLoading,
  runAvailable,
  onRunNow,
  onRefresh,
}: {
  workflowName: string;
  isLoading: boolean;
  runAvailable: boolean;
  onRunNow?: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="flex flex-col items-center text-center">
        <div className="mb-3 text-muted">
          <WorkflowIcon size={24} aria-hidden="true" />
        </div>
        <h2 className="text-title-small font-semibold text-default">This cloud automation hasn&apos;t run yet</h2>
        <p className="mt-1 max-w-md text-body-small text-muted">
          When {workflowName} runs on GitHub, its latest status will appear here.
        </p>
        <div className="mt-4 flex items-center gap-2">
          {runAvailable && onRunNow ? (
            <Button variant="primary" onClick={onRunNow} leadingVisual={<PlayIcon size={16} aria-hidden="true" />}>
              Run automation
            </Button>
          ) : null}
          <Button
            variant="default"
            onClick={onRefresh}
            disabled={isLoading}
            leadingVisual={isLoading ? <Spinner size="small" srText={null} /> : <RefreshCwIcon size={16} aria-hidden="true" />}
          >
            Refresh runs
          </Button>
        </div>
      </div>
    </div>
  );
}

function CloudWorkflowMissing({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="flex flex-col items-center text-center">
        <h1 className="text-title-small font-semibold text-default">Cloud automation not found</h1>
        <p className="mt-1 max-w-md text-body-small text-muted">
          This cloud automation may have been deleted or may not be available from one of your GitHub repositories.
        </p>
        <div className="mt-4">
          <Button variant="default" onClick={onBack}>
            Back to automations
          </Button>
        </div>
      </div>
    </div>
  );
}

function CloudWorkflowLoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="w-full max-w-xl px-6">
        <div className="rounded-medium border border-danger bg-muted px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-body-small text-default">Couldn&apos;t load cloud automation details: {error}</span>
            <Button variant="default" size="small" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RunsTimeline({
  workflowId,
  runs,
  selectedRunId,
}: {
  workflowId: string;
  runs: CloudWorkflowRun[];
  selectedRunId: string | null;
}) {
  return (
    <nav
      aria-label="Cloud automation run timeline"
      className="flex w-64 shrink-0 flex-col overflow-y-auto border-r border-muted"
    >
      <ul className="flex flex-col gap-1 p-2">
        {runs.map((run) => {
          const selected = run.id === selectedRunId;
          const duration = formatDuration(run.startedAt, run.finishedAt);
          const displayTime = timeAgo(run.startedAt);
          return (
            <li key={run.id}>
              <Link
                to={`/cloud/${encodeURIComponent(workflowId)}/${encodeURIComponent(run.id)}`}
                aria-current={selected ? 'page' : undefined}
                aria-label={`${workflowRunStatusLabel(run.status)} cloud run from ${formatDate(runDisplayTimestamp(run))}`}
                data-workflow-run-row={run.id}
                className={cx(
                  'flex min-w-0 flex-col gap-1 rounded-medium px-3 py-2 text-body-small',
                  selected ? 'bg-control-transparent-selected' : 'hover:bg-control-transparent-hover',
                )}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className={cx('font-medium', statusToneClass(run.status))}>{workflowRunStatusLabel(run.status)}</span>
                  <span className="text-caption text-muted">{displayTime || formatDate(run.startedAt)}</span>
                </span>
                <span className="text-caption text-default">
                  {run.id}
                  {duration ? ` · ${duration}` : ''}
                </span>
                <span className="text-caption text-muted">{formatDate(run.startedAt)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function RunDetail({
  workflow,
  run,
  busy,
  onCancelRun,
  onDeleteRun,
}: {
  workflow: CloudWorkflow;
  run: CloudWorkflowRunRecord;
  busy: boolean;
  onCancelRun: () => void;
  onDeleteRun: () => void;
}) {
  const steps = useMemo(() => buildTimelineSteps(run), [run]);
  const logs = useMemo(() => collectRunLogs(run, steps), [run, steps]);
  const isActive = !CLOUD_TERMINAL_STATUSES.has(run.status);
  const duration = formatDuration(run.startedAt, run.finishedAt);
  const revision = run.automationRevisionId?.trim() || workflow.currentRevisionId?.trim() || 'Unknown';
  const triggers = cloudTriggerLabels(workflow);
  const stepsHeadingId = useId();
  const logsHeadingId = useId();

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="cloud-workflow-run-canvas-split-container">
      <div className="flex min-w-0 flex-col gap-4 px-6 pt-4 pb-6">
        <h1 className="sr-only">{workflow.name}</h1>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cx(
              'inline-flex items-center rounded-full border border-muted px-2 py-0.5 text-body-small font-medium',
              statusToneClass(run.status),
            )}
          >
            {workflowRunStatusLabel(run.status)}
          </span>
          <span className="text-body-small text-muted">{describeWorkflowRunTrigger(run.trigger)}</span>
          <span className="text-body-small text-muted">{formatDate(run.startedAt)}</span>
          {duration ? <span className="text-body-small text-muted">{duration}</span> : null}
          <div className="ml-auto flex items-center gap-2">
            {isActive ? (
              <Button variant="default" size="small" onClick={onCancelRun} disabled={busy}>
                Cancel run
              </Button>
            ) : null}
            <Button variant="default" size="small" onClick={onDeleteRun} disabled={busy}>
              Delete run
            </Button>
          </div>
        </div>

        <p className="text-body-small text-muted" data-selectable="true">
          Cloud run · {run.id}
        </p>

        <section aria-label="Cloud automation details" className="flex min-w-0 flex-col gap-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-small">
            <dt className="text-muted">Automation</dt>
            <dd className="min-w-0 break-words text-default">{workflow.name}</dd>
            <dt className="text-muted">Repository</dt>
            <dd className="min-w-0 break-words text-default">{repositoryFullName(workflow.repository)}</dd>
            <dt className="text-muted">Triggers</dt>
            <dd className="min-w-0 break-words text-default">{triggers.join(', ')}</dd>
            <dt className="text-muted">Status</dt>
            <dd className="text-default">{workflow.disabled ? 'Disabled' : 'Enabled'}</dd>
            {workflow.branch ? (
              <>
                <dt className="text-muted">Branch</dt>
                <dd className="min-w-0 break-words text-default">{workflow.branch}</dd>
              </>
            ) : null}
            {workflow.model ? (
              <>
                <dt className="text-muted">Model</dt>
                <dd className="min-w-0 break-words text-default">{workflow.model}</dd>
              </>
            ) : null}
            <dt className="text-muted">Updated</dt>
            <dd className="text-default">{formatDate(workflow.updatedAt)}</dd>
          </dl>
        </section>

        {run.summary ? (
          <p className="whitespace-pre-wrap break-words text-body-ui text-default" data-selectable="true">
            {run.summary}
          </p>
        ) : null}

        <p className="text-body-small text-muted" data-selectable="true">
          Automation revision: {revision}
        </p>

        <section aria-labelledby={stepsHeadingId} className="flex min-w-0 flex-col gap-2">
          <h2 id={stepsHeadingId} className="text-body-ui font-semibold text-default">
            Run timeline
          </h2>
          <ol className="flex min-w-0 flex-col gap-0">
            {steps.map((step, index) => (
              <li key={step.key} className="relative flex min-w-0 gap-3 pb-4 last:pb-0">
                {index < steps.length - 1 ? (
                  <span className="absolute left-[3.5px] top-3 bottom-0 w-px bg-muted" aria-hidden="true" />
                ) : null}
                <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', statusDotClass(step.tone))} aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-ui font-medium text-default">{step.title}</span>
                    {step.statusLabel ? (
                      <span className={cx('text-body-small font-medium', step.tone)}>{step.statusLabel}</span>
                    ) : null}
                    {step.startedAt ? (
                      <span className="text-body-small text-muted">{formatDate(step.startedAt)}</span>
                    ) : null}
                  </div>
                  {step.detail ? (
                    <p
                      className={cx(
                        'whitespace-pre-wrap break-words text-body-small',
                        step.key === 'status' && run.status === 'failed' ? 'text-danger' : 'text-muted',
                      )}
                      data-selectable="true"
                    >
                      {step.detail}
                    </p>
                  ) : null}
                  {step.output ? (
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-medium border border-muted bg-muted px-2 py-1.5 font-mono text-body-small text-default">
                      {step.output}
                    </pre>
                  ) : null}
                  {step.error ? (
                    <p className="whitespace-pre-wrap break-words text-body-small text-danger" data-selectable="true">
                      {step.error}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby={logsHeadingId} className="flex min-w-0 flex-col gap-2">
          <h2 id={logsHeadingId} className="text-body-ui font-semibold text-default">
            Logs
          </h2>
          {logs.length > 0 ? (
            <ul className="flex max-h-96 min-w-0 flex-col gap-0.5 overflow-auto rounded-medium border border-muted bg-muted px-3 py-2 font-mono text-body-small">
              {logs.map((log, index) => (
                <li
                  key={`${log.timestamp ?? 'log'}-${index}`}
                  className={cx('whitespace-pre-wrap break-words', log.level === 'error' ? 'text-danger' : 'text-default')}
                >
                  {log.timestamp ? <span className="mr-2 text-muted">{formatDate(log.timestamp)}</span> : null}
                  {log.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-small text-muted">{isActive ? 'Waiting for run events' : 'No logs were recorded for this run.'}</p>
          )}
        </section>

        <section aria-label="Cloud run details" className="flex min-w-0 flex-col gap-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-small">
            <dt className="text-muted">Trigger</dt>
            <dd className="text-default">{describeWorkflowRunTrigger(run.trigger)}</dd>
            <dt className="text-muted">Requested</dt>
            <dd className="text-default">{run.startedAt ? formatDate(run.startedAt) : 'Not recorded'}</dd>
            <dt className="text-muted">Started</dt>
            <dd className="text-default">{run.startedAt ? formatDate(run.startedAt) : 'Not recorded'}</dd>
            <dt className="text-muted">Finished</dt>
            <dd className="text-default">{run.finishedAt ? formatDate(run.finishedAt) : 'Not recorded'}</dd>
            {run.status === 'failed' ? (
              <>
                <dt className="text-muted">Marked failed</dt>
                <dd className="text-default">{run.finishedAt ? formatDate(run.finishedAt) : 'Not recorded'}</dd>
              </>
            ) : null}
            <dt className="text-muted">Session</dt>
            <dd className="min-w-0 break-words text-default">{run.sessionId ?? 'No chat session for this run'}</dd>
            {run.runUrl ? (
              <>
                <dt className="text-muted">Run</dt>
                <dd className="min-w-0 break-words">
                  <a
                    href={run.runUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-default"
                  >
                    Open in GitHub
                  </a>
                </dd>
              </>
            ) : null}
          </dl>
        </section>
      </div>
    </div>
  );
}

function CloudWorkflowContent({ workflowId, runId }: { workflowId: string; runId?: string }) {
  const navigate = useNavigate();
  const status = useCloudStore((state) => state.status);
  const workflows = useCloudStore((state) => state.workflows);
  const runs = useCloudStore((state) => state.runs);
  const loading = useCloudStore((state) => state.loading);
  const storeError = useCloudStore((state) => state.error);
  const [loadAttempted, setLoadAttempted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);

  const withRunAction = useCallback(
    async (action: () => Promise<void>) => {
      setRunBusy(true);
      setActionError(null);
      try {
        await action();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
      } finally {
        setRunBusy(false);
      }
    },
    [],
  );

  const reload = useCallback(async () => {
    setActionError(null);
    clearCloudError();
    await loadWorkflows();
    setLoadAttempted(true);
  }, []);

  useEffect(() => {
    if (status !== 'signed_in') return;
    void reload();
  }, [status, reload]);

  const workflow = useMemo(() => workflows.find((item) => item.id === workflowId), [workflows, workflowId]);

  const workflowRuns = useMemo(() => {
    const list = (runs as CloudWorkflowRunRecord[]).filter((run) => run.workflowId === workflowId);
    return [...list].sort((left, right) => runTimestamp(right) - runTimestamp(left));
  }, [runs, workflowId]);

  const selectedRun = useMemo(() => {
    if (runId) {
      const match = workflowRuns.find((run) => run.id === runId);
      if (match) return match;
    }
    return workflowRuns[0] ?? null;
  }, [workflowRuns, runId]);

  const requestedRunMissing = Boolean(
    runId && loadAttempted && !loading && workflow && !workflowRuns.some((run) => run.id === runId),
  );

  const handleRunNow = useCallback(async () => {
    if (!workflow || starting || workflow.disabled) return;
    setStarting(true);
    setActionError(null);
    const created = await startWorkflowRun({ workflowId: workflow.id });
    setStarting(false);
    if (created) {
      navigate(`/cloud/${encodeURIComponent(workflow.id)}/${encodeURIComponent(created.id)}`);
      return;
    }
    setActionError("Couldn't start the cloud automation run. Check your connection and try again.");
  }, [navigate, starting, workflow]);

  if (!workflowId) {
    return <CloudWorkflowMissing onBack={() => navigate('/workflows')} />;
  }

  if (!workflow) {
    if (loading || !loadAttempted) return <CloudWorkflowLoading label="Loading cloud automation…" />;
    if (storeError) {
      return <CloudWorkflowLoadError error={storeError} onRetry={() => void reload()} />;
    }
    return <CloudWorkflowMissing onBack={() => navigate('/workflows')} />;
  }

  const lastRun = workflowRuns[0] ?? null;
  const lastRunUpdatedAt = lastRun ? lastRun.lastUpdatedAt ?? lastRun.updatedAt ?? lastRun.startedAt : null;
  const canRun = !workflow.disabled;
  const headerError = actionError ?? (storeError && loadAttempted ? storeError : null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="@container flex h-11 shrink-0 items-center justify-between gap-2 border-b border-muted pr-[var(--view-header-trailing-inset,12px)] pl-[var(--content-leading-inset)] [--view-header-trailing-inset:8px]">
        <div className="@container/breadcrumbs min-w-0 flex-1" data-tauri-drag-region="deep">
          <Breadcrumbs variant="view-header" className="w-fit max-w-full min-w-0">
            <BreadcrumbItem>
              <Link
                to="/cloud-projects"
                className="min-w-0 truncate text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
              >
                Cloud Projects
              </Link>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <Link
                to="/workflows"
                className="min-w-0 truncate text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
              >
                Automations
              </Link>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            {selectedRun ? (
              <>
                <BreadcrumbItem className="hidden @[12rem]/breadcrumbs:block">
                  <Link
                    to={`/cloud/${encodeURIComponent(workflow.id)}`}
                    className="block min-w-0 max-w-56 truncate text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                  >
                    {workflow.name}
                  </Link>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden @[12rem]/breadcrumbs:block" />
                <BreadcrumbItem>
                  <span aria-current="page" className="block truncate text-default">
                    Run
                  </span>
                </BreadcrumbItem>
              </>
            ) : (
              <BreadcrumbItem>
                <span aria-current="page" className="block truncate text-default">
                  {workflow.name}
                </span>
              </BreadcrumbItem>
            )}
          </Breadcrumbs>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {lastRun ? (
            <span className="hidden items-center gap-1 whitespace-nowrap text-body-small text-muted select-none @[44rem]:inline-flex">
              {workflowRunStatusLabel(lastRun.status)} · Updated {timeAgo(lastRunUpdatedAt) || formatDate(lastRunUpdatedAt)}
            </span>
          ) : null}
          {canRun ? (
            <Button
              variant="primary"
              size="small"
              data-testid="cloud-workflow-run-now"
              aria-label="Run automation"
              truncate
              disabled={starting}
              leadingVisual={starting ? <Spinner size="small" srText={null} /> : <PlayIcon size={14} aria-hidden="true" />}
              onClick={() => void handleRunNow()}
            >
              Run automation
            </Button>
          ) : null}
          <Button
            variant="default"
            size="small"
            disabled={runBusy}
            onClick={() =>
              void withRunAction(async () => {
                await updateCloudWorkflow(workflow.id, { disabled: !workflow.disabled });
                await reload();
              })
            }
          >
            {workflow.disabled ? 'Enable' : 'Disable'}
          </Button>
          <Button
            variant="default"
            size="small"
            disabled={runBusy}
            onClick={() => {
              if (typeof window !== 'undefined' && !window.confirm(`Delete automation "${workflow.name}"? This can't be undone.`)) return;
              void withRunAction(async () => {
                await deleteCloudWorkflow(workflow.id);
                navigate('/workflows?source=cloud');
              });
            }}
          >
            Delete
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {headerError ? (
          <div className="shrink-0 px-6 pt-4">
            <div className="rounded-medium border border-danger bg-muted px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-small text-default">
                  {actionError ?? `Couldn't load cloud automation details: ${headerError}`}
                </span>
                <Button variant="default" size="small" onClick={() => void reload()}>
                  Retry
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {requestedRunMissing ? (
          <div className="shrink-0 px-6 pt-4">
            <div className="rounded-medium border border-attention bg-muted px-3 py-2 text-body-small text-default">
              That automation run wasn&apos;t found. Showing this automation&apos;s available runs instead.
            </div>
          </div>
        ) : null}

        {selectedRun ? <RunAttentionNotice run={selectedRun} /> : null}

        {loading && workflowRuns.length === 0 ? (
          <RunTimer label="Loading cloud runs" timerKey={`cloud-run-loading-${workflow.id}`} />
        ) : selectedRun ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <RunsTimeline workflowId={workflow.id} runs={workflowRuns} selectedRunId={selectedRun.id} />
            <RunDetail
              workflow={workflow}
              run={selectedRun}
              busy={runBusy}
              onCancelRun={() =>
                void withRunAction(async () => {
                  await cancelCloudWorkflowRun(selectedRun.id);
                  await reload();
                })
              }
              onDeleteRun={() =>
                void withRunAction(async () => {
                  await deleteCloudWorkflowRun(selectedRun.id);
                  await reload();
                })
              }
            />
          </div>
        ) : (
          <EmptyRunsState
            workflowName={workflow.name}
            isLoading={loading}
            runAvailable={canRun}
            onRunNow={canRun ? () => void handleRunNow() : undefined}
            onRefresh={() => void reload()}
          />
        )}
      </div>
    </div>
  );
}

export function CloudWorkflowView() {
  const { workflowId, runId } = useParams<{ workflowId: string; runId?: string }>();
  return (
    <CloudConnectionGate>
      <CloudWorkflowContent workflowId={workflowId ?? ''} runId={runId} />
    </CloudConnectionGate>
  );
}
