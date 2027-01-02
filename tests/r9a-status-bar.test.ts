import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MODEL_CATALOG_CHANGE_EVENTS,
  describeModelLabel,
  resolveModelOption,
  type ComposerModelLabelState,
} from '../frontend/src/features/composer/useComposerModels';
import type { ComposerModelOption } from '../frontend/src/features/composer/types';

const STATUS_BAR_PATH = fileURLToPath(new URL('../frontend/src/features/conversation/ConversationStatusBar.tsx', import.meta.url));
const CONVERSATION_INDEX_PATH = fileURLToPath(new URL('../frontend/src/features/conversation/index.ts', import.meta.url));
const USE_COMPOSER_MODELS_PATH = fileURLToPath(new URL('../frontend/src/features/composer/useComposerModels.ts', import.meta.url));

function readSource(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}

const MODELS: ComposerModelOption[] = [
  { id: 'deepseek-v4', label: 'DeepSeek V4.1 Flash', providerName: 'DeepSeek' },
  { id: 'gpt-5', label: 'GPT-5', isDefault: true },
];

function state(partial: Partial<ComposerModelLabelState> = {}): ComposerModelLabelState {
  return { models: [], defaultModelId: '', ...partial };
}

describe('useComposerModels pure helpers', () => {
  it('resolveModelOption matches exact model ids and ignores blank or unknown input', () => {
    expect(resolveModelOption(MODELS, 'deepseek-v4')?.label).toBe('DeepSeek V4.1 Flash');
    expect(resolveModelOption(MODELS, '  gpt-5  ')?.id).toBe('gpt-5');
    expect(resolveModelOption(MODELS, 'missing')).toBeNull();
    expect(resolveModelOption(MODELS, '')).toBeNull();
    expect(resolveModelOption(MODELS, null)).toBeNull();
    expect(resolveModelOption(MODELS, undefined)).toBeNull();
  });

  it('describeModelLabel covers loading, empty, selected, default and Auto states', () => {
    expect(describeModelLabel(state({ loading: true }), 'deepseek-v4')).toBe('Loading models…');
    expect(describeModelLabel(state({ loading: false }), 'deepseek-v4')).toBe('No models configured');
    expect(describeModelLabel(state({ models: MODELS, defaultModelId: 'gpt-5' }), 'deepseek-v4')).toBe(
      'DeepSeek V4.1 Flash',
    );
    expect(describeModelLabel(state({ models: MODELS, defaultModelId: 'gpt-5' }), 'missing')).toBe('GPT-5');
    expect(describeModelLabel(state({ models: MODELS, defaultModelId: '' }), 'missing')).toBe('Auto');
    expect(describeModelLabel(state({ models: [{ id: 'x', label: '   ' }], defaultModelId: 'x' }), undefined)).toBe('x');
  });

  it('registers the catalog refresh server events', () => {
    expect(MODEL_CATALOG_CHANGE_EVENTS.has('active_model_changed')).toBe(true);
    expect(MODEL_CATALOG_CHANGE_EVENTS.has('provider_upserted')).toBe(true);
    expect(MODEL_CATALOG_CHANGE_EVENTS.has('provider_deleted')).toBe(true);
    expect(MODEL_CATALOG_CHANGE_EVENTS.has('model_provider_upserted')).toBe(true);
    expect(MODEL_CATALOG_CHANGE_EVENTS.has('model_provider_deleted')).toBe(true);
  });
});

describe('useComposerModels hook compatibility', () => {
  const source = readSource(USE_COMPOSER_MODELS_PATH);

  it('keeps the existing exports and hook signature', () => {
    expect(source).toMatch(/export function normalizeModelOption\b/);
    expect(source).toMatch(/export function extractActiveModelId\b/);
    expect(source).toMatch(/export async function fetchComposerModels\b/);
    expect(source).toMatch(/export interface UseComposerModelsResult\b/);
    expect(source).toMatch(/export function useComposerModels\b/);
    expect(source).toMatch(/models\?: ComposerModelOption\[\]/);
    expect(source).toMatch(/sessionId\?: string/);
    expect(source).toMatch(/reload: \(\) => void/);
  });

  it('subscribes to server events and returns the unsubscribe cleanup', () => {
    expect(source).toMatch(/onServerEvent\(/);
    expect(source).toMatch(/MODEL_CATALOG_CHANGE_EVENTS\.has\(event\.type\)/);
    expect(source).toMatch(/return\s+onServerEvent\(|=>\s*\n?\s*onServerEvent\(/);
  });

  it('exports the new pure helpers', () => {
    expect(source).toMatch(/export function resolveModelOption\b/);
    expect(source).toMatch(/export function describeModelLabel\b/);
  });
});

describe('ConversationStatusBar contract', () => {
  const source = readSource(STATUS_BAR_PATH);

  it('accepts the round-9 props while remaining backward compatible', () => {
    for (const prop of [
      'status: ConversationStatus',
      'model?: string | null',
      'selectedModelId?: string',
      'sessionId?: string',
      'sessionTitle?: string',
      'mode?:',
      'modeLabel?: string',
      'running?: boolean',
      'elapsedMs?: number',
      'onSelectModel?: (modelId: string) => void',
      'onOpenModelSettings?: () => void',
      'onStop?: () => void',
      'onRetry?: () => void',
      'className?: string',
    ]) {
      expect(source).toContain(prop);
    }
  });

  it('renders the status dot, mode label, model button and context ring without a Stop button', () => {
    for (const testId of [
      'conversation-status-bar',
      'conversation-status-dot',
      'conversation-status-mode',
      'conversation-status-model-button',
      'conversation-status-model-menu',
      'status-context-ring',
      'status-context-popover',
    ]) {
      expect(source).toContain(`data-testid="${testId}"`);
    }
    expect(source).not.toContain('conversation-status-stop');
    expect(source).toContain('MODE_LABELS');
    expect(source).toContain('MODE_LABELS.interactive');
  });

  it('wires model selection through a menuitemradio menu with onSelectModel and settings fallback', () => {
    expect(source).toContain('role="menu"');
    expect(source).toContain('role="menuitemradio"');
    expect(source).toContain('aria-checked={checked}');
    expect(source).toContain('onSelectModel?.(modelId)');
    expect(source).toContain('Open Settings → Model providers');
    expect(source).toContain('onOpenModelSettings?.()');
    expect(source).toContain("'Loading models…'");
    expect(source).toContain("'No models configured'");
    expect(source).toContain('describeModelLabel(');
    expect(source).toContain('resolveModelOption(');
    expect(source).toContain('useComposerModels(');
  });

  it('reuses useContextUsage and UsageSummary for the context popover', () => {
    expect(source).toMatch(/import\s*\{[^}]*\buseContextUsage\b[^}]*\}\s*from\s*'@\/features\/composer\/ComposerContextMenu'/);
    expect(source).toMatch(/import UsageSummary\b/);
    expect(source).toContain('<UsageSummary');
    expect(source).toContain('Context usage unavailable');
    expect(source).toContain('Loading context usage…');
    expect(source).toContain('>Retry<');
    expect(source).toContain('status-context-retry');
    expect(source).toMatch(/context\.refresh\(\)/);
  });

  it('renders the context ring only with a sessionId and labels it with the used percentage', () => {
    expect(source).toContain('sessionId ? (');
    expect(source).toContain('aria-label={contextAriaLabel}');
    expect(source).toMatch(/contextPercentLabel\}\s*context used/);
    expect(source).toContain('role="dialog"');
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain("document.addEventListener('mousedown'");
    expect(source).toContain("document.removeEventListener('mousedown'");
  });

  it('never renders the raw session id or the legacy "/No model" text', () => {
    expect(source).not.toMatch(/\{sessionId\}/);
    expect(source).not.toContain('/No model');
    expect(source).not.toMatch(/['"`]No model['"`]/);
    expect(source).toContain('UUID_PATTERN');
  });

  it('is re-exported from the conversation barrel', () => {
    const barrel = readSource(CONVERSATION_INDEX_PATH);
    expect(barrel).toMatch(/ConversationStatusBar/);
    expect(barrel).toMatch(/formatElapsedMs/);
    expect(barrel).toMatch(/ConversationStatusBarProps/);
  });
});
