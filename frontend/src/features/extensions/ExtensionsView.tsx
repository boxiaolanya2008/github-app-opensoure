import { useEffect, useMemo } from 'react';
import {
  EXTENSION_FILTERS,
  EXTENSION_SECTION_ORDER,
  EXTENSION_SURFACES,
  EXTENSION_TYPE_DESCRIPTIONS,
  EXTENSION_TYPE_LABELS,
  EXTENSION_TYPE_LEARN_MORE,
  extensionEmptyMessage,
  filterLabel,
  filterMatchesType,
  filterSearchLabel,
  matchesExtensionQuery,
  type ExtensionFilter,
  type ExtensionItem,
  type ExtensionSurface,
  type ExtensionType,
} from '@shared/domain/extensions';
import {
  bindExtensionEvents,
  extensionSelectors,
  extensionStore,
  loadExtensions,
  refreshExtensionStatus,
  removeConnector,
  removeExtensionEntry,
  removeMcpServer,
  removeSkill,
  saveConnector,
  saveExtensionEntry,
  saveMcpServer,
  saveSkill,
  toggleItem,
  useExtensionStore,
} from '@/stores/extensionStore';
import { searchAriaLabel, searchPlaceholder } from './constants';
import { ConnectorDialog } from './ConnectorDialog';
import { ExtensionEntryDialog } from './ExtensionEntryDialog';
import { ExtensionRow } from './ExtensionRow';
import { ItemDetailsDialog } from './ItemDetailsDialog';
import { MarketplaceSearch } from './MarketplaceSearch';
import { McpServerDialog } from './McpServerDialog';
import { PopoverMenu, type PopoverAction } from './PopoverMenu';
import { SkillDialog } from './SkillDialog';

function SectionHeader({
  id,
  type,
  count,
  action,
}: {
  id: string;
  type: ExtensionType;
  count?: number;
  action?: { label: string; onClick: () => void };
}) {
  const learnMore = EXTENSION_TYPE_LEARN_MORE[type];
  return (
    <div className="flex items-start justify-between gap-3 border-b border-muted pb-3">
      <div className="min-w-0 flex-1">
        <h2 id={id} className="flex items-center gap-2 text-title-small font-semibold text-default">
          <span>{EXTENSION_TYPE_LABELS[type]}</span>
          {count !== undefined ? <span className="text-caption font-normal text-muted">{count}</span> : null}
        </h2>
        <p className="mt-0.5 text-body-small text-muted">
          {EXTENSION_TYPE_DESCRIPTIONS[type]}{' '}
          {learnMore ? (
            <a
              href={learnMore}
              target="_blank"
              rel="noreferrer"
              aria-label="Learn more. Opens in a new browser tab."
              className="inline-flex items-center gap-0.5 text-link hover:underline focus-visible:rounded-small focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
            >
              Learn more
            </a>
          ) : null}
        </p>
      </div>
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="inline-flex h-7 shrink-0 items-center rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

function TypeFilterMenu({ filter, onSelect }: { filter: ExtensionFilter; onSelect: (next: ExtensionFilter) => void }) {
  const options: PopoverAction[] = EXTENSION_FILTERS.map((entry) => ({
    key: entry.id,
    label: entry.label,
    description: entry.description,
    onClick: () => onSelect(entry.id),
  }));
  return (
    <PopoverMenu
      label={`Filter by type: ${filterLabel(filter)}`}
      testId="customize-type-filter-trigger"
      trigger={<span className="whitespace-nowrap text-muted">{filterLabel(filter)}</span>}
      triggerClassName="inline-flex h-7 items-center gap-1 rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
      actions={options}
    />
  );
}

export function ExtensionsView() {
  const items = useExtensionStore(extensionSelectors.items);
  const pending = useExtensionStore(extensionSelectors.pending);
  const surface = useExtensionStore(extensionSelectors.surface);
  const filter = useExtensionStore(extensionSelectors.filter);
  const searchQuery = useExtensionStore(extensionSelectors.searchQuery);
  const dialog = useExtensionStore(extensionSelectors.dialog);
  const status = useExtensionStore(extensionSelectors.status);
  const error = useExtensionStore(extensionSelectors.error);
  const actionError = useExtensionStore(extensionSelectors.actionError);
  const connectorNote = useExtensionStore(extensionSelectors.connectorNote);
  const refreshing = useExtensionStore(extensionSelectors.refreshing);

  useEffect(() => {
    const unbind = bindExtensionEvents();
    if (extensionStore.getState().status === 'idle') void loadExtensions();
    return () => {
      unbind();
    };
  }, []);

  const queryActive = searchQuery.trim().length > 0;

  const filteredItems = useMemo(
    () => items.filter((item) => filterMatchesType(item, filter) && matchesExtensionQuery(item, searchQuery)),
    [items, filter, searchQuery],
  );

  const grouped = useMemo(() => {
    const map = new Map<ExtensionType, ExtensionItem[]>();
    for (const type of EXTENSION_SECTION_ORDER) map.set(type, []);
    for (const item of filteredItems) {
      const bucket = map.get(item.type);
      if (bucket) bucket.push(item);
    }
    return map;
  }, [filteredItems]);

  const totalItems = items.length;
  const visibleTypes = EXTENSION_SECTION_ORDER.filter(
    (type) => filter === 'all' || type === filter || (filter === 'mcp' && type === 'connector'),
  );

  const setSurface = (next: ExtensionSurface) => {
    extensionStore.setState({ surface: next, searchQuery: '' });
  };

  const setFilter = (next: ExtensionFilter) => {
    extensionStore.setState({ filter: next });
  };

  const openDialog = (next: NonNullable<typeof dialog>) => extensionStore.setState({ dialog: next, actionError: null });
  const closeDialog = () => extensionStore.setState({ dialog: null, actionError: null });

  const handleToggle = (item: ExtensionItem, enabled: boolean) => {
    void toggleItem(item, enabled);
  };

  const handleEdit = (item: ExtensionItem) => {
    if (item.type === 'mcp') openDialog({ kind: 'edit-mcp', itemId: item.id });
    else if (item.type === 'extension') openDialog({ kind: 'edit-entry', itemId: item.id });
    else if (item.type === 'connector') openDialog({ kind: 'edit-connector', itemId: item.id });
    else if (item.type === 'skill' && item.skill?.source === 'personal') {
      openDialog({
        kind: 'skill-form',
        itemId: item.id,
        prefill: {
          name: item.name,
          description: item.description,
          argumentHint: item.skill.argumentHint,
          body: item.skill.body ?? '',
        },
      });
    }
  };

  const handleDetails = (item: ExtensionItem) => openDialog({ kind: 'details', itemId: item.id });

  const handleRemove = (item: ExtensionItem) => {
    if (item.type === 'mcp') void removeMcpServer(item);
    else if (item.type === 'extension') void removeExtensionEntry(item);
    else if (item.type === 'connector') void removeConnector(item);
    else if (item.type === 'skill') void removeSkill(item);
  };

  const handleSubmitMcp = (params: { id?: string; name: string; config: Parameters<typeof saveMcpServer>[0]['config'] }) =>
    saveMcpServer(params);

  const handleSubmitEntry = (params: Parameters<typeof saveExtensionEntry>[0]) => saveExtensionEntry(params);

  const handleSubmitConnector = (params: { id?: string; name: string; config: Parameters<typeof saveConnector>[0]['config'] }) =>
    saveConnector(params);

  const handleSubmitSkill = (params: Parameters<typeof saveSkill>[0]) => saveSkill(params);

  const dialogItem =
    dialog && 'itemId' in dialog && dialog.itemId ? items.find((item) => item.id === dialog.itemId) ?? null : null;

  const addActions: PopoverAction[] = [
    {
      key: 'mcp',
      label: 'MCP Server…',
      onClick: () => {
        setSurface('installed');
        openDialog({ kind: 'add-mcp' });
      },
    },
    {
      key: 'connector',
      label: 'Connector…',
      onClick: () => {
        setSurface('installed');
        openDialog({ kind: 'add-connector' });
      },
    },
    {
      key: 'skill',
      label: 'Skill…',
      onClick: () => {
        setSurface('installed');
        openDialog({ kind: 'skill-form' });
      },
    },
    {
      key: 'extension',
      label: 'Extension…',
      onClick: () => {
        setSurface('installed');
        openDialog({ kind: 'add-entry' });
      },
    },
  ];

  const retryLoad = () => {
    extensionStore.setState({ status: 'idle' });
    void loadExtensions();
  };

  const handleRefresh = () => {
    void refreshExtensionStatus();
  };

  const browseCatalog = () => setSurface('discover');

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden bg-default">
      <header
        className="sticky top-0 z-raised flex min-h-11 shrink-0 items-center gap-2 border-b border-muted bg-default pr-[var(--view-header-trailing-inset,12px)] pl-[var(--content-leading-inset)]"
        data-content-leading-inset=""
      >
        <h1 className="sr-only">Customize</h1>
        <div className="@container min-w-0 flex-1">
          <div
            className="flex min-w-0 items-center justify-end gap-2 @max-[26rem]:flex-wrap @max-[26rem]:items-stretch @max-[26rem]:gap-y-2"
            data-customize-category-header-row=""
          >
            <div className="min-w-0 flex-1" data-customize-category-drag-region="">
              <div
                role="tablist"
                aria-label="Customize sections"
                data-customize-category-tabs-root=""
                className="flex min-w-0 items-center gap-1 @max-[26rem]:py-0"
              >
                {EXTENSION_SURFACES.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    aria-selected={surface === entry.id}
                    onClick={() => setSurface(entry.id)}
                    className={`inline-flex h-7 shrink-0 items-center rounded-medium px-2.5 text-body-ui font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default ${
                      surface === entry.id ? 'bg-neutral-muted text-default' : 'text-muted hover:text-default'
                    }`}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative w-64 shrink-0 @max-[26rem]:order-last @max-[26rem]:w-full @max-[26rem]:basis-full @max-[34rem]:w-48 @[48rem]:w-80 @[64rem]:w-96">
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => extensionStore.setState({ searchQuery: event.target.value })}
                placeholder={searchPlaceholder(surface, filter)}
                aria-label={searchAriaLabel(surface, filter)}
                className="h-8 w-full rounded-medium border border-default bg-default pl-2.5 pr-7 text-body-ui text-default"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => extensionStore.setState({ searchQuery: '' })}
                  className="absolute right-1 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-small text-muted hover:text-default"
                >
                  ×
                </button>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2 @max-[26rem]:max-w-full @max-[26rem]:flex-wrap @max-[26rem]:justify-end">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing || status === 'loading'}
                aria-label="Refresh extension status"
                className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-medium border border-default bg-button-default-rest px-2 text-body-ui font-medium text-default hover:bg-button-default-hover disabled:opacity-60"
              >
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
              <PopoverMenu
                label="Add extension"
                testId="extensions-add-menu-trigger"
                triggerClassName="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-medium bg-button-primary-rest px-2 text-body-ui font-medium text-on-emphasis hover:bg-button-primary-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                trigger={
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden="true">＋</span>
                    <span>Add</span>
                  </span>
                }
                actions={addActions}
              />
            </div>
          </div>
        </div>
      </header>

      {actionError ? (
        <p role="alert" className="shrink-0 border-b border-muted px-6 py-2 text-body-ui text-danger" data-selectable="true">
          {actionError}
        </p>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {surface === 'discover' ? (
          <div className="flex flex-col gap-6">
            <MarketplaceSearch />
          </div>
        ) : surface === 'organization' ? (
          <p className="py-8 text-center text-body-ui text-muted">Your organization hasn’t shared any plugins.</p>
        ) : status === 'error' ? (
          <div className="flex flex-col items-start gap-2 py-4">
            <h2 className="text-body-ui font-semibold text-default">Couldn’t load extensions</h2>
            <p className="text-body-ui text-muted" data-selectable="true">
              {error}
            </p>
            <button
              type="button"
              onClick={retryLoad}
              className="inline-flex h-8 items-center rounded-medium border border-default bg-button-default-rest px-3 text-body-ui font-medium text-default hover:bg-button-default-hover"
            >
              Retry
            </button>
          </div>
        ) : status === 'loading' && items.length === 0 ? (
          <p className="py-8 text-center text-body-ui text-muted">Loading extensions…</p>
        ) : totalItems === 0 && !queryActive ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-neutral-muted text-muted">
              <span aria-hidden="true">＋</span>
            </span>
            <div>
              <p className="text-body-ui font-medium text-default">Nothing installed</p>
              <p className="mt-1 text-caption text-muted">
                Browse the catalog to find MCP servers, plugins, skills, extensions, and canvases.
              </p>
            </div>
            <button
              type="button"
              onClick={browseCatalog}
              className="mt-2 inline-flex h-8 items-center rounded-medium bg-button-primary-rest px-3 text-body-ui font-medium text-on-emphasis hover:bg-button-primary-hover"
            >
              Browse catalog
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-9">
            <div className="flex items-center justify-end">
              <TypeFilterMenu filter={filter} onSelect={setFilter} />
            </div>

            {queryActive && filteredItems.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <h3 className="text-body-ui font-semibold text-default">No results</h3>
                <p className="text-body-ui text-muted">
                  No {filterSearchLabel(filter)} match "{searchQuery.trim()}".
                </p>
                <button
                  type="button"
                  onClick={() => extensionStore.setState({ searchQuery: '' })}
                  className="inline-flex h-7 items-center rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover"
                >
                  Clear search
                </button>
              </div>
            ) : (
              visibleTypes.map((type) => {
                const sectionItems = grouped.get(type) ?? [];
                const addAction =
                  type === 'mcp'
                    ? { label: 'Add MCP server', onClick: () => openDialog({ kind: 'add-mcp' }) }
                    : type === 'extension'
                      ? { label: 'Add extension', onClick: () => openDialog({ kind: 'add-entry' }) }
                      : type === 'connector'
                        ? { label: 'Add connector', onClick: () => openDialog({ kind: 'add-connector' }) }
                        : type === 'skill'
                          ? { label: 'Add skill', onClick: () => openDialog({ kind: 'skill-form' }) }
                          : undefined;
                const headingId = `installed-${type}-heading`;
                return (
                  <section key={type} className="flex flex-col" aria-labelledby={headingId}>
                    <SectionHeader id={headingId} type={type} count={sectionItems.length > 0 ? sectionItems.length : undefined} action={addAction} />
                    {sectionItems.length > 0 ? (
                      <ul role="list" aria-labelledby={headingId} className="divide-y divide-muted rounded-medium border border-muted">
                        {sectionItems.map((item) => (
                          <ExtensionRow
                            key={item.id}
                            item={item}
                            pending={pending}
                            onToggle={handleToggle}
                            onEdit={handleEdit}
                            onDetails={handleDetails}
                            onRemove={handleRemove}
                          />
                        ))}
                      </ul>
                    ) : (
                      <div className="flex flex-col items-center gap-3 py-8 text-center">
                        <p className="text-body-ui text-muted">{extensionEmptyMessage(type)}</p>
                        {type === 'connector' ? <p className="text-caption text-muted">{connectorNote}</p> : null}
                        {addAction ? (
                          <button
                            type="button"
                            onClick={addAction.onClick}
                            className="inline-flex h-7 items-center rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover"
                          >
                            {addAction.label}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}
      </div>

      {dialog?.kind === 'add-mcp' ? (
        <McpServerDialog item={null} onSubmit={handleSubmitMcp} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'edit-mcp' && dialogItem ? (
        <McpServerDialog item={dialogItem} onSubmit={handleSubmitMcp} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'add-entry' ? (
        <ExtensionEntryDialog item={null} prefill={dialog.prefill} onSubmit={handleSubmitEntry} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'edit-entry' && dialogItem ? (
        <ExtensionEntryDialog item={dialogItem} onSubmit={handleSubmitEntry} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'add-connector' ? (
        <ConnectorDialog item={null} onSubmit={handleSubmitConnector} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'edit-connector' && dialogItem ? (
        <ConnectorDialog item={dialogItem} onSubmit={handleSubmitConnector} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'skill-form' ? (
        <SkillDialog item={dialog.itemId ? dialogItem : null} prefill={dialog.prefill} onSubmit={handleSubmitSkill} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'details' && dialogItem ? (
        <ItemDetailsDialog
          item={dialogItem}
          busyLabel={pending[dialogItem.id]}
          onClose={closeDialog}
          onToggle={handleToggle}
          onEdit={handleEdit}
          onRemove={handleRemove}
        />
      ) : null}
    </div>
  );
}
