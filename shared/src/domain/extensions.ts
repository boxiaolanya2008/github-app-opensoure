export type ExtensionType = 'mcp' | 'skill' | 'extension' | 'connector';

export type ExtensionSurface = 'discover' | 'installed' | 'organization';

export type ExtensionFilter = 'all' | Exclude<ExtensionType, 'connector'>;

export type McpTransportType = 'local' | 'http' | 'sse';

export type McpServerStatus = 'configured' | 'disabled' | 'error';

export type SkillSource = 'personal' | 'project';

export type ExtensionEntryKind = 'local' | 'remote';

export type ConnectorTransport = 'http' | 'sse';

export interface McpServerConfig {
  type: McpTransportType;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface McpServerDetails {
  config: McpServerConfig;
  status: McpServerStatus;
  error?: string;
}

export interface SkillDetails {
  source: SkillSource;
  path: string;
  argumentHint?: string;
  body?: string;
}

export interface ExtensionEntryDetails {
  kind: ExtensionEntryKind;
  location: string;
}

export interface ConnectorConfig {
  transport: ConnectorTransport;
  url: string;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface ConnectorDetails {
  config: ConnectorConfig;
  status: McpServerStatus;
  error?: string;
}

export interface ConnectorRecord {
  id: string;
  name: string;
  rawName: string;
  description: string;
  config: ConnectorConfig;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExtensionItem {
  id: string;
  type: ExtensionType;
  name: string;
  rawName: string;
  description: string;
  enabled: boolean;
  sourceLabel?: string;
  version?: string;
  location?: string;
  path?: string;
  updatedAt?: string;
  mcp?: McpServerDetails;
  skill?: SkillDetails;
  extension?: ExtensionEntryDetails;
  connector?: ConnectorDetails;
}

export interface McpServerRecord {
  id: string;
  name: string;
  rawName: string;
  description: string;
  config: McpServerConfig;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExtensionEntryRecord {
  id: string;
  name: string;
  rawName: string;
  kind: ExtensionEntryKind;
  location: string;
  description: string;
  version?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceRepository {
  id: number;
  fullName: string;
  name: string;
  description: string;
  htmlUrl: string;
  stars: number;
  topics: string[];
  updatedAt?: string;
}

export interface ExtensionFilterDescriptor {
  id: ExtensionFilter;
  label: string;
  searchLabel: string;
  description?: string;
}

export const EXTENSION_SECTION_ORDER: ExtensionType[] = ['mcp', 'skill', 'extension', 'connector'];

export const EXTENSION_SURFACES: Array<{ id: ExtensionSurface; label: string }> = [
  { id: 'discover', label: 'Browse' },
  { id: 'installed', label: 'Installed' },
  { id: 'organization', label: 'From your organization' },
];

export const EXTENSION_FILTERS: ExtensionFilterDescriptor[] = [
  { id: 'all', label: 'All types', searchLabel: 'integrations' },
  { id: 'mcp', label: 'MCP', description: 'External tools and data for agents.', searchLabel: 'MCP servers' },
  { id: 'skill', label: 'Skills', description: 'Resources for specialized tasks.', searchLabel: 'skills' },
  { id: 'extension', label: 'Extensions', description: 'Extensions from plugins or direct installs.', searchLabel: 'extensions' },
];

export const EXTENSION_TYPE_LABELS: Record<ExtensionType, string> = {
  mcp: 'MCP Servers',
  skill: 'Skills',
  extension: 'Extensions',
  connector: 'Connectors',
};

export const EXTENSION_TYPE_EMPTY_LABELS: Record<ExtensionType, string> = {
  mcp: 'MCP servers',
  skill: 'skills',
  extension: 'extensions',
  connector: 'connectors',
};

export const EXTENSION_TYPE_DESCRIPTIONS: Record<ExtensionType, string> = {
  mcp: 'External tools and data for agents.',
  skill: 'Resources for specialized tasks.',
  extension: 'Extensions from plugins or direct installs.',
  connector: 'External context and actions.',
};

export const EXTENSION_TYPE_LEARN_MORE: Partial<Record<ExtensionType, string>> = {
  mcp: 'https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app#configuring-mcp-servers',
  skill: 'https://docs.github.com/en/copilot/concepts/agents/about-agent-skills',
  extension: 'https://docs.github.com/en/copilot/concepts/agents/copilot-cli/about-cli-extensions',
};

export function extensionEmptyMessage(type: ExtensionType): string {
  return `You don’t have any ${EXTENSION_TYPE_EMPTY_LABELS[type]} installed.`;
}

export const CONNECTORS_UNAVAILABLE_NOTE =
  'No connectors are configured. Add an HTTP or SSE connector endpoint to make an external service available to agents.';

export const CONNECTOR_TRANSPORTS: ConnectorTransport[] = ['http', 'sse'];

export const CONNECTOR_TRANSPORT_LABELS: Record<ConnectorTransport, string> = {
  http: 'HTTP',
  sse: 'SSE',
};

export const CONNECTOR_TRANSPORT_DESCRIPTIONS: Record<ConnectorTransport, string> = {
  http: 'Connects to a remote connector endpoint over Streamable HTTP.',
  sse: 'Connects to a remote connector endpoint over Server-Sent Events.',
};

export const MCP_TRANSPORT_TYPES: McpTransportType[] = ['local', 'http', 'sse'];

export const MCP_TRANSPORT_LABELS: Record<McpTransportType, string> = {
  local: 'Local',
  http: 'HTTP',
  sse: 'SSE',
};

export const MCP_TRANSPORT_DESCRIPTIONS: Record<McpTransportType, string> = {
  local: 'Starts a local process and talks to it over stdio.',
  http: 'Calls a remote MCP endpoint over Streamable HTTP.',
  sse: 'Calls a remote MCP endpoint over Server-Sent Events.',
};

export const MARKETPLACE_SEARCH_TOPIC = 'topic:github-copilot-extension';

export const SKILL_SCAN_DIRECTORIES: Array<{ source: SkillSource; directory: string }> = [
  { source: 'personal', directory: '~/.copilot/skills' },
  { source: 'personal', directory: '~/.agents/skills' },
  { source: 'personal', directory: '~/.claude/skills' },
  { source: 'project', directory: '.github/skills' },
  { source: 'project', directory: '.claude/skills' },
  { source: 'project', directory: '.agents/skills' },
];

export const EXTENSION_COMMANDS = {
  extensionsList: 'extensions_list',
  mcpListServers: 'mcp_list_servers',
  mcpSaveServer: 'mcp_save_server',
  mcpRemoveServer: 'mcp_remove_server',
  mcpToggleServer: 'mcp_toggle_server',
  refreshMcpStatus: 'refresh_mcp_status',
  subscribeMcpStatus: 'subscribe_mcp_status',
  unsubscribeMcpStatus: 'unsubscribe_mcp_status',
  skillsList: 'skills_list',
  skillsSetEnabled: 'skills_set_enabled',
  skillsDelete: 'skills_delete',
  entriesList: 'extensions_entries_list',
  entrySave: 'extensions_entry_save',
  entryRemove: 'extensions_entry_remove',
  entrySetEnabled: 'extensions_entry_set_enabled',
  connectorsList: 'connectors_list',
  connectorSave: 'connectors_save',
  connectorRemove: 'connectors_remove',
  connectorToggle: 'connectors_toggle',
  marketplaceSearch: 'extensions_marketplace_search',
} as const;

export interface ExtensionsListResponse {
  items: ExtensionItem[];
}

export interface McpServersResponse {
  servers: ExtensionItem[];
}

export interface SkillsResponse {
  skills: ExtensionItem[];
}

export interface ExtensionEntriesResponse {
  entries: ExtensionItem[];
}

export interface ConnectorsResponse {
  connectors: ExtensionItem[];
  plugins: ExtensionItem[];
  note: string;
}

export interface MarketplaceSearchResponse {
  items: MarketplaceRepository[];
  page: number;
  hasMore: boolean;
}

export const MARKETPLACE_PAGE_SIZE = 20;

export function filterMatchesType(item: ExtensionItem, filter: ExtensionFilter): boolean {
  if (filter === 'all') return true;
  if (item.type === 'connector') return filter === 'mcp';
  return item.type === filter;
}

export function matchesExtensionQuery(item: ExtensionItem, rawQuery: string): boolean {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    item.name,
    item.rawName,
    item.description,
    item.sourceLabel ?? '',
    item.path ?? '',
    item.location ?? '',
    item.version ?? '',
    item.extension?.location ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return needle.split(/\s+/).every((term) => haystack.includes(term));
}

export function matchesRepositoryQuery(repository: MarketplaceRepository, rawQuery: string): boolean {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return true;
  return [repository.fullName, repository.description, ...repository.topics].join(' ').toLowerCase().includes(needle);
}

export function filterLabel(filter: ExtensionFilter): string {
  return EXTENSION_FILTERS.find((entry) => entry.id === filter)?.label ?? 'All types';
}

export function filterSearchLabel(filter: ExtensionFilter): string {
  return EXTENSION_FILTERS.find((entry) => entry.id === filter)?.searchLabel ?? 'integrations';
}

export function isLocalMcpConfig(config: McpServerConfig | undefined): boolean {
  return config?.type === 'local';
}

export function describeMcpTransport(config: McpServerConfig | undefined): string {
  if (!config) return '';
  if (config.type === 'local') {
    const command = config.command?.trim() ?? '';
    return command ? `${command} ${(config.args ?? []).join(' ')}`.trim() : command;
  }
  return config.url ?? '';
}

export function describeMcpArguments(args: string[] | undefined): string {
  if (!args || args.length === 0) return '';
  return args.some((arg) => /\s/.test(arg) || arg.length === 0) ? JSON.stringify(args) : args.join(' ');
}

export function keyNames(values: Record<string, string> | undefined): string[] {
  return values ? Object.keys(values) : [];
}
