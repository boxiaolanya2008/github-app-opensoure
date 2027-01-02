import { useState, type FormEvent } from 'react';
import {
  CONNECTOR_TRANSPORTS,
  CONNECTOR_TRANSPORT_DESCRIPTIONS,
  CONNECTOR_TRANSPORT_LABELS,
  type ConnectorConfig,
  type ConnectorTransport,
  type ExtensionItem,
} from '@shared/domain/extensions';
import { Modal } from './Modal';

interface ConnectorDialogProps {
  item: ExtensionItem | null;
  onSubmit: (params: { id?: string; name: string; config: ConnectorConfig }) => Promise<string | null>;
  onClose: () => void;
}

function parseHeaders(raw: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const index = line.indexOf('=');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (key) entries[key] = value;
  }
  return entries;
}

function formatHeaders(values: Record<string, string> | undefined): string {
  if (!values) return '';
  return Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

const INVALID_URL = 'Enter a public HTTPS connector URL without credentials or a fragment.';

function validateUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return INVALID_URL;
  try {
    const parsed = new URL(trimmed);
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
    const allowed = (parsed.protocol === 'https:' && parsed.hostname) || (parsed.protocol === 'http:' && local);
    if (allowed && !parsed.username && !parsed.password && !parsed.hash) return null;
  } catch {
    return INVALID_URL;
  }
  return INVALID_URL;
}

export function ConnectorDialog({ item, onSubmit, onClose }: ConnectorDialogProps) {
  const existing = item?.connector?.config;
  const [name, setName] = useState(item?.name ?? '');
  const [transport, setTransport] = useState<ConnectorTransport>(existing?.transport ?? 'http');
  const [url, setUrl] = useState(existing?.url ?? '');
  const [headers, setHeaders] = useState(formatHeaders(existing?.headers));
  const [timeout, setTimeoutValue] = useState(existing?.timeout ? String(existing.timeout) : '');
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
    const urlError = validateUrl(url);
    if (urlError) {
      setFormError(`Error: ${urlError}`);
      return;
    }
    const config: ConnectorConfig = { transport, url: url.trim() };
    const headerEntries = parseHeaders(headers);
    if (Object.keys(headerEntries).length > 0) config.headers = headerEntries;
    const parsedTimeout = Number(timeout);
    if (timeout.trim() && Number.isFinite(parsedTimeout) && parsedTimeout > 0) config.timeout = parsedTimeout;
    setSubmitting(true);
    const error = await onSubmit({ id: item?.id, name: trimmedName, config });
    setSubmitting(false);
    if (error) setFormError(error);
  };

  return (
    <Modal
      title={item ? 'Edit connector' : 'Add connector'}
      onClose={onClose}
      widthClassName="w-[min(560px,calc(100vw-2rem))]"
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
            form="connector-form"
            disabled={submitting}
            className="inline-flex h-8 items-center rounded-medium bg-button-primary-rest px-3 text-body-ui font-medium text-on-emphasis hover:bg-button-primary-hover disabled:opacity-60"
          >
            {submitting ? 'Saving…' : item ? 'Save' : 'Add connector'}
          </button>
        </>
      }
    >
      <form id="connector-form" className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="connector-name" className="text-body-ui font-semibold text-default">
            Name
          </label>
          <input
            id="connector-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-required="true"
            placeholder="My connector"
            className="h-8 w-full rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
          />
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-body-ui font-semibold text-default">Transport</legend>
          <div role="radiogroup" aria-label="Transport" className="flex flex-wrap gap-1">
            {CONNECTOR_TRANSPORTS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={transport === option}
                onClick={() => setTransport(option)}
                className={`inline-flex h-8 items-center rounded-medium border px-3 text-body-ui font-medium ${
                  transport === option
                    ? 'border-accent-emphasis bg-accent-muted text-default'
                    : 'border-default bg-button-default-rest text-default hover:bg-button-default-hover'
                }`}
              >
                {CONNECTOR_TRANSPORT_LABELS[option]}
              </button>
            ))}
          </div>
          <p className="text-caption text-muted">{CONNECTOR_TRANSPORT_DESCRIPTIONS[transport]}</p>
        </fieldset>

        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor="connector-url" className="text-body-ui font-semibold text-default">
            URL
          </label>
          <input
            id="connector-url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-required="true"
            aria-describedby="connector-url-hint"
            placeholder="https://api.example.com/connector/"
            className="h-8 w-full rounded-medium border border-default bg-default px-2.5 font-mono text-body-ui text-default"
          />
          <p id="connector-url-hint" className="text-caption text-muted">
            Enter a public HTTPS connector URL without credentials or a fragment.
          </p>
        </div>

        <details className="flex flex-col gap-4 pt-2">
          <summary className="flex w-full max-w-full cursor-pointer list-none items-center gap-1 rounded-small text-left text-body-ui font-semibold text-default focus-visible:outline-2 focus-visible:outline-focus-default">
            Advanced configuration
          </summary>
          <div className="flex flex-col gap-4 pt-4">
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor="connector-headers" className="text-body-ui font-semibold text-default">
                Headers
              </label>
              <textarea
                id="connector-headers"
                value={headers}
                onChange={(event) => setHeaders(event.target.value)}
                rows={3}
                placeholder="X-Example=value"
                aria-describedby="connector-headers-hint"
                className="w-full rounded-medium border border-default bg-default px-2.5 py-1.5 font-mono text-body-ui text-default"
              />
              <p id="connector-headers-hint" className="text-caption text-muted">
                One Header=value per line. Send additional headers with each request.
              </p>
            </div>
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor="connector-timeout" className="text-body-ui font-semibold text-default">
                Timeout
              </label>
              <input
                id="connector-timeout"
                type="number"
                min={1}
                value={timeout}
                onChange={(event) => setTimeoutValue(event.target.value)}
                placeholder="Seconds"
                className="h-8 w-40 rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
              />
            </div>
          </div>
        </details>

        {formError ? (
          <p role="alert" className="text-body-ui text-danger" data-selectable="true">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
