import type { ExtensionFilter, ExtensionItem, ExtensionSurface, McpServerStatus } from '@shared/domain/extensions';
import { EXTENSION_SECTION_ORDER, EXTENSION_TYPE_LABELS, filterSearchLabel } from '@shared/domain/extensions';

export const SECTION_ORDER = EXTENSION_SECTION_ORDER;

export const MCP_STATUS_LABELS: Record<McpServerStatus, string> = {
  configured: 'Configured',
  disabled: 'Disabled',
  error: 'Error',
};

export function itemRowId(item: ExtensionItem): string {
  return `${item.type}-${item.rawName}`;
}

export function itemTypeLabel(item: ExtensionItem): string {
  return EXTENSION_TYPE_LABELS[item.type].replace(/s$/, '');
}

export function mcpStatusLabel(item: ExtensionItem): string {
  const status = item.mcp?.status ?? 'disabled';
  return MCP_STATUS_LABELS[status] ?? 'Disabled';
}

export function statusLabel(item: ExtensionItem): string {
  if (item.type === 'mcp') return mcpStatusLabel(item);
  return item.enabled ? 'Enabled' : 'Disabled';
}

export function canToggleItem(item: ExtensionItem): boolean {
  return item.type === 'mcp' || item.type === 'skill' || item.type === 'extension' || item.type === 'connector';
}

export function canEditItem(item: ExtensionItem): boolean {
  return item.type === 'mcp' || item.type === 'extension' || item.type === 'connector';
}

export function canRemoveItem(item: ExtensionItem): boolean {
  if (item.type === 'mcp' || item.type === 'extension' || item.type === 'connector') return true;
  return item.type === 'skill' && item.skill?.source === 'personal';
}

export function searchPlaceholder(surface: ExtensionSurface, filter: ExtensionFilter): string {
  const label = filterSearchLabel(filter);
  if (surface === 'organization') return 'Search your organization’s plugins…';
  if (surface === 'installed') return filter === 'all' ? 'Search installed…' : `Search installed ${label}…`;
  return filter === 'all' ? 'Search MCP servers, plugins, skills and more…' : `Search ${label}…`;
}

export function searchAriaLabel(surface: ExtensionSurface, filter: ExtensionFilter): string {
  const label = filterSearchLabel(filter);
  if (surface === 'organization') return 'Search your organization’s plugins';
  if (surface === 'installed') return filter === 'all' ? 'Search installed integrations' : `Search installed ${label}`;
  return filter === 'all' ? 'Search MCP servers, plugins, skills and more' : `Search ${label}`;
}
