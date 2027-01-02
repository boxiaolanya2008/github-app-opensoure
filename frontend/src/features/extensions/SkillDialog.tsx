import { useState, type FormEvent } from 'react';
import type { ExtensionItem } from '@shared/domain/extensions';
import type { SkillPrefill } from '@/stores/extensionStore';
import { Modal } from './Modal';

interface SkillDialogProps {
  item: ExtensionItem | null;
  prefill?: SkillPrefill;
  onSubmit: (params: { id?: string; name: string; description: string; argumentHint?: string; body: string }) => Promise<string | null>;
  onClose: () => void;
}

export function SkillDialog({ item, prefill, onSubmit, onClose }: SkillDialogProps) {
  const existing = item?.skill;
  const [name, setName] = useState(item?.name ?? prefill?.name ?? '');
  const [description, setDescription] = useState(item?.description ?? prefill?.description ?? '');
  const [argumentHint, setArgumentHint] = useState(existing?.argumentHint ?? prefill?.argumentHint ?? '');
  const [body, setBody] = useState(existing?.body ?? prefill?.body ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Name is required.');
      return;
    }
    if (trimmedName.length > 100) {
      setFormError('Use a name with at most 100 characters.');
      return;
    }
    setSubmitting(true);
    const error = await onSubmit({
      id: item?.id,
      name: trimmedName,
      description: description.trim(),
      argumentHint: argumentHint.trim() || undefined,
      body,
    });
    setSubmitting(false);
    if (error) setFormError(error);
  };

  return (
    <Modal
      title={item ? 'Edit skill' : 'Add skill'}
      onClose={onClose}
      widthClassName="w-[min(600px,calc(100vw-2rem))]"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-medium border border-default bg-button-default-rest px-3 text-body-ui font-medium text-default hover:bg-button-default-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="skill-form"
            disabled={submitting}
            className="inline-flex h-8 items-center rounded-medium bg-button-primary-rest px-3 text-body-ui font-medium text-on-emphasis hover:bg-button-primary-hover disabled:opacity-60"
          >
            {submitting ? 'Saving…' : item ? 'Save' : 'Add skill'}
          </button>
        </>
      }
    >
      <form id="skill-form" className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <p className="text-body-small text-muted">
          {item ? `Stored at ${existing?.path ?? ''}` : 'Saved as a personal skill under ~/.copilot/skills/<name>/SKILL.md.'}
        </p>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="skill-name" className="text-body-ui font-semibold text-default">
            Name
          </label>
          <input
            id="skill-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-required="true"
            placeholder="My skill"
            className="h-8 w-full rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
          />
        </div>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="skill-description" className="text-body-ui font-semibold text-default">
            Description
          </label>
          <input
            id="skill-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            autoComplete="off"
            placeholder="What this skill does"
            className="h-8 w-full rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
          />
        </div>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="skill-argument-hint" className="text-body-ui font-semibold text-default">
            Argument hint
          </label>
          <input
            id="skill-argument-hint"
            value={argumentHint}
            onChange={(event) => setArgumentHint(event.target.value)}
            autoComplete="off"
            placeholder="Optional, for example [issue-number]"
            className="h-8 w-full rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
          />
        </div>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="skill-body" className="text-body-ui font-semibold text-default">
            Instructions
          </label>
          <textarea
            id="skill-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={8}
            placeholder="Markdown instructions for the agent"
            className="w-full rounded-medium border border-default bg-default px-2.5 py-1.5 font-mono text-body-ui text-default"
          />
        </div>
        {formError ? (
          <p role="alert" className="text-body-ui text-danger" data-selectable="true">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
