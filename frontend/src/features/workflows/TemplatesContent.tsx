import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { wsInvoke } from '@/protocol/client';
import type { ProjectTemplate } from '@shared/domain/workflows';
import { WorkflowDialog, type WorkflowPreset } from './WorkflowDialog';
import { getProjectTemplates } from './workflowApi';

interface AutomationTemplate {
  id: string;
  source: 'builtin' | 'saved';
  title: string;
  description: string;
  icon?: string;
  color?: string;
  values: WorkflowPreset;
}

const BUILTIN_AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'builtin:issue-triage',
    source: 'builtin',
    title: 'Issue triage',
    description: 'Review the latest GitHub issues and propose priorities and owners.',
    values: {
      name: 'Issue triage',
      prompt: 'Review the latest GitHub issues and propose priorities and owners.',
      interval: 'daily',
      schedule_hour: 9,
    },
  },
  {
    id: 'builtin:changelog-draft',
    source: 'builtin',
    title: 'Changelog draft',
    description: 'Summarize key merged PRs this week into a release-note draft.',
    values: {
      name: 'Changelog draft',
      prompt: 'Summarize key merged PRs this week into a release-note draft.',
      interval: 'weekly',
      schedule_day: 1,
      schedule_hour: 10,
    },
  },
  {
    id: 'builtin:repo-audit',
    source: 'builtin',
    title: 'Repo audit',
    description: 'Audit open PRs and identify blockers or risky changes.',
    values: {
      name: 'Repo audit',
      prompt: 'Audit open PRs and identify blockers or risky changes.',
      interval: 'manual',
    },
  },
  {
    id: 'builtin:telemetry-review',
    source: 'builtin',
    title: 'Telemetry review',
    description: 'Review a PR for user-facing changes and suggest required telemetry events and properties.',
    values: {
      name: 'Telemetry review',
      prompt:
        'Review the current PR diff for user-facing product changes. Identify whether telemetry is required for new or changed feature usage, feature states, settings enablement, staff/non-staff analysis, unique-user analysis, and user-visible failure states. If telemetry is needed, draft concrete event names, safe low-cardinality properties, restricted properties for sensitive diagnostics, and the frontend or backend owner for each event. If telemetry is not needed, explain why.',
      interval: 'manual',
    },
  },
  {
    id: 'builtin:performance-improvements',
    source: 'builtin',
    title: 'Performance improvements',
    description: 'Identify 10 performance improvements, then open a PR for the highest-impact, lowest-effort one.',
    values: {
      name: 'Performance improvements',
      prompt: 'Identify 10 performance improvements, then open a PR for the highest-impact, lowest-effort one.',
      interval: 'weekly',
      schedule_day: 3,
      schedule_hour: 9,
    },
  },
  {
    id: 'builtin:accessibility-audit',
    source: 'builtin',
    title: 'Accessibility audit',
    description: 'Review PRs merged yesterday and summarize any accessibility issues.',
    values: {
      name: 'Accessibility audit',
      prompt: 'Review PRs merged yesterday and summarize any accessibility issues.',
      interval: 'daily',
      schedule_hour: 8,
    },
  },
  {
    id: 'builtin:cost-tips',
    source: 'builtin',
    title: 'Cost tips',
    description: 'Get personalized tips to reduce token usage and cost.',
    values: {
      name: 'Cost tips',
      prompt: '/chronicle cost-tips',
      interval: 'weekly',
      schedule_day: 1,
      schedule_hour: 9,
    },
  },
];

const TRIGGER_LABELS: Record<WorkflowPreset['interval'], string> = {
  manual: 'Manual',
  hourly: 'Hourly',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  cron: 'CRON',
};

function savedTemplateToCard(template: ProjectTemplate): AutomationTemplate {
  const prompt = template.prompt?.trim() ?? '';
  return {
    id: `saved:${template.id}`,
    source: 'saved',
    title: template.name,
    description: template.description,
    icon: template.icon,
    color: template.color,
    values: {
      name: template.name,
      prompt,
      interval: 'manual',
    },
  };
}

function templatePayload(values: WorkflowPreset): Record<string, unknown> {
  return {
    name: values.name,
    prompt: values.prompt,
    interval: values.interval,
    schedule_day: values.schedule_day,
    schedule_hour: values.schedule_hour,
  };
}

export function TemplatesContent() {
  const [preset, setPreset] = useState<WorkflowPreset | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<ProjectTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTemplates = async () => {
    setLoading(true);
    setError(null);
    try {
      setSavedTemplates(await getProjectTemplates());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTemplates();
  }, []);

  const cards = useMemo(
    () => [...savedTemplates.map(savedTemplateToCard), ...BUILTIN_AUTOMATION_TEMPLATES],
    [savedTemplates],
  );

  const saveAsTemplate = async (template: AutomationTemplate) => {
    setBusyId(template.id);
    setError(null);
    try {
      await wsInvoke('save_project_template', {
        name: template.title,
        description: template.description,
        prompt: template.values.prompt,
        icon: template.icon,
        color: template.color,
      });
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const removeSavedTemplate = async (template: AutomationTemplate) => {
    if (!template.id.startsWith('saved:')) return;
    setBusyId(template.id);
    setError(null);
    try {
      await wsInvoke('delete_project_template', { id: template.id.slice('saved:'.length) });
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="contents">
      <header
        className="flex h-11 shrink-0 items-center gap-1 border-b border-muted px-3 text-body-ui"
        data-tauri-drag-region=""
      >
        <Link
          to="/workflows"
          className="shrink-0 text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
        >
          Automations
        </Link>
        <span aria-hidden="true" className="shrink-0 text-muted">
          /
        </span>
        <span aria-current="page" className="min-w-0 truncate font-medium text-default">
          Templates
        </span>
        <button
          type="button"
          className="ml-auto rounded-medium border border-default px-2 py-1 text-body-small text-default hover:bg-muted disabled:opacity-50"
          onClick={() => void loadTemplates()}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh templates'}
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 p-6">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-medium border border-muted p-3 text-body-small text-danger">
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                className="rounded-medium border border-default px-2 py-1 text-default hover:bg-muted"
                onClick={() => void loadTemplates()}
              >
                Retry
              </button>
            </div>
          ) : null}
          {savedTemplates.length > 0 ? (
            <section className="flex min-w-0 flex-col gap-2">
              <h2 className="text-body-ui font-semibold text-default">Saved templates</h2>
              <span className="text-body-small text-muted">Templates stored on this computer.</span>
            </section>
          ) : null}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {cards.map((template) => (
              <div
                key={template.id}
                className="border-overlay border-overlay-default relative flex w-full min-w-0 flex-col gap-2 rounded-large bg-default p-3"
              >
                <button
                  type="button"
                  data-testid="gallery-card"
                  onClick={() => {
                    setPreset(template.values);
                    setDialogOpen(true);
                  }}
                  className="flex w-full min-w-0 flex-col gap-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-default"
                >
                  <div className="flex w-full items-start gap-2">
                    <span className="min-w-0 flex-1 truncate text-body-ui font-medium text-default">{template.title}</span>
                    <span className="shrink-0 text-body-small text-muted">{TRIGGER_LABELS[template.values.interval]}</span>
                  </div>
                  <div className="text-body-ui text-muted">
                    <p className="line-clamp-2 break-words">{template.description}</p>
                  </div>
                </button>
                <div className="flex items-center justify-between gap-2 text-body-small">
                  <span className="text-muted">{template.source === 'saved' ? 'Saved' : 'Built-in'}</span>
                  <div className="flex items-center gap-1">
                    {template.source === 'builtin' ? (
                      <button
                        type="button"
                        className="rounded-medium border border-default px-2 py-0.5 text-caption text-default hover:bg-muted disabled:opacity-50"
                        onClick={() => void saveAsTemplate(template)}
                        disabled={busyId === template.id}
                      >
                        {busyId === template.id ? 'Saving…' : 'Save as template'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="rounded-medium border border-default px-2 py-0.5 text-caption text-danger hover:bg-muted disabled:opacity-50"
                        onClick={() => void removeSavedTemplate(template)}
                        disabled={busyId === template.id}
                      >
                        Delete template
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <WorkflowDialog
        open={dialogOpen}
        preset={preset}
        onClose={() => {
          setDialogOpen(false);
          setPreset(null);
        }}
      />
    </div>
  );
}
