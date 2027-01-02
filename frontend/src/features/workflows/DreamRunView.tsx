import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  describeDreamRunStatus,
  describeDreamScope,
  dreamChangeKindLabel,
  repositoryFullName,
  type DreamMemoryChange,
  type DreamRun,
} from '@shared/domain/workflows';
import type { CloudStartDreamInput } from '@shared/domain/cloud';
import { CloudConnectionGate } from '@/features/cloud';
import { cloudStore, loadDreams, startDream, useCloudStore } from '@/stores/cloudStore';
import { cancelDreamRun } from './cloudActions';
import { PATHS } from '@/router/paths';
import { cx, timeAgo } from '@/lib/utils';

const DREAM_KIND_LABELS: Record<DreamRun['kind'], string> = {
  memory_curation: 'Memory curation',
  repository_customization: 'Repository customization',
  code_review_customization: 'Code review customization',
};

const DREAM_KINDS: DreamRun['kind'][] = ['memory_curation', 'repository_customization', 'code_review_customization'];

const DREAMING_DESCRIPTION =
  'Copilot dreaming learns from your work curating memories for your personal account and selected repositories.';

function dreamKindLabel(kind: DreamRun['kind']): string {
  return DREAM_KIND_LABELS[kind] ?? 'Dreaming run';
}

function dreamStatusClass(status: DreamRun['status']): string {
  switch (status) {
    case 'completed':
      return 'text-success';
    case 'running':
    case 'awaiting_result':
    case 'completed_with_warnings':
      return 'text-attention';
    case 'failed':
      return 'text-danger';
    default:
      return 'text-muted';
  }
}

function dreamOutcomeLabel(run: DreamRun): string | null {
  switch (run.outcome) {
    case 'proposed_changes':
      return 'Changes proposed';
    case 'no_changes':
      return 'No changes made';
    case 'no_pull_request':
      return 'This run finished without a pull request.';
    default:
      return null;
  }
}

function isInProgress(run: DreamRun): boolean {
  return run.status === 'running' || run.status === 'awaiting_result';
}

function runTitle(run: DreamRun): string {
  const label = run.label?.trim();
  return label ? label : dreamKindLabel(run.kind);
}

function runTimestamp(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return timeAgo(value);
}

function sortRuns(runs: DreamRun[]): DreamRun[] {
  return [...runs].sort((a, b) => {
    const diff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
    return Number.isFinite(diff) && diff !== 0 ? diff : b.id.localeCompare(a.id);
  });
}

interface ChangeRowProps {
  change: DreamMemoryChange;
}

function DreamChangeRow({ change }: ChangeRowProps) {
  const kindLabel = dreamChangeKindLabel(change.changeKind);
  const kindIcon = change.changeKind === 'added' ? '+' : change.changeKind === 'removed' ? '−' : '~';
  const kindClass =
    change.changeKind === 'added'
      ? 'text-success'
      : change.changeKind === 'removed'
        ? 'text-danger'
        : 'text-attention';
  const heading = change.title?.trim() || change.memoryId || 'Untitled memory';
  return (
    <li className="group/memory border-b border-muted last:border-b-0">
      <div className="flex min-h-9 items-center gap-2.5 py-1.5 pr-2 pl-3">
        <span aria-hidden="true" className={cx('inline-flex size-5 shrink-0 items-center justify-center font-mono', kindClass)}>
          {kindIcon}
        </span>
        <h3 data-memory-heading="" className="min-w-0 flex-1 text-body-medium leading-body-medium font-medium text-default [overflow-wrap:anywhere]">
          {heading}
          <span className="sr-only">{`, ${kindLabel}`}</span>
        </h3>
        <span className={cx('shrink-0 text-caption', kindClass)}>{kindLabel}</span>
      </div>
      {change.changeKind === 'updated' && change.previousText ? (
        <div className="border-t border-muted px-3 py-2">
          <p className="mb-1 text-caption text-muted">Previous text</p>
          <p className="whitespace-pre-wrap text-body-medium leading-body-medium text-default [overflow-wrap:anywhere]">
            <span className="bg-diffBlob-del" style={{ borderRadius: 2 }}>
              {change.previousText}
            </span>
          </p>
        </div>
      ) : null}
      {change.updatedText ? (
        <div className="border-t border-muted px-3 py-2">
          <p className="mb-1 text-caption text-muted">
            {change.changeKind === 'added' ? 'Added memory' : change.changeKind === 'updated' ? 'Updated text' : 'Memory text'}
          </p>
          <p className="whitespace-pre-wrap text-body-medium leading-body-medium text-default [overflow-wrap:anywhere]">
            {change.changeKind === 'added' ? (
              <span className="bg-diffBlob-add" style={{ borderRadius: 2 }}>
                {change.updatedText}
              </span>
            ) : (
              change.updatedText
            )}
          </p>
        </div>
      ) : null}
      {change.memoryId ? (
        <div className="border-t border-muted px-3 py-2 text-caption text-muted">
          Memory ID:{' '}
          <span className="font-mono" data-selectable="true">
            {change.memoryId}
          </span>
        </div>
      ) : null}
    </li>
  );
}

interface RunStage {
  label: string;
  detail?: string | null;
  state: 'done' | 'current' | 'failed' | 'pending';
}

function buildRunStages(run: DreamRun): RunStage[] {
  const stages: RunStage[] = [{ label: 'Started', detail: run.startedAt, state: 'done' }];
  if (isInProgress(run)) {
    stages.push({ label: describeDreamRunStatus(run.status), detail: null, state: 'current' });
  } else if (run.status === 'failed') {
    stages.push({ label: describeDreamRunStatus(run.status), detail: null, state: 'failed' });
  } else if (run.status === 'cancelled') {
    stages.push({ label: describeDreamRunStatus(run.status), detail: null, state: 'pending' });
  } else {
    stages.push({ label: describeDreamRunStatus(run.status), detail: null, state: 'done' });
  }
  stages.push({
    label: 'Finished',
    detail: run.finishedAt ?? null,
    state: run.finishedAt ? 'done' : isInProgress(run) ? 'pending' : 'pending',
  });
  return stages;
}

function stageDotClass(state: RunStage['state']): string {
  switch (state) {
    case 'done':
      return 'bg-success-emphasis';
    case 'current':
      return 'bg-attention-emphasis';
    case 'failed':
      return 'bg-danger-emphasis';
    default:
      return 'bg-neutral-emphasis';
  }
}

interface StartRunFormProps {
  scope: DreamRun['scope'];
  starting: boolean;
  startError: string | null;
  onStart: (input: CloudStartDreamInput) => void;
}

function StartRunForm({ scope, starting, startError, onStart }: StartRunFormProps) {
  const [kind, setKind] = useState<DreamRun['kind']>(
    scope === 'repository' ? 'repository_customization' : 'memory_curation',
  );
  const [label, setLabel] = useState('');

  useEffect(() => {
    setKind(scope === 'repository' ? 'repository_customization' : 'memory_curation');
  }, [scope]);

  return (
    <form
      className="flex flex-col gap-2 rounded-medium border border-muted bg-default p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const input: CloudStartDreamInput = { scope, kind };
        const trimmed = label.trim();
        if (trimmed) input.label = trimmed;
        onStart(input);
      }}
    >
      <h3 className="text-body-medium font-semibold text-default">Start a new run</h3>
      <label className="flex flex-col gap-1 text-body-small text-muted">
        Type
        <select
          aria-label="Dreaming run type"
          className="rounded-medium border border-muted bg-default px-2 py-1 text-body-small text-default"
          value={kind}
          onChange={(event) => setKind(event.target.value as DreamRun['kind'])}
          disabled={starting}
        >
          {DREAM_KINDS.map((item) => (
            <option key={item} value={item}>
              {dreamKindLabel(item)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-body-small text-muted">
        Label
        <input
          type="text"
          aria-label="Dreaming run label"
          className="rounded-medium border border-muted bg-default px-2 py-1 text-body-small text-default"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Optional run label"
          disabled={starting}
        />
      </label>
      {startError ? (
        <p role="alert" className="text-body-small text-danger">
          {startError}
        </p>
      ) : null}
      <button
        type="submit"
        className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted disabled:opacity-60"
        disabled={starting}
        aria-busy={starting || undefined}
      >
        {starting ? 'Starting...' : 'Start run'}
      </button>
    </form>
  );
}

interface RunListProps {
  runs: DreamRun[];
  selectedRunId: string | null;
  onSelect: (run: DreamRun) => void;
}

function RunTimelineList({ runs, selectedRunId, onSelect }: RunListProps) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-body-medium font-semibold text-default">Dreaming run timeline</h2>
      {runs.length === 0 ? (
        <p className="text-body-small text-muted">No dreaming activity yet.</p>
      ) : (
        <ul role="list" className="flex flex-col gap-1">
          {runs.map((run) => {
            const selected = run.id === selectedRunId;
            return (
              <li key={run.id}>
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onSelect(run)}
                  className={cx(
                    'flex w-full flex-col gap-0.5 rounded-medium border px-3 py-2 text-left hover:bg-muted',
                    selected ? 'border-default bg-muted' : 'border-transparent',
                  )}
                >
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-body-medium font-medium text-default">{runTitle(run)}</span>
                    <span className={cx('shrink-0 text-caption', dreamStatusClass(run.status))}>
                      {describeDreamRunStatus(run.status)}
                    </span>
                  </span>
                  <span className="min-w-0 truncate text-body-small text-muted">
                    {dreamKindLabel(run.kind)} · {describeDreamScope(run.scope)}
                  </span>
                  <span className="text-caption text-muted">{runTimestamp(run.startedAt)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RunDetail({ run, cancelling, onCancel }: { run: DreamRun; cancelling: boolean; onCancel: () => void }) {
  const outcomeLabel = dreamOutcomeLabel(run);
  const stages = buildRunStages(run);
  const changes = run.changes ?? [];
  const repository = repositoryFullName(run.repository);
  const hasPullRequest = Boolean(run.pullRequestUrl);

  return (
    <div
      data-testid="dream-run-content"
      className="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 p-6 @max-[32rem]:p-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-title-medium font-semibold text-default [overflow-wrap:anywhere]">{runTitle(run)}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-small text-muted">
              <span>{dreamKindLabel(run.kind)}</span>
              <span aria-hidden="true">·</span>
              <span>{describeDreamScope(run.scope)}</span>
              {repository ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{repository}</span>
                </>
              ) : null}
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-2">
            {run.status === 'running' || run.status === 'awaiting_result' ? (
              <button
                type="button"
                className="rounded-medium border border-default px-2.5 py-1 text-body-small text-danger hover:bg-muted disabled:opacity-60"
                onClick={onCancel}
                disabled={cancelling}
              >
                {cancelling ? 'Cancelling…' : 'Cancel run'}
              </button>
            ) : null}
            <span className={cx('shrink-0 rounded-full border border-muted px-2 py-0.5 text-body-small', dreamStatusClass(run.status))}>
              {describeDreamRunStatus(run.status)}
            </span>
          </span>
        </header>

        {isInProgress(run) ? (
          <p role="status" className="rounded-medium border border-muted px-3 py-2 text-body-medium text-default">
            This run is still in progress.
          </p>
        ) : null}

        {outcomeLabel || hasPullRequest ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-medium border border-muted px-3 py-2">
            <span className="text-body-medium font-medium text-default">{outcomeLabel ?? 'Run complete'}</span>
            {run.pullRequestUrl ? (
              <a
                href={run.pullRequestUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="text-body-small text-link hover:underline"
              >
                View pull request
              </a>
            ) : null}
          </div>
        ) : null}

        {run.summary ? (
          <p className="whitespace-pre-wrap text-body-medium text-default" data-selectable="true">
            <span className="font-medium">Run summary:</span> {run.summary}
          </p>
        ) : !isInProgress(run) && run.status !== 'failed' && !outcomeLabel ? (
          <p className="text-body-medium text-muted">No summary was reported for this run.</p>
        ) : null}

        <section aria-label="Dreaming run timeline" className="flex flex-col gap-2">
          <h2 className="text-body-medium font-semibold text-default">Dreaming run timeline</h2>
          <ol className="flex flex-col gap-2">
            {stages.map((stage, index) => (
              <li key={`${stage.label}-${index}`} className="flex items-start gap-2.5">
                <span aria-hidden="true" className={cx('mt-1.5 size-2 shrink-0 rounded-full', stageDotClass(stage.state))} />
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-2">
                  <span
                    className={cx(
                      'text-body-medium text-default',
                      stage.state === 'failed' && 'text-danger',
                      stage.state === 'pending' && 'text-muted',
                    )}
                  >
                    {stage.label}
                  </span>
                  <span className="text-caption text-muted">{runTimestamp(stage.detail)}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Memory changes" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-body-medium font-semibold text-default">Memory changes</h2>
            {changes.length > 0 ? (
              <span className="text-caption text-muted">{`${changes.length} memory changes loaded.`}</span>
            ) : null}
          </div>
          {changes.length === 0 ? (
            <p className="rounded-medium border border-muted px-3 py-4 text-body-medium text-muted">
              {run.outcome === 'no_changes'
                ? 'No changes made'
                : isInProgress(run)
                  ? 'No memory changes have been captured yet.'
                  : 'No captured memory changes.'}
            </p>
          ) : (
            <ul role="list" className="overflow-hidden rounded-medium border border-muted">
              {changes.map((change) => (
                <DreamChangeRow key={change.id} change={change} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function DreamRunContent() {
  const { accountId = 'me', scope: scopeParam = 'personal', runId = 'latest' } = useParams<{
    accountId: string;
    scope: string;
    runId: string;
  }>();
  const navigate = useNavigate();
  const scope: DreamRun['scope'] = scopeParam === 'repository' ? 'repository' : 'personal';

  const storedDreams = useCloudStore((state) => state.dreams);
  const loading = useCloudStore((state) => state.loading);
  const loadError = useCloudStore((state) => state.error);

  const [loaded, setLoaded] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    await loadDreams();
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const dreams: DreamRun[] = Array.isArray(storedDreams) ? storedDreams : [];

  const scopeRuns = useMemo(() => sortRuns(dreams.filter((run) => run.scope === scope)), [dreams, scope]);

  const isLatest = !runId || runId === 'latest';
  const selectedRun = useMemo(() => {
    if (isLatest) return scopeRuns[0];
    return scopeRuns.find((run) => run.id === runId);
  }, [isLatest, runId, scopeRuns]);

  useEffect(() => {
    if (isLatest && selectedRun) {
      navigate(PATHS.dreaming(accountId, scope, selectedRun.id), { replace: true });
    }
  }, [accountId, isLatest, navigate, scope, selectedRun]);

  const handleStart = useCallback(
    async (input: CloudStartDreamInput) => {
      setStarting(true);
      setStartError(null);
      const created = await startDream(input);
      setStarting(false);
      if (created && created.id) {
        setLoaded(true);
        navigate(PATHS.dreaming(accountId, scope, created.id));
        return;
      }
      setStartError(cloudStore.getState().error ?? 'Unable to start a dreaming run. Try again.');
      if (cloudStore.getState().error) void refresh();
    },
    [accountId, navigate, refresh, scope],
  );

  const scopeTabs = (
    <nav aria-label="Dreaming scope" className="flex items-center gap-1">
      {(['personal', 'repository'] as DreamRun['scope'][]).map((item) => (
        <Link
          key={item}
          to={PATHS.dreaming(accountId, item, 'latest')}
          aria-current={scope === item ? 'page' : undefined}
          className={cx(
            'rounded-medium px-2.5 py-1 text-body-small',
            scope === item ? 'bg-muted font-medium text-default' : 'text-muted hover:bg-muted hover:text-default',
          )}
        >
          {item === 'personal' ? 'Personal' : 'Repository'}
        </Link>
      ))}
    </nav>
  );

  let detail: JSX.Element;
  if (loading && !loaded) {
    detail = (
      <div className="flex flex-1 items-center justify-center p-6">
        <p className="text-body-medium text-muted">Loading dreaming run...</p>
      </div>
    );
  } else if (selectedRun) {
    const currentRun = selectedRun;
    detail = (
      <RunDetail
        run={currentRun}
        cancelling={cancellingId === currentRun.id}
        onCancel={() => {
          if (cancellingId) return;
          setCancellingId(currentRun.id);
          setActionError(null);
          void cancelDreamRun(currentRun.id)
            .then(() => refresh())
            .catch((err) => setActionError(err instanceof Error ? err.message : String(err)))
            .finally(() => setCancellingId(null));
        }}
      />
    );
  } else if (isLatest && scopeRuns.length === 0 && !loadError) {
    detail = (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-md flex-col items-center gap-2 text-center">
          <h2 className="text-title-small font-semibold text-default">No dreaming activity yet</h2>
          <p className="text-body-small text-muted">{DREAMING_DESCRIPTION}</p>
          <p className="text-body-small text-muted">
            When dreaming is on, recent runs for your account and for repositories you&apos;ve added appear here.
          </p>
        </div>
      </div>
    );
  } else {
    detail = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <h2 className="text-title-small font-semibold text-default">Dreaming run unavailable</h2>
        <p className="max-w-md text-body-small text-muted" data-selectable="true">
          This run is no longer in recent dreaming activity.
        </p>
        <button
          type="button"
          className="rounded-medium border border-default px-3 py-1.5 text-body-ui text-default hover:bg-muted"
          onClick={() => void refresh()}
        >
          Refresh
        </button>
      </div>
    );
  }

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-muted px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link
            to={PATHS.workflows}
            className="rounded-medium px-2 py-1 text-body-small text-default hover:bg-muted"
          >
            Back to Automations
          </Link>
          <span className="min-w-0 truncate text-body-medium font-semibold text-default">Dreaming</span>
          {scopeTabs}
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-muted px-2 py-0.5 text-caption text-muted">Managed by GitHub</span>
          <button
            type="button"
            className="rounded-medium border border-default px-2.5 py-1 text-body-small text-default hover:bg-muted disabled:opacity-60"
            onClick={() => void refresh()}
            disabled={loading}
            aria-busy={loading || undefined}
          >
            Refresh
          </button>
        </div>
      </header>

      {actionError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-muted px-4 py-2 text-body-small">
          <span className="min-w-0 flex-1 text-danger">{actionError}</span>
          <button
            type="button"
            className="rounded-medium border border-default px-2.5 py-1 text-body-small text-default hover:bg-muted"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-muted px-4 py-2 text-body-small"
        >
          <span className="min-w-0 flex-1 text-default">
            <span className="font-medium">Couldn&apos;t load dreaming activity.</span> Refresh to try again.
          </span>
          <button
            type="button"
            className="rounded-medium border border-default px-2.5 py-1 text-body-small text-default hover:bg-muted"
            onClick={() => void refresh()}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 @max-[48rem]:flex-col">
        <div className="flex w-72 shrink-0 flex-col gap-3 border-r border-muted p-4 @max-[48rem]:w-full @max-[48rem]:border-r-0 @max-[48rem]:border-b">
          <StartRunForm scope={scope} starting={starting} startError={startError} onStart={(input) => void handleStart(input)} />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <RunTimelineList
              runs={scopeRuns}
              selectedRunId={selectedRun?.id ?? null}
              onSelect={(run) => navigate(PATHS.dreaming(accountId, scope, run.id))}
            />
          </div>
        </div>
        {detail}
      </div>
    </div>
  );
}

export function DreamRunView() {
  return (
    <CloudConnectionGate>
      <DreamRunContent />
    </CloudConnectionGate>
  );
}
