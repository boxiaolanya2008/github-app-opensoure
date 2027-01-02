import { createStore, useStore, type Store } from '@/lib/store';
import { onServerEvent, wsInvoke } from '@/protocol/client';
import {
  CONNECTORS_UNAVAILABLE_NOTE,
  EXTENSION_COMMANDS,
  type ConnectorConfig,
  type ConnectorsResponse,
  type ExtensionEntryKind,
  type ExtensionFilter,
  type ExtensionItem,
  type ExtensionSurface,
  type ExtensionsListResponse,
  type MarketplaceRepository,
  type MarketplaceSearchResponse,
  type McpServerConfig,
} from '@shared/domain/extensions';

export interface EntryPrefill {
  name?: string;
  location?: string;
  kind?: ExtensionEntryKind;
  description?: string;
  version?: string;
}

export interface SkillPrefill {
  name?: string;
  description?: string;
  argumentHint?: string;
  body?: string;
}

export type ExtensionDialog =
  | { kind: 'add-mcp' }
  | { kind: 'edit-mcp'; itemId: string }
  | { kind: 'add-entry'; prefill?: EntryPrefill }
  | { kind: 'edit-entry'; itemId: string }
  | { kind: 'add-connector' }
  | { kind: 'edit-connector'; itemId: string }
  | { kind: 'skill-form'; itemId?: string; prefill?: SkillPrefill }
  | { kind: 'details'; itemId: string }
  | null;

export interface MarketplaceState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  query: string;
  page: number;
  hasMore: boolean;
  items: MarketplaceRepository[];
  error: string | null;
}

export interface ExtensionState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  error: string | null;
  items: ExtensionItem[];
  connectorNote: string;
  surface: ExtensionSurface;
  filter: ExtensionFilter;
  searchQuery: string;
  dialog: ExtensionDialog;
  pending: Record<string, string>;
  actionError: string | null;
  refreshing: boolean;
  marketplace: MarketplaceState;
}

interface ItemResponse {
  item?: ExtensionItem;
  server?: ExtensionItem;
  entry?: ExtensionItem;
  skill?: ExtensionItem;
  connector?: ExtensionItem;
  ok?: boolean;
}

const initialState: ExtensionState = {
  status: 'idle',
  error: null,
  items: [],
  connectorNote: CONNECTORS_UNAVAILABLE_NOTE,
  surface: 'installed',
  filter: 'all',
  searchQuery: '',
  dialog: null,
  pending: {},
  actionError: null,
  refreshing: false,
  marketplace: { status: 'idle', query: '', page: 1, hasMore: false, items: [], error: null },
};

export const extensionStore: Store<ExtensionState> = createStore<ExtensionState>(initialState);

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Couldn’t reach the local server. Try again.';
}

function setPending(id: string, label: string | null): void {
  extensionStore.setState((state) => {
    const next = { ...state.pending };
    if (label === null) delete next[id];
    else next[id] = label;
    return { pending: next };
  });
}

function upsertItem(item: ExtensionItem): void {
  extensionStore.setState((state) => {
    const exists = state.items.some((entry) => entry.id === item.id);
    return { items: exists ? state.items.map((entry) => (entry.id === item.id ? item : entry)) : [...state.items, item] };
  });
}

function responseItem(response: ItemResponse): ExtensionItem | undefined {
  return response.item ?? response.server ?? response.entry ?? response.skill ?? response.connector;
}

function removeItem(itemId: string): void {
  extensionStore.setState((state) => ({
    items: state.items.filter((entry) => entry.id !== itemId),
    dialog: state.dialog && 'itemId' in state.dialog && state.dialog.itemId === itemId ? null : state.dialog,
  }));
}

export async function loadExtensions(): Promise<void> {
  if (extensionStore.getState().status === 'loading') return;
  extensionStore.setState({ status: 'loading', error: null });
  try {
    const [extensionsResponse, connectorsResponse] = await Promise.all([
      wsInvoke<ExtensionsListResponse>(EXTENSION_COMMANDS.extensionsList),
      wsInvoke<ConnectorsResponse>(EXTENSION_COMMANDS.connectorsList),
    ]);
    extensionStore.setState({
      status: 'loaded',
      error: null,
      items: extensionsResponse.items ?? [],
      connectorNote: connectorsResponse.note || (connectorsResponse.connectors?.length ? '' : CONNECTORS_UNAVAILABLE_NOTE),
    });
  } catch (error) {
    extensionStore.setState({ status: 'error', error: errorMessage(error) });
  }
}

export async function refreshExtensionStatus(): Promise<void> {
  if (extensionStore.getState().refreshing) return;
  extensionStore.setState({ refreshing: true, actionError: null });
  try {
    const [servers, connectors] = await Promise.all([
      wsInvoke<{ servers?: ExtensionItem[] }>(EXTENSION_COMMANDS.refreshMcpStatus),
      wsInvoke<ConnectorsResponse>(EXTENSION_COMMANDS.connectorsList),
    ]);
    extensionStore.setState((state) => {
      const byId = new Map<string, ExtensionItem>();
      for (const item of state.items) byId.set(item.id, item);
      for (const item of [...(servers.servers ?? []), ...(connectors.connectors ?? [])]) byId.set(item.id, item);
      return {
        items: [...byId.values()],
        connectorNote: connectors.note || (connectors.connectors?.length ? '' : CONNECTORS_UNAVAILABLE_NOTE),
        refreshing: false,
      };
    });
  } catch (error) {
    extensionStore.setState({ refreshing: false, actionError: errorMessage(error) });
  }
}

export async function saveMcpServer(params: { id?: string; name: string; config: McpServerConfig; description?: string }): Promise<string | null> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.mcpSaveServer, {
      id: params.id,
      name: params.name,
      config: params.config,
      description: params.description,
    });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
    extensionStore.setState({ dialog: null });
    return null;
  } catch (error) {
    const message = errorMessage(error);
    extensionStore.setState({ actionError: message });
    return message;
  }
}

export async function removeMcpServer(item: ExtensionItem): Promise<void> {
  setPending(item.id, 'Removing…');
  extensionStore.setState({ actionError: null });
  try {
    await wsInvoke(EXTENSION_COMMANDS.mcpRemoveServer, { id: item.id });
    removeItem(item.id);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  } finally {
    setPending(item.id, null);
  }
}

export async function toggleMcpServer(item: ExtensionItem, enabled: boolean): Promise<void> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.mcpToggleServer, { id: item.id, enabled });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  }
}

export async function saveConnector(params: { id?: string; name: string; config: ConnectorConfig; description?: string }): Promise<string | null> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.connectorSave, {
      id: params.id,
      name: params.name,
      config: params.config,
      description: params.description,
    });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
    extensionStore.setState({ dialog: null });
    return null;
  } catch (error) {
    const message = errorMessage(error);
    extensionStore.setState({ actionError: message });
    return message;
  }
}

export async function removeConnector(item: ExtensionItem): Promise<void> {
  setPending(item.id, 'Removing…');
  extensionStore.setState({ actionError: null });
  try {
    await wsInvoke(EXTENSION_COMMANDS.connectorRemove, { id: item.id });
    removeItem(item.id);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  } finally {
    setPending(item.id, null);
  }
}

export async function toggleConnector(item: ExtensionItem, enabled: boolean): Promise<void> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.connectorToggle, { id: item.id, enabled });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  }
}

export async function toggleSkill(item: ExtensionItem, enabled: boolean): Promise<void> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.skillsSetEnabled, { id: item.id, enabled });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  }
}

export async function saveSkill(params: { id?: string; name: string; description: string; argumentHint?: string; body: string }): Promise<string | null> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>('skills_save', params);
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
    extensionStore.setState({ dialog: null });
    return null;
  } catch (error) {
    const message = errorMessage(error);
    extensionStore.setState({ actionError: message });
    return message;
  }
}

export async function removeSkill(item: ExtensionItem): Promise<void> {
  setPending(item.id, 'Removing…');
  extensionStore.setState({ actionError: null });
  try {
    await wsInvoke(EXTENSION_COMMANDS.skillsDelete, { id: item.id });
    removeItem(item.id);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  } finally {
    setPending(item.id, null);
  }
}

export async function saveExtensionEntry(params: {
  id?: string;
  name: string;
  kind: ExtensionEntryKind;
  location: string;
  description?: string;
  version?: string;
}): Promise<string | null> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.entrySave, params);
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
    extensionStore.setState({ dialog: null });
    return null;
  } catch (error) {
    const message = errorMessage(error);
    extensionStore.setState({ actionError: message });
    return message;
  }
}

export async function removeExtensionEntry(item: ExtensionItem): Promise<void> {
  setPending(item.id, 'Removing…');
  extensionStore.setState({ actionError: null });
  try {
    await wsInvoke(EXTENSION_COMMANDS.entryRemove, { id: item.id });
    removeItem(item.id);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  } finally {
    setPending(item.id, null);
  }
}

export async function toggleExtensionEntry(item: ExtensionItem, enabled: boolean): Promise<void> {
  extensionStore.setState({ actionError: null });
  try {
    const response = await wsInvoke<ItemResponse>(EXTENSION_COMMANDS.entrySetEnabled, { id: item.id, enabled });
    const saved = responseItem(response);
    if (saved) upsertItem(saved);
  } catch (error) {
    extensionStore.setState({ actionError: errorMessage(error) });
  }
}

export async function toggleItem(item: ExtensionItem, enabled: boolean): Promise<void> {
  if (item.type === 'mcp') return toggleMcpServer(item, enabled);
  if (item.type === 'skill') return toggleSkill(item, enabled);
  if (item.type === 'extension') return toggleExtensionEntry(item, enabled);
  if (item.type === 'connector') return toggleConnector(item, enabled);
}

export async function searchMarketplace(query: string, page = 1): Promise<void> {
  const append = page > 1;
  extensionStore.setState((state) => ({
    marketplace: {
      ...state.marketplace,
      status: 'loading',
      query,
      page,
      error: null,
      items: append ? state.marketplace.items : [],
    },
  }));
  try {
    const response = await wsInvoke<MarketplaceSearchResponse>(EXTENSION_COMMANDS.marketplaceSearch, { query, page });
    extensionStore.setState((state) => {
      if (state.marketplace.query !== query || state.marketplace.page !== page) return {};
      const seen = new Set(append ? state.marketplace.items.map((item) => item.id) : []);
      const fresh = (response.items ?? []).filter((item) => !seen.has(item.id));
      return {
        marketplace: {
          ...state.marketplace,
          status: 'loaded',
          items: append ? [...state.marketplace.items, ...fresh] : fresh,
          page: response.page ?? page,
          hasMore: response.hasMore === true,
          error: null,
        },
      };
    });
  } catch (error) {
    extensionStore.setState((state) => {
      if (state.marketplace.query !== query || state.marketplace.page !== page) return {};
      return {
        marketplace: { ...state.marketplace, status: 'error', items: append ? state.marketplace.items : [], error: errorMessage(error) },
      };
    });
  }
}

let stopListening: (() => void) | null = null;

export function bindExtensionEvents(): () => void {
  if (stopListening) return stopListening;
  const unsubscribe = onServerEvent((event) => {
    const type = String(event.type ?? '');
    if (type === 'extensions_changed' || type === 'mcp_status' || type === 'mcp_server_changed' || type === 'skills_changed' || type === 'connectors_changed') {
      void loadExtensions();
    }
  });
  stopListening = () => {
    unsubscribe();
    stopListening = null;
  };
  return stopListening;
}

export function useExtensionStore<U>(selector: (state: ExtensionState) => U): U {
  return useStore(extensionStore, selector);
}

export const extensionSelectors = {
  status: (state: ExtensionState) => state.status,
  items: (state: ExtensionState) => state.items,
  connectorNote: (state: ExtensionState) => state.connectorNote,
  surface: (state: ExtensionState) => state.surface,
  filter: (state: ExtensionState) => state.filter,
  searchQuery: (state: ExtensionState) => state.searchQuery,
  dialog: (state: ExtensionState) => state.dialog,
  pending: (state: ExtensionState) => state.pending,
  error: (state: ExtensionState) => state.error,
  actionError: (state: ExtensionState) => state.actionError,
  refreshing: (state: ExtensionState) => state.refreshing,
  marketplace: (state: ExtensionState) => state.marketplace,
};
