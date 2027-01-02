import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentType,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  ComposerAttachment,
  ComposerAttachmentKind,
  ComposerMentionItem,
  ComposerMode,
  ComposerTriggerState,
  ComposerWorkspaceOption,
  MessageComposerProps,
} from './types';
import {
  ADD_CONTEXT_LABEL,
  ADD_MENU_FILES,
  ADD_MENU_FOLDER,
  ARTIFACTS_CHIP_LABEL,
  BACKGROUND_CHIP_LABEL,
  COMPOSER_CHIP_COUNT_CLASS,
  COMPOSER_CHIP_PILL_CLASS,
  COMPOSER_CHIP_SHELL_CLASS,
  DEFAULT_ENVIRONMENT_OPTIONS,
  HIDE_BACKGROUND_TASKS_LABEL,
  HINT_TEXT,
  LIBRARY_EMPTY,
  LIBRARY_ERROR,
  LIBRARY_LOADING,
  LIBRARY_RETRY,
  LIBRARY_TITLE,
  MODE_LABELS,
  SEND_LABEL,
  SHOW_ARTIFACT_FILES_LABEL,
  SHOW_BACKGROUND_TASKS_LABEL,
  STOP_LABEL,
  VOICE_BUTTON_LABEL,
  VOICE_BUTTON_TITLE,
  composerBoxToneClass,
  joinClassNames,
  mentionSectionTitle,
  resolveComposerPlaceholder,
  shouldShowComposerChip,
} from './composerStrings';
import { listWorkspaceDirectory, useWorkspaceStore } from '@/stores/workspaceStore';
import { filterSlashCommands } from './slashCommands';
import { applyTriggerSelection, filterMentionItems, findComposerTrigger } from './mentions';
import { attachmentsFromFileList, extractTransferFiles, hasFileTransfer } from './attachments';
import { ComposerMenu, ComposerMenuItem } from './ComposerMenu';
import { ComposerFooter } from './ComposerFooter';
import { ComposerModeMenu } from './ComposerModeMenu';
import { SlashCommandMenu, type SlashCommandOption } from './SlashCommandMenu';
import { useAutoGrow } from './useAutoGrow';
import { useComposerModels } from './useComposerModels';
import { useWorkspaceOptions } from './useWorkspaces';
import {
  WorkspaceSwitcherMenu,
  createNewSession,
  createSessionInWorkspace,
  loadWorkspacePickerApi,
} from './WorkspaceSwitcherMenu';
import {
  ArrowUpIcon,
  CheckIcon,
  CloseIcon,
  CommentIcon,
  FileIcon,
  FolderIcon,
  MicIcon,
  ModelChipIcon,
  MonitorIcon,
  PlusIcon,
  SlashIcon,
} from './composerIcons';

interface PopupItem {
  key: string;
  title: string;
  description: string;
  insertText: string;
  badge?: string;
}

type SlashCommandMeta = {
  action?: string;
  isSkill?: boolean;
  isClientCommand?: boolean;
  badge?: string;
};

function slashCommandBadge(entry: unknown): string | undefined {
  const meta = entry as SlashCommandMeta;
  if (meta.badge) return meta.badge;
  if (meta.isSkill) return 'Skill';
  if (meta.isClientCommand) return 'Command';
  if (meta.action && meta.action !== 'deterministic') return 'Prompt';
  return undefined;
}

const TRIGGER_ICON = { '/': SlashIcon, '@': FileIcon, '#': CommentIcon, '&': CommentIcon } as const;

export const COMPOSER_SURFACE_STYLE: CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--background-color-default, #ffffff) 78%, transparent)',
  backdropFilter: 'blur(var(--blur-xl, 24px)) saturate(150%)',
  WebkitBackdropFilter: 'blur(var(--blur-xl, 24px)) saturate(150%)',
};

interface PickedWorkspace {
  id: string;
  name: string;
  path: string;
}

interface WorkspacePickerDialogComponentProps {
  open: boolean;
  onClose: () => void;
  onSelect: (workspace: PickedWorkspace, path: string) => void;
  value?: string | null;
}

type WorkspacePickerDialogComponent = ComponentType<WorkspacePickerDialogComponentProps>;

const workspacePickerDialogModules = import.meta.glob<{ WorkspacePickerDialog?: WorkspacePickerDialogComponent }>(
  '/src/features/workspacePicker/index.{tsx,ts}',
);

function useWorkspacePickerDialogComponent(): WorkspacePickerDialogComponent | null {
  const [component, setComponent] = useState<WorkspacePickerDialogComponent | null>(null);
  useEffect(() => {
    let cancelled = false;
    const loaders = Object.values(workspacePickerDialogModules);
    if (loaders.length === 0) return;
    void Promise.all(loaders.map((loader) => loader().catch(() => null))).then((loaded) => {
      for (const mod of loaded) {
        const dialog = mod?.WorkspacePickerDialog;
        if (typeof dialog === 'function') {
          // Wrap in an updater so React does not treat the component function as a state reducer.
          if (!cancelled) setComponent(() => dialog);
          return;
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return component;
}

type MentionCandidate = ComposerMentionItem & { path?: string; parentPath?: string };

interface MentionItemsHookResult {
  items: MentionCandidate[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

interface MentionItemsModule {
  useMentionItems?: (options: {
    workspaceId?: string | null;
    kind?: 'file' | 'folder' | 'all';
    enabled?: boolean;
  }) => MentionItemsHookResult;
}

interface LibraryMenuComponentProps {
  open: boolean;
  items: MentionCandidate[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (item: MentionCandidate) => void;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  onReload?: () => void;
  resetKey?: string;
}

interface LibraryMenuModule {
  LibraryMenu?: ComponentType<LibraryMenuComponentProps>;
}

const mentionItemsModules = import.meta.glob<MentionItemsModule>('./useMentionItems.{ts,tsx}', { eager: true });
const libraryMenuModules = import.meta.glob<LibraryMenuModule>('./LibraryMenu.{ts,tsx}', { eager: true });
const sharedUseMentionItems = Object.values(mentionItemsModules)[0]?.useMentionItems ?? null;
const SharedLibraryMenu = Object.values(libraryMenuModules)[0]?.LibraryMenu ?? null;

const MENTION_MAX_DEPTH = 3;

// Fallback used until the shared useMentionItems hook (R9-B-05) is present in the tree.
function useFallbackMentionItems(options: {
  workspaceId?: string | null;
  kind?: 'file' | 'folder' | 'all';
  enabled: boolean;
}): MentionItemsHookResult {
  const activeWorkspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  const workspaceId = options.workspaceId === undefined ? activeWorkspaceId : options.workspaceId;
  const kind = options.kind ?? 'all';
  const [items, setItems] = useState<MentionCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!options.enabled || !workspaceId) {
      setItems([]);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const collected: MentionCandidate[] = [];
    const seen = new Set<string>();
    const walk = async (path: string, depth: number): Promise<void> => {
      const result = await listWorkspaceDirectory(workspaceId, path);
      for (const entry of result?.entries ?? []) {
        const relative = (entry.path || entry.name).replace(/\\/g, '/').replace(/^\/+/, '');
        const itemKind = entry.kind === 'directory' ? 'folder' : 'file';
        const id = `${itemKind}:${relative}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const slash = relative.lastIndexOf('/');
        collected.push({
          id,
          label: entry.name,
          description: relative,
          kind: itemKind,
          path: relative,
          parentPath: slash >= 0 ? relative.slice(0, slash) : '',
        });
        if (itemKind === 'folder' && depth + 1 < MENTION_MAX_DEPTH) await walk(relative, depth + 1);
      }
    };
    walk('', 0)
      .then(() => {
        if (cancelled) return;
        collected.sort((left, right) => {
          if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1;
          return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
        });
        setItems(collected);
        setLoading(false);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setItems([]);
        setError(loadError instanceof Error && loadError.message ? loadError.message : LIBRARY_ERROR);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [options.enabled, workspaceId, reloadToken]);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);
  const filtered = useMemo(
    () => (kind === 'all' ? items : items.filter((item) => item.kind === kind)),
    [items, kind],
  );
  return { items: filtered, loading, error, reload };
}

interface MessageComposerExtraProps {
  backgroundCount?: number;
  artifactCount?: number;
  onBackgroundClick?: () => void;
  onArtifactsClick?: () => void;
  onVoiceStart?: () => void;
  backgroundExpanded?: boolean;
}

function MenuNote({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  return (
    <div className={joinClassNames('px-2 py-1.5 text-body-small', tone === 'danger' ? 'text-danger' : 'text-muted')}>
      {children}
    </div>
  );
}

export function MessageComposer({
  onSend,
  disabled = false,
  models,
  sessionId,
  selectedModelId,
  onModelChange,
  onOpenSettings,
  initialValue = '',
  placeholder,
  surface = 'home',
  mode,
  onModeChange,
  autoFocus = false,
  busy = false,
  onStop,
  onSubmitCommand,
  mentionItems,
  environments,
  selectedEnvironmentId,
  onEnvironmentChange,
  workspaceId,
  onWorkspaceChange,
  workspacePicker,
  error = null,
  repositoryLabel = 'Chat',
  footerStart,
  minRows = 1,
  showFooter = true,
  className,
  hintText = HINT_TEXT,
  backgroundCount,
  artifactCount,
  onBackgroundClick,
  onArtifactsClick,
  onVoiceStart,
  backgroundExpanded = false,
}: MessageComposerProps & MessageComposerExtraProps) {
  const [value, setValue] = useState(initialValue);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [internalMode, setInternalMode] = useState<ComposerMode>('interactive');
  const activeMode = mode ?? internalMode;
  const modelCatalog = useComposerModels({ models, sessionId });
  const modelOptions = modelCatalog.models;
  const environmentOptions = environments ?? DEFAULT_ENVIRONMENT_OPTIONS;
  const [modelId, setModelId] = useState(() => selectedModelId ?? '');
  const [environmentId, setEnvironmentId] = useState(selectedEnvironmentId ?? environmentOptions[0]?.id ?? '');
  const [internalWorkspaceId, setInternalWorkspaceId] = useState<string | null>(workspaceId ?? null);
  const [trigger, setTrigger] = useState<ComposerTriggerState | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [openMenu, setOpenMenu] = useState<'add' | 'model' | 'environment' | 'workspace' | null>(null);
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
  const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
  const [isFocusWithin, setIsFocusWithin] = useState(false);
  const [isDropTarget, setIsDropTarget] = useState(false);

  const dragDepthRef = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const modelTouchedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const hintId = useId();
  const { textareaRef, resize } = useAutoGrow(value, minRows);
  const navigate = useNavigate();

  const workspaceDialogComponent = useWorkspacePickerDialogComponent();
  const activeWorkspaceId = workspaceId !== undefined ? workspaceId : internalWorkspaceId;
  const usesCustomPicker = Boolean(workspacePicker);
  const fallbackWorkspaces = useWorkspaceOptions(showFooter && !footerStart && !usesCustomPicker);
  const libraryTrigger = trigger?.kind === 'mention' && trigger.trigger === '@' ? trigger : null;
  const libraryActive = Boolean(libraryTrigger);
  const mentionMenuActive = libraryActive;
  const mentionHookOptions = useMemo(
    () => ({ workspaceId: activeWorkspaceId ?? undefined, enabled: mentionMenuActive }),
    [activeWorkspaceId, mentionMenuActive],
  );
  const sharedMentionState = sharedUseMentionItems ? sharedUseMentionItems(mentionHookOptions) : null;
  const fallbackMentionState = useFallbackMentionItems({
    ...mentionHookOptions,
    enabled: mentionHookOptions.enabled && !sharedUseMentionItems,
  });
  const libraryMentionState = sharedMentionState ?? fallbackMentionState;
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (mentionItems) return mentionItems;
    return libraryActive ? libraryMentionState.items : [];
  }, [mentionItems, libraryActive, libraryMentionState.items]);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  useEffect(() => {
    if (selectedModelId !== undefined) setModelId(selectedModelId);
  }, [selectedModelId]);

  useEffect(() => {
    if (modelOptions.length === 0) {
      if (modelId !== '') setModelId('');
      return;
    }
    if (selectedModelId !== undefined && modelOptions.some((option) => option.id === selectedModelId)) {
      if (modelId !== selectedModelId) setModelId(selectedModelId);
      return;
    }
    if (modelCatalog.loading) return;
    if (modelTouchedRef.current && modelOptions.some((option) => option.id === modelId)) return;
    const fallback = modelOptions.some((option) => option.id === modelCatalog.defaultModelId)
      ? modelCatalog.defaultModelId
      : modelOptions[0].id;
    if (modelId === fallback) return;
    setModelId(fallback);
    onModelChange?.(fallback);
  }, [modelOptions, modelId, selectedModelId, modelCatalog.defaultModelId, modelCatalog.loading, onModelChange]);

  useEffect(() => {
    if (selectedEnvironmentId) setEnvironmentId(selectedEnvironmentId);
  }, [selectedEnvironmentId]);

  useEffect(() => {
    if (workspaceId !== undefined) setInternalWorkspaceId(workspaceId);
  }, [workspaceId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trigger?.kind, trigger?.query]);

  const popupItems = useMemo<PopupItem[]>(() => {
    if (!trigger) return [];
    if (trigger.kind === 'command') {
      return filterSlashCommands(trigger.query, surface).map((entry) => ({
        key: entry.command,
        title: entry.command,
        description: entry.description,
        insertText: `${entry.command} `,
        badge: slashCommandBadge(entry),
      }));
    }
    return filterMentionItems(mentionCandidates, trigger.query).map((item) => {
      const target = trigger.trigger === '@' ? (item as MentionCandidate).path ?? item.label : item.label;
      return {
        key: item.id,
        title: `${trigger.trigger}${target}`,
        description: item.description ?? mentionSectionTitle(trigger.trigger),
        insertText: `${trigger.trigger}${target} `,
      };
    });
  }, [trigger, surface, mentionCandidates]);

  const slashOptions = useMemo<SlashCommandOption[]>(() => {
    if (trigger?.kind !== 'command') return [];
    return popupItems.map((item) => ({
      key: item.key,
      command: item.title,
      description: item.description,
      badge: item.badge,
      query: trigger.query,
    }));
  }, [popupItems, trigger]);

  const syncTrigger = useCallback(() => {
    const element = textareaRef.current;
    if (!element) {
      setTrigger(null);
      return;
    }
    setTrigger(findComposerTrigger(element.value, element.selectionStart ?? element.value.length));
  }, [textareaRef]);

  const clearComposer = useCallback(() => {
    setValue('');
    setAttachments([]);
    setTrigger(null);
    setOpenMenu(null);
  }, []);

  const submit = useCallback(() => {
    if (disabled || busy || !value.trim()) return;
    onSend(value, attachments.length > 0 ? attachments : undefined);
    clearComposer();
  }, [disabled, busy, value, attachments, onSend, clearComposer]);

  const addFiles = useCallback(
    async (files: FileList | File[], kind: ComposerAttachmentKind = 'file') => {
      if (disabled) return;
      const added = await attachmentsFromFileList(files, kind);
      if (added.length > 0) setAttachments((previous) => [...previous, ...added]);
    },
    [disabled],
  );

  const selectPopupItem = useCallback(
    (item: PopupItem) => {
      if (!trigger) return;
      const next = applyTriggerSelection(value, trigger, item.insertText);
      setValue(next.text);
      setTrigger(null);
      requestAnimationFrame(() => {
        const element = textareaRef.current;
        if (!element) return;
        element.focus();
        element.setSelectionRange(next.caret, next.caret);
        resize();
      });
    },
    [trigger, value, textareaRef, resize],
  );

  const closeLibrary = useCallback(() => {
    setTrigger(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [textareaRef]);

  const selectLibraryItem = useCallback(
    (item: MentionCandidate) => {
      if (!libraryTrigger) return;
      const target = item.path ?? item.label;
      const element = textareaRef.current;
      const source = element?.value ?? value;
      const next = applyTriggerSelection(source, libraryTrigger, `@${target} `);
      setValue(next.text);
      setTrigger(null);
      requestAnimationFrame(() => {
        const targetElement = textareaRef.current;
        if (!targetElement) return;
        targetElement.focus();
        targetElement.setSelectionRange(next.caret, next.caret);
        resize();
      });
    },
    [libraryTrigger, textareaRef, value, resize],
  );

  useEffect(() => {
    if (!libraryActive) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if ((event.target as Element | null)?.closest?.('[data-composer-menu]')) return;
      closeLibrary();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [libraryActive, closeLibrary]);

  const handleSendOrStop = useCallback(() => {
    if (busy && onStop) {
      onStop();
      return;
    }
    submit();
  }, [busy, onStop, submit]);

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (libraryActive) {
      if (SharedLibraryMenu) {
        if (event.key === 'Enter' || event.key === 'Tab') event.preventDefault();
        return;
      }
      if (libraryItems.length > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % libraryItems.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setActiveIndex((index) => (index - 1 + libraryItems.length) % libraryItems.length);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          selectLibraryItem(libraryItems[activeIndex] ?? libraryItems[0]);
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          closeLibrary();
          return;
        }
      }
    }
    if (trigger && popupItems.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % popupItems.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + popupItems.length) % popupItems.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        selectPopupItem(popupItems[activeIndex] ?? popupItems[0]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setTrigger(null);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (value.trim().startsWith('/')) {
        const [command, ...rest] = value.trim().split(/\s+/);
        if (onSubmitCommand?.(command, rest.join(' '))) {
          clearComposer();
          return;
        }
      }
      submit();
    }
  };

  const handleValueChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const element = event.target;
    setValue(element.value);
    const caret = element.selectionStart ?? element.value.length;
    setTrigger(findComposerTrigger(element.value, caret));
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    void addFiles(files, 'file');
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !hasFileTransfer(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDropTarget(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !hasFileTransfer(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !hasFileTransfer(event.dataTransfer)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDropTarget(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !hasFileTransfer(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDropTarget(false);
    void addFiles(extractTransferFiles(event.dataTransfer), 'file');
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) void addFiles(files, 'file');
    event.target.value = '';
  };

  const handleFolderInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) void addFiles(files, 'folder');
    event.target.value = '';
  };

  const handleModeSelect = (nextMode: ComposerMode) => {
    setOpenMenu(null);
    if (mode === undefined) setInternalMode(nextMode);
    onModeChange?.(nextMode);
  };

  const handleModelSelect = (nextModelId: string) => {
    modelTouchedRef.current = true;
    setModelId(nextModelId);
    onModelChange?.(nextModelId);
    setOpenMenu(null);
  };

  const handleWorkspaceSelect = (nextWorkspaceId: string | null) => {
    if (workspaceId === undefined) setInternalWorkspaceId(nextWorkspaceId);
    onWorkspaceChange?.(nextWorkspaceId);
    setOpenMenu(null);
    setWorkspaceActionError(null);
  };

  const startSessionInWorkspace = useCallback(
    async (workspace: ComposerWorkspaceOption | null) => {
      setWorkspaceActionError(null);
      try {
        const sessionId = workspace ? await createSessionInWorkspace(workspace) : await createNewSession();
        navigate(`/chats/${sessionId}`, {
          state: workspace ? { workspaceId: workspace.id, workspacePath: workspace.path } : undefined,
        });
      } catch (createError) {
        const message = createError instanceof Error ? createError.message : String(createError);
        setWorkspaceActionError(message);
        if (workspace) {
          navigate(`/new?workspace=${encodeURIComponent(workspace.id)}`, {
            state: { workspaceId: workspace.id, workspacePath: workspace.path },
          });
        }
      }
    },
    [navigate],
  );

  const handleWorkspacePick = (workspace: ComposerWorkspaceOption) => {
    handleWorkspaceSelect(workspace.id);
    void startSessionInWorkspace(workspace);
  };

  const handleNewSessionInWorkspace = () => {
    const workspace = activeWorkspaceId
      ? fallbackWorkspaces.workspaces.find((option) => option.id === activeWorkspaceId) ?? {
          id: activeWorkspaceId,
          name: activeWorkspaceId,
        }
      : null;
    setOpenMenu(null);
    void startSessionInWorkspace(workspace);
  };

  const handleOpenFolderMenu = async () => {
    setOpenMenu(null);
    setWorkspaceActionError(null);
    const api = await loadWorkspacePickerApi();
    if (api?.pickLocalFolder && api.openPickerWorkspaceByPath) {
      try {
        const picked = await api.pickLocalFolder({ title: 'Open folder' });
        if (picked.path) {
          const opened = await api.openPickerWorkspaceByPath(picked.path);
          fallbackWorkspaces.reload();
          handleWorkspacePick({ id: opened.id, name: opened.name, path: opened.path });
          return;
        }
        if (picked.cancelled) return;
      } catch {
        // The native folder picker is unavailable; fall back to the workspace dialog below.
      }
    }
    if (WorkspacePickerDialog) setWorkspaceDialogOpen(true);
    else folderInputRef.current?.click();
  };

  const handleEnvironmentSelect = (nextEnvironmentId: string) => {
    setEnvironmentId(nextEnvironmentId);
    setOpenMenu(null);
    onEnvironmentChange?.(nextEnvironmentId);
  };

  const placeholderText = resolveComposerPlaceholder(activeMode, surface, placeholder);
  const selectedModel = modelOptions.find((option) => option.id === modelId) ?? modelOptions[0];
  const selectedModelLabel = selectedModel?.label ?? (modelCatalog.loading ? 'Loading models…' : 'No models configured');
  const reasoningLabel = (selectedModel as { reasoningLabel?: string } | undefined)?.reasoningLabel;
  const footerModelLabel = reasoningLabel ? `${selectedModelLabel} · ${reasoningLabel}` : selectedModelLabel;
  const selectedEnvironment = environmentOptions.find((option) => option.id === environmentId) ?? environmentOptions[0];
  const selectedWorkspace = fallbackWorkspaces.workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const WorkspacePickerDialog = workspaceDialogComponent;
  const canSend = !disabled && !busy && value.trim().length > 0;
  const stopping = busy && Boolean(onStop);
  const TriggerIcon = trigger ? TRIGGER_ICON[trigger.trigger] : PlusIcon;
  const isHomeSurface = surface === 'home';
  const libraryItems = useMemo<MentionCandidate[]>(
    () =>
      libraryActive
        ? (filterMentionItems(mentionCandidates, libraryTrigger ? libraryTrigger.query : '') as MentionCandidate[])
        : [],
    [libraryActive, libraryTrigger, mentionCandidates],
  );
  const libraryResetKey = libraryActive ? `${libraryTrigger?.start ?? 0}:${libraryTrigger?.query ?? ''}` : '';

  return (
    <div
      ref={rootRef}
      className={joinClassNames(
        'relative',
        isHomeSurface && 'in-data-[home-background]:home-glass-composer',
        className,
      )}
    >
      <div className="relative z-raised has-[[data-rich-composer-typeahead-menu]]:z-popup">
        <div className="w-full pt-0" data-command-context="prompt-composer">
          <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileInputChange} tabIndex={-1} aria-hidden="true" />
          <input
            ref={(element) => {
              folderInputRef.current = element;
              if (element) {
                element.setAttribute('webkitdirectory', '');
                element.setAttribute('directory', '');
              }
            }}
            type="file"
            multiple
            className="hidden"
            onChange={handleFolderInputChange}
            tabIndex={-1}
            aria-hidden="true"
          />
          {shouldShowComposerChip(backgroundCount) || shouldShowComposerChip(artifactCount) ? (
            <div data-testid="composer-chips" className="mb-1 flex min-w-0 flex-wrap items-center gap-1.5">
              {shouldShowComposerChip(backgroundCount) ? (
                <div className={COMPOSER_CHIP_SHELL_CLASS}>
                  <button
                    type="button"
                    data-testid="background-activity-pill"
                    aria-label={backgroundExpanded ? HIDE_BACKGROUND_TASKS_LABEL : SHOW_BACKGROUND_TASKS_LABEL}
                    title={backgroundExpanded ? HIDE_BACKGROUND_TASKS_LABEL : SHOW_BACKGROUND_TASKS_LABEL}
                    aria-expanded={backgroundExpanded}
                    onClick={onBackgroundClick}
                    className={joinClassNames(COMPOSER_CHIP_PILL_CLASS, 'transition-colors hover:bg-control-transparent-hover')}
                  >
                    <span>{BACKGROUND_CHIP_LABEL}</span>
                    <span className={COMPOSER_CHIP_COUNT_CLASS}>{backgroundCount}</span>
                  </button>
                </div>
              ) : null}
              {shouldShowComposerChip(artifactCount) ? (
                <div className={COMPOSER_CHIP_SHELL_CLASS}>
                  <button
                    type="button"
                    data-testid="artifact-files-pill"
                    aria-label={SHOW_ARTIFACT_FILES_LABEL}
                    title={SHOW_ARTIFACT_FILES_LABEL}
                    onClick={onArtifactsClick}
                    className={joinClassNames(COMPOSER_CHIP_PILL_CLASS, 'transition-colors hover:bg-control-transparent-hover')}
                  >
                    <span className="max-w-40 truncate">{ARTIFACTS_CHIP_LABEL}</span>
                    <span className={COMPOSER_CHIP_COUNT_CLASS}>{artifactCount}</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          <div
            data-prompt-composer-v2=""
            data-composer-surface=""
            data-command-context="prompt-composer"
            style={COMPOSER_SURFACE_STYLE}
            className={joinClassNames(
              'relative flex min-w-0 flex-col [min-inline-size:0]',
              'transition-[border-color] duration-100 rounded-large',
              composerBoxToneClass({ mode: activeMode, isFocusWithin, isRaised: isFocusWithin || isDropTarget, isDropTarget }),
              surface === 'home' && 'z-20',
              isFocusWithin && 'z-raised',
            )}
            onFocus={() => setIsFocusWithin(true)}
            onBlur={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              if ((event.relatedTarget as Element | null)?.closest?.('[data-composer-menu]')) return;
              setIsFocusWithin(false);
              setTrigger(null);
              dragDepthRef.current = 0;
              setIsDropTarget(false);
            }}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {isHomeSurface ? (
              <span data-invertocat-anchor="" aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-12" />
            ) : null}
            {trigger?.kind === 'command' ? (
              <SlashCommandMenu
                open
                options={slashOptions}
                activeIndex={activeIndex}
                onActiveIndexChange={setActiveIndex}
                onSelect={(option) => {
                  const item = popupItems.find((candidate) => candidate.key === option.key);
                  if (item) selectPopupItem(item);
                }}
                onClose={() => {
                  setTrigger(null);
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
              />
            ) : libraryActive ? (
              SharedLibraryMenu ? (
                <SharedLibraryMenu
                  open
                  items={libraryItems}
                  activeIndex={activeIndex}
                  onActiveIndexChange={setActiveIndex}
                  onSelect={(item) => selectLibraryItem(item)}
                  onClose={closeLibrary}
                  loading={libraryMentionState.loading}
                  error={libraryMentionState.error}
                  onReload={libraryMentionState.reload}
                  resetKey={libraryResetKey}
                />
              ) : (
                <ComposerMenu
                  open
                  onClose={closeLibrary}
                  side="top"
                  align="start"
                  role="listbox"
                  ariaLabel={LIBRARY_TITLE}
                  anchorWidth
                  className="w-full max-w-[766px]"
                >
                  <div data-testid="library-menu" data-library-menu="" className="flex min-w-0 flex-col">
                    <div className="flex items-center gap-1 px-2 pt-1.5 pb-1 text-caption font-medium text-muted">
                      <FileIcon size={12} />
                      <span>{LIBRARY_TITLE}</span>
                    </div>
                    {libraryMentionState.loading ? (
                      <MenuNote>{LIBRARY_LOADING}</MenuNote>
                    ) : libraryMentionState.error ? (
                      <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-body-small text-muted">
                        <span className="min-w-0 flex-1 truncate">{libraryMentionState.error}</span>
                        <button
                          type="button"
                          className="shrink-0 cursor-pointer rounded-small border-0 bg-transparent p-0 text-accent hover:underline"
                          onClick={libraryMentionState.reload}
                        >
                          {LIBRARY_RETRY}
                        </button>
                      </div>
                    ) : libraryItems.length === 0 ? (
                      <MenuNote>{LIBRARY_EMPTY}</MenuNote>
                    ) : (
                      libraryItems.map((item, index) => (
                        <ComposerMenuItem
                          key={item.id}
                          role="option"
                          active={index === activeIndex}
                          ariaChecked={index === activeIndex}
                          leadingVisual={index === 0 ? <FileIcon size={16} /> : <span className="inline-block size-4" />}
                          description={item.description ?? mentionSectionTitle('@')}
                          onPointerEnter={() => setActiveIndex(index)}
                          onSelect={() => selectLibraryItem(item)}
                        >
                          <span className="truncate">{`@${item.path ?? item.label}`}</span>
                        </ComposerMenuItem>
                      ))
                    )}
                  </div>
                </ComposerMenu>
              )
            ) : trigger && popupItems.length > 0 ? (
              <ComposerMenu
                open
                onClose={() => setTrigger(null)}
                side="top"
                align="start"
                role="listbox"
                ariaLabel={mentionSectionTitle(trigger.trigger)}
                anchorWidth
                className="w-full max-w-[766px]"
              >
                <div className="flex items-center gap-1 px-2 pt-1.5 pb-1 text-caption font-medium text-muted">
                  <TriggerIcon size={12} />
                  <span>{mentionSectionTitle(trigger.trigger)}</span>
                </div>
                {popupItems.map((item, index) => (
                  <ComposerMenuItem
                    key={item.key}
                    role="option"
                    active={index === activeIndex}
                    ariaChecked={index === activeIndex}
                    leadingVisual={index === 0 ? <TriggerIcon size={16} /> : <span className="inline-block size-4" />}
                    description={item.description}
                    onPointerEnter={() => setActiveIndex(index)}
                    onSelect={() => selectPopupItem(item)}
                  >
                    <span className="font-mono">{item.title}</span>
                  </ComposerMenuItem>
                ))}
              </ComposerMenu>
            ) : null}

            {attachments.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
                {attachments.map((attachment) => (
                  <span
                    key={attachment.id}
                    className="flex h-6 max-w-60 min-w-0 shrink items-center gap-1 rounded-medium bg-control-transparent-hover pr-1 pl-2 text-body-small text-default"
                  >
                    {attachment.kind === 'folder' ? <FolderIcon size={12} /> : <FileIcon size={12} />}
                    <span className="truncate">{attachment.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${attachment.name}`}
                      className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted hover:text-default"
                      onClick={() => setAttachments((previous) => previous.filter((item) => item.id !== attachment.id))}
                    >
                      <CloseIcon size={10} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="group/box-row relative grid min-h-0 min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-1 px-2 py-1.5 [&>[data-box-start]]:col-start-1 [&>[data-prompt-composer-trailing-actions]]:col-start-3 [&[data-stacked]>[data-box-start]]:row-start-2 [&[data-stacked]>[data-prompt-composer-trailing-actions]]:row-start-2">
              <div data-box-start="" className="relative mr-0.5 flex h-7 shrink-0 items-center self-end">
                <button
                  type="button"
                  aria-label={ADD_CONTEXT_LABEL}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'add'}
                  disabled={disabled}
                  onClick={() => setOpenMenu(openMenu === 'add' ? null : 'add')}
                  className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted hover:bg-control-transparent-hover hover:text-default focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <PlusIcon size={16} />
                </button>
                <ComposerMenu open={openMenu === 'add'} onClose={() => setOpenMenu(null)} side="top" align="start" ariaLabel={ADD_CONTEXT_LABEL} className="w-48">
                  <ComposerMenuItem leadingVisual={<FileIcon size={16} />} onSelect={() => {
                    setOpenMenu(null);
                    fileInputRef.current?.click();
                  }}>
                    {ADD_MENU_FILES}
                  </ComposerMenuItem>
                  <ComposerMenuItem leadingVisual={<FolderIcon size={16} />} onSelect={() => {
                    setOpenMenu(null);
                    folderInputRef.current?.click();
                  }}>
                    {ADD_MENU_FOLDER}
                  </ComposerMenuItem>
                </ComposerMenu>
              </div>

              <div className="relative col-start-2 row-start-1 min-w-0 flex-1 cursor-text self-center group-data-stacked/box-row:col-span-full">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={value}
                  disabled={disabled}
                  autoFocus={autoFocus}
                  onChange={handleValueChange}
                  onKeyDown={handleTextareaKeyDown}
                  onKeyUp={syncTrigger}
                  onClick={syncTrigger}
                  onSelect={syncTrigger}
                  onPaste={handlePaste}
                  aria-label={placeholderText}
                  aria-describedby={hintId}
                  className="block w-full resize-none border-0 bg-transparent px-1 py-1 text-body-medium text-default outline-none disabled:cursor-not-allowed disabled:text-control-disabled"
                />
                {value.length === 0 ? (
                  <div
                    data-testid="composer-placeholder"
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 right-14 left-1 truncate text-body-medium text-control-placeholder select-none group-data-stacked/box-row:left-2"
                  >
                    {placeholderText}
                  </div>
                ) : null}
              </div>

              <div data-prompt-composer-trailing-actions="" className="ml-auto flex h-7 shrink-0 items-center self-end gap-2 pl-1">
                <div data-prompt-composer-input-actions="" className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="composer-voice-button"
                    aria-label={VOICE_BUTTON_LABEL}
                    title={VOICE_BUTTON_TITLE}
                    disabled={disabled}
                    onClick={() => onVoiceStart?.()}
                    className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted hover:bg-control-transparent-hover hover:text-default focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <MicIcon size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={stopping ? STOP_LABEL : SEND_LABEL}
                    title={stopping ? STOP_LABEL : hintText}
                    disabled={disabled || (busy ? !onStop : !canSend)}
                    onClick={handleSendOrStop}
                    className={joinClassNames(
                      'group relative flex shrink-0 cursor-default select-none items-center justify-center rounded-full border border-transparent text-on-emphasis transition-[background-color,color,border-color,box-shadow,filter] duration-150 focus-visible:z-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
                      'size-7 bg-transparent',
                    )}
                  >
                    <span
                      style={{ backgroundColor: 'var(--bgColor-emphasis, #25292e)', color: 'var(--fgColor-onEmphasis, #fff)' }}
                      className={joinClassNames(
                        'flex items-center justify-center shrink-0 rounded-full text-on-emphasis shadow-button-default-rest group-disabled:shadow-none group-aria-disabled:shadow-none size-6',
                        stopping
                          ? 'transition-colors duration-150 motion-reduce:transition-none group-active:duration-0 bg-emphasis group-hover:bg-neutral-emphasis group-active:bg-emphasis'
                          : 'transition-[filter] duration-150 motion-reduce:transition-none group-hover:brightness-125 group-active:brightness-110 group-active:duration-0 group-disabled:brightness-100 group-aria-disabled:brightness-100 will-change-[filter] bg-emphasis',
                      )}
                    >
                      {stopping ? (
                        <span className="size-2 rounded-[1.5px] bg-current forced-colors:bg-[ButtonText] forced-colors:forced-color-adjust-none" />
                      ) : (
                        <ArrowUpIcon size={16} />
                      )}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

        {showFooter ? (
          <div
            className="relative grid overflow-visible transition-[grid-template-rows,opacity] duration-200 ease-out"
            style={{ gridTemplateRows: '1fr', opacity: 1 }}
          >
            <div className="min-h-0 min-w-0">
            <ComposerFooter
              modelLabel={selectedModelLabel}
              reasoningLabel={reasoningLabel}
              mode={activeMode}
              onModeChange={handleModeSelect}
              status={busy ? 'working' : error ? 'error' : 'idle'}
              sessionId={sessionId ?? ''}
              modeDisabled={disabled}
              modelSlot={
                <div className="relative">
                  <button
                    type="button"
                    data-testid="composer-model-button"
                    aria-label={`Model: ${footerModelLabel}`}
                    title={footerModelLabel}
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'model'}
                    onClick={() => setOpenMenu(openMenu === 'model' ? null : 'model')}
                    className="flex h-7 max-w-64 cursor-pointer items-center gap-1 rounded-medium border-0 bg-transparent px-2 text-body-small text-default hover:bg-control-transparent-hover focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
                  >
                    <ModelChipIcon size={16} />
                    <span className="truncate">{footerModelLabel}</span>
                  </button>
                  <ComposerMenu open={openMenu === 'model'} onClose={() => setOpenMenu(null)} side="top" align="end" ariaLabel="Model" className="w-64">
                    {modelCatalog.loading ? <MenuNote>Loading models…</MenuNote> : null}
                    {!modelCatalog.loading && modelCatalog.error ? <MenuNote tone="danger">{modelCatalog.error}</MenuNote> : null}
                    {!modelCatalog.loading && !modelCatalog.error && modelOptions.length === 0 ? (
                      <>
                        <MenuNote>No models configured. Add an API key in Settings → Model providers.</MenuNote>
                        {onOpenSettings ? (
                          <ComposerMenuItem leadingVisual={<ModelChipIcon size={16} />} onSelect={() => { setOpenMenu(null); onOpenSettings(); }}>
                            Open Settings
                          </ComposerMenuItem>
                        ) : null}
                      </>
                    ) : null}
                    {!modelCatalog.loading && modelCatalog.error ? (
                      <ComposerMenuItem leadingVisual={<ModelChipIcon size={16} />} onSelect={() => modelCatalog.reload()}>
                        Retry
                      </ComposerMenuItem>
                    ) : null}
                    {modelOptions.map((option) => (
                      <ComposerMenuItem
                        key={option.id}
                        role="menuitemradio"
                        ariaChecked={option.id === modelId}
                        active={option.id === modelId}
                        description={option.description ?? option.providerName}
                        leadingVisual={option.id === modelId ? <CheckIcon size={16} /> : <span className="inline-block size-3.5" />}
                        onSelect={() => handleModelSelect(option.id)}
                      >
                        {option.label}
                      </ComposerMenuItem>
                    ))}
                  </ComposerMenu>
                </div>
              }
              modeSlot={
                <ComposerModeMenu
                  mode={activeMode}
                  onModeChange={handleModeSelect}
                  sessionId={sessionId}
                  disabled={disabled}
                  align="end"
                  side="top"
                  aria-label={`Mode: ${MODE_LABELS[activeMode]}`}
                  className="shrink-0"
                />
              }
            >
              {footerStart ?? (
                <>
                  {workspacePicker ?? (
                    <div className="relative">
                      <button
                        type="button"
                        data-testid="composer-workspace-button"
                        aria-label={`Workspace: ${selectedWorkspace?.name ?? 'New session'}`}
                        aria-haspopup="menu"
                        aria-expanded={openMenu === 'workspace'}
                        onClick={() => setOpenMenu(openMenu === 'workspace' ? null : 'workspace')}
                        className="flex h-7 max-w-48 cursor-pointer items-center gap-1 rounded-medium border-0 bg-transparent px-2 text-body-small text-default hover:bg-control-transparent-hover focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
                      >
                        <FolderIcon size={16} />
                        <span className="truncate">{selectedWorkspace?.name ?? 'New session'}</span>
                      </button>
                      <ComposerMenu
                        open={openMenu === 'workspace'}
                        onClose={() => setOpenMenu(null)}
                        side="top"
                        align="start"
                        ariaLabel="Workspace"
                        className="w-72"
                      >
                        <ComposerMenuItem
                          role="menuitemradio"
                          ariaChecked={!activeWorkspaceId}
                          active={!activeWorkspaceId}
                          leadingVisual={!activeWorkspaceId ? <CheckIcon size={16} /> : <span className="inline-block size-3.5" />}
                          onSelect={() => handleWorkspaceSelect(null)}
                        >
                          New session
                        </ComposerMenuItem>
                        <WorkspaceSwitcherMenu
                          workspaces={fallbackWorkspaces.workspaces}
                          activeWorkspaceId={activeWorkspaceId}
                          loading={fallbackWorkspaces.loading}
                          error={fallbackWorkspaces.error}
                          actionError={workspaceActionError}
                          onSelectWorkspace={handleWorkspacePick}
                          onNewSessionInWorkspace={handleNewSessionInWorkspace}
                          onBrowseFolders={() => {
                            setOpenMenu(null);
                            if (WorkspacePickerDialog) setWorkspaceDialogOpen(true);
                            else folderInputRef.current?.click();
                          }}
                        />
                        <div className="my-1 border-t border-muted" role="separator" />
                        <ComposerMenuItem
                          leadingVisual={<FolderIcon size={16} />}
                          onSelect={() => void handleOpenFolderMenu()}
                        >
                          Open folder…
                        </ComposerMenuItem>
                      </ComposerMenu>
                      {WorkspacePickerDialog ? (
                        <WorkspacePickerDialog
                          open={workspaceDialogOpen}
                          value={activeWorkspaceId ?? null}
                          onClose={() => setWorkspaceDialogOpen(false)}
                          onSelect={(workspace) => handleWorkspacePick(workspace)}
                        />
                      ) : null}
                    </div>
                  )}
                  {environmentOptions.length > 0 ? (
                    <div className="relative">
                      <button
                        type="button"
                        aria-label={`Environment: ${selectedEnvironment?.label ?? ''}`}
                        aria-haspopup="menu"
                        aria-expanded={openMenu === 'environment'}
                        onClick={() => setOpenMenu(openMenu === 'environment' ? null : 'environment')}
                        className="flex h-7 cursor-pointer items-center gap-1 rounded-medium border-0 bg-transparent px-2 text-body-small text-default hover:bg-control-transparent-hover focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
                      >
                        <MonitorIcon size={16} />
                        <span className="truncate">{selectedEnvironment?.label}</span>
                      </button>
                      <ComposerMenu open={openMenu === 'environment'} onClose={() => setOpenMenu(null)} side="top" align="start" ariaLabel="Environment" className="w-64">
                        {environmentOptions.map((option) => (
                          <ComposerMenuItem
                            key={option.id}
                            role="menuitemradio"
                            ariaChecked={option.id === environmentId}
                            active={option.id === environmentId}
                            description={option.description}
                            leadingVisual={option.id === environmentId ? <CheckIcon size={16} /> : <span className="inline-block size-3.5" />}
                            onSelect={() => handleEnvironmentSelect(option.id)}
                          >
                            {option.label}
                          </ComposerMenuItem>
                        ))}
                      </ComposerMenu>
                    </div>
                  ) : null}
                  <div className="relative">
                    <button
                      type="button"
                      aria-label={`Repository: ${repositoryLabel}`}
                      aria-haspopup="menu"
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-medium border-0 bg-transparent px-2 text-body-small text-default hover:bg-control-transparent-hover focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
                    >
                      <CommentIcon size={16} />
                      <span className="truncate">{repositoryLabel}</span>
                    </button>
                  </div>
                </>
              )}
            </ComposerFooter>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" data-testid="composer-error" className="mt-1 px-2 text-body-small text-danger">
            {error}
          </p>
        ) : null}

        <span id={hintId} className="sr-only">
          {hintText}
        </span>
        </div>
      </div>
    </div>
  );
}
