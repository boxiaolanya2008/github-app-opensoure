import { describeMcpTransport, type ExtensionItem } from '@shared/domain/extensions';
import { ExtensionIcon } from './ExtensionIcon';
import { PopoverMenu, type PopoverAction } from './PopoverMenu';
import { ToggleSwitch } from './ToggleSwitch';
import { canEditItem, canRemoveItem, canToggleItem, itemRowId, statusLabel } from './constants';

export interface ExtensionRowHandlers {
  onToggle: (item: ExtensionItem, enabled: boolean) => void;
  onEdit: (item: ExtensionItem) => void;
  onDetails: (item: ExtensionItem) => void;
  onRemove: (item: ExtensionItem) => void;
}

interface ExtensionRowProps extends ExtensionRowHandlers {
  item: ExtensionItem;
  pending: Record<string, string>;
}

function detailLine(item: ExtensionItem): string | undefined {
  if (item.type === 'mcp' && item.mcp) return describeMcpTransport(item.mcp.config);
  if (item.type === 'connector' && item.connector) return `${item.connector.config.transport.toUpperCase()} ${item.connector.config.url}`;
  if (item.type === 'skill' && item.skill) return item.skill.path;
  if (item.type === 'extension' && item.extension) return item.extension.location;
  return undefined;
}

export function ExtensionRow({ item, pending, onToggle, onEdit, onDetails, onRemove }: ExtensionRowProps) {
  const busyLabel = pending[item.id];
  const busy = busyLabel !== undefined;
  const actions: PopoverAction[] = [];

  if (canEditItem(item)) {
    actions.push({ key: 'edit', label: 'Edit configuration', onClick: () => onEdit(item), disabled: busy });
  }
  if (canRemoveItem(item)) {
    actions.push({ key: 'remove', label: 'Remove', onClick: () => onRemove(item), disabled: busy, danger: true, separatorBefore: true });
  }
  actions.push({ key: 'details', label: 'Details', onClick: () => onDetails(item) });

  const line = detailLine(item);

  return (
    <li
      className="relative focus-within:z-raised"
      data-customize-list-item-key={item.id}
      data-customize-item-id={itemRowId(item)}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <ExtensionIcon item={item} />
        <button
          type="button"
          onClick={() => onDetails(item)}
          aria-label={`${item.name}, view details`}
          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default rounded-small"
        >
          <span className="flex min-w-0 max-w-full items-center gap-2">
            <span className="truncate text-body-ui font-semibold text-default">{item.name}</span>
            {item.version ? <span className="shrink-0 text-caption text-muted">{item.version}</span> : null}
            {item.sourceLabel ? (
              <span className="shrink-0 rounded-small bg-neutral-muted px-1.5 py-0.5 text-caption font-medium text-muted">{item.sourceLabel}</span>
            ) : null}
          </span>
          {item.description || line ? (
            <span className="line-clamp-2 max-w-full text-body-small text-muted" data-selectable="true">
              {item.description}
              {line ? <span className="block truncate font-mono text-caption text-muted">{line}</span> : null}
            </span>
          ) : null}
        </button>

        <div className="flex shrink-0 items-center gap-2" data-list-item-secondary="">
          {busy ? (
            <span className="text-caption text-muted">{busyLabel}</span>
          ) : (
            <span className="text-caption text-muted">{statusLabel(item)}</span>
          )}
          {canToggleItem(item) ? (
            <ToggleSwitch
              checked={item.enabled}
              label={item.enabled ? `Disable ${item.name}` : `Enable ${item.name}`}
              disabled={busy}
              onToggle={(next) => onToggle(item, next)}
            />
          ) : null}
          <PopoverMenu label={`Actions for ${item.name}`} trigger={<span aria-hidden="true">⋯</span>} actions={actions} />
        </div>
      </div>
    </li>
  );
}
