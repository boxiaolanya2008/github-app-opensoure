import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { CommandRegistry } from '../registry';
import { deleteRecord, listRecords, readKv, upsertRecord, writeKv } from '../db';
import { getGithubClient } from '../github/client';
import {
  CONNECTORS_UNAVAILABLE_NOTE,
  EXTENSION_COMMANDS,
  MARKETPLACE_PAGE_SIZE,
  MARKETPLACE_SEARCH_TOPIC,
  type ConnectorConfig,
  type ConnectorRecord,
  type ConnectorTransport,
  type ConnectorsResponse,
  type ExtensionEntryKind,
  type ExtensionEntryRecord,
  type ExtensionItem,
  type MarketplaceRepository,
  type McpServerConfig,
  type McpServerRecord,
  type McpTransportType,
  type SkillSource,
} from '../../../shared/src/domain/extensions';

interface Dependencies {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
}

const MCP_COLLECTION = 'extension_mcp_servers';
const ENTRY_COLLECTION = 'extension_entries';
const CONNECTOR_COLLECTION = 'extension_connectors';
const SKILL_PREFS_KEY = 'extensions.skillPrefs';

class ExtensionError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

type Params = Record<string, unknown>;

function nowIso(): string {
  return new Date().toISOString();
}

function slugify(value: string, fallback: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

function pickString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeName(value: unknown, label: string): string {
  const name = pickString(value);
  if (!name) throw new ExtensionError(`${label} is required.`, 'invalid_request');
  if (name.length > 100) throw new ExtensionError(`Use a ${label.toLowerCase()} with at most 100 characters.`, 'invalid_request');
  return name;
}

function normalizeStringMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const trimmed = key.trim();
    if (!trimmed) continue;
    if (raw === null || raw === undefined) continue;
    entries[trimmed] = typeof raw === 'string' ? raw : String(raw);
  }
  return Object.keys(entries).length > 0 ? entries : undefined;
}

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
}

function validateRemoteUrl(raw: string): string {
  const url = raw.trim();
  if (!url) throw new ExtensionError('Enter a valid MCP URL (HTTPS, or HTTP for localhost) without credentials or a fragment.', 'invalid_request');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ExtensionError('Enter a valid MCP URL (HTTPS, or HTTP for localhost) without credentials or a fragment.', 'invalid_request');
  }
  const allowed = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocalHost(parsed.hostname));
  if (!allowed || !parsed.hostname || parsed.username || parsed.password || parsed.hash) {
    throw new ExtensionError('Enter a valid MCP URL (HTTPS, or HTTP for localhost) without credentials or a fragment.', 'invalid_request');
  }
  return url;
}

function normalizeMcpConfig(raw: unknown): McpServerConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ExtensionError('Type is required.', 'invalid_request');
  }
  const record = raw as Record<string, unknown>;
  const rawType = pickString(record.type).toLowerCase();
  const type: McpTransportType | null =
    rawType === 'local' || rawType === 'stdio' ? 'local' : rawType === 'http' || rawType === 'sse' ? (rawType as McpTransportType) : null;
  if (!type) throw new ExtensionError('Type is required.', 'invalid_request');

  const config: McpServerConfig = { type };
  if (type === 'local') {
    const command = pickString(record.command);
    if (!command) throw new ExtensionError('Error: Command is required.', 'invalid_request');
    config.command = command;
    config.args = Array.isArray(record.args) ? record.args.map((arg) => String(arg)) : [];
    const env = normalizeStringMap(record.env);
    if (env) config.env = env;
  } else {
    config.url = validateRemoteUrl(pickString(record.url));
    const headers = normalizeStringMap(record.headers);
    if (headers) config.headers = headers;
  }
  const timeout = typeof record.timeout === 'number' ? record.timeout : Number(record.timeout);
  if (Number.isFinite(timeout) && timeout > 0) config.timeout = timeout;
  return config;
}

function normalizeConnectorConfig(raw: unknown): ConnectorConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ExtensionError('Transport is required.', 'invalid_request');
  }
  const record = raw as Record<string, unknown>;
  const rawTransport = pickString(record.transport ?? record.type).toLowerCase();
  if (rawTransport !== 'http' && rawTransport !== 'sse') {
    throw new ExtensionError('Transport is required.', 'invalid_request');
  }
  const transport: ConnectorTransport = rawTransport;
  const config: ConnectorConfig = { transport, url: validateRemoteUrl(pickString(record.url)) };
  const headers = normalizeStringMap(record.headers);
  if (headers) config.headers = headers;
  const timeout = typeof record.timeout === 'number' ? record.timeout : Number(record.timeout);
  if (Number.isFinite(timeout) && timeout > 0) config.timeout = timeout;
  return config;
}

function connectorToItem(record: ConnectorRecord): ExtensionItem {
  return {
    id: record.id,
    type: 'connector',
    name: record.name,
    rawName: record.rawName,
    description: record.description,
    enabled: record.enabled,
    sourceLabel: 'Configured on this computer',
    updatedAt: record.updatedAt,
    connector: {
      config: record.config,
      status: record.enabled ? 'configured' : 'disabled',
    },
  };
}

function mcpToItem(record: McpServerRecord): ExtensionItem {
  return {
    id: record.id,
    type: 'mcp',
    name: record.name,
    rawName: record.rawName,
    description: record.description,
    enabled: record.enabled,
    sourceLabel: 'Configured on this computer',
    updatedAt: record.updatedAt,
    mcp: {
      config: record.config,
      status: record.enabled ? 'configured' : 'disabled',
    },
  };
}

function entryToItem(record: ExtensionEntryRecord): ExtensionItem {
  return {
    id: record.id,
    type: 'extension',
    name: record.name,
    rawName: record.rawName,
    description: record.description || (record.kind === 'local' ? 'Local extension folder.' : 'Remote extension repository.'),
    enabled: record.enabled,
    sourceLabel: record.kind === 'local' ? 'Local' : 'Remote',
    version: record.version,
    location: record.location,
    updatedAt: record.updatedAt,
    extension: { kind: record.kind, location: record.location },
  };
}

function listMcpRecords(db: DatabaseSync): McpServerRecord[] {
  return listRecords<McpServerRecord>(db, MCP_COLLECTION);
}

function listEntryRecords(db: DatabaseSync): ExtensionEntryRecord[] {
  return listRecords<ExtensionEntryRecord>(db, ENTRY_COLLECTION);
}

function listConnectorRecords(db: DatabaseSync): ConnectorRecord[] {
  return listRecords<ConnectorRecord>(db, CONNECTOR_COLLECTION);
}

function findConnectorRecord(db: DatabaseSync, keys: { id?: string; name?: string }): ConnectorRecord | undefined {
  const records = listConnectorRecords(db);
  if (keys.id) return records.find((record) => record.id === keys.id);
  const name = keys.name?.trim().toLowerCase();
  if (!name) return undefined;
  return records.find((record) => record.rawName.toLowerCase() === name || record.name.toLowerCase() === name || record.id.toLowerCase() === name);
}

function findMcpRecord(db: DatabaseSync, keys: { id?: string; name?: string }): McpServerRecord | undefined {
  const records = listMcpRecords(db);
  if (keys.id) return records.find((record) => record.id === keys.id);
  const name = keys.name?.trim().toLowerCase();
  if (!name) return undefined;
  return records.find((record) => record.rawName.toLowerCase() === name || record.name.toLowerCase() === name || record.id.toLowerCase() === name);
}

function findEntryRecord(db: DatabaseSync, keys: { id?: string; name?: string }): ExtensionEntryRecord | undefined {
  const records = listEntryRecords(db);
  if (keys.id) return records.find((record) => record.id === keys.id);
  const name = keys.name?.trim().toLowerCase();
  if (!name) return undefined;
  return records.find((record) => record.rawName.toLowerCase() === name || record.name.toLowerCase() === name || record.id.toLowerCase() === name);
}

function parseSkillFrontmatter(raw: string): { fields: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.startsWith('---')) return { fields: {}, body: text };
  const lineEnd = text.indexOf('\n');
  if (lineEnd === -1) return { fields: {}, body: text };
  const closing = text.slice(lineEnd + 1).search(/^---\s*$/m);
  if (closing === -1) return { fields: {}, body: text };
  const block = text.slice(lineEnd + 1, lineEnd + 1 + closing);
  const closingLineEnd = text.slice(lineEnd + 1 + closing).indexOf('\n');
  const body = closingLineEnd === -1 ? '' : text.slice(lineEnd + 1 + closing + closingLineEnd + 1);
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value) fields[match[1].toLowerCase()] = value;
  }
  return { fields, body };
}

function firstBodyParagraph(body: string): string {
  for (const block of body.split(/\r?\n\s*\r?\n/)) {
    const paragraph = block
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .join(' ')
      .trim();
    if (paragraph) return paragraph.length > 240 ? `${paragraph.slice(0, 237)}...` : paragraph;
  }
  return '';
}

function findProjectRoot(start: string): string {
  let current = resolve(start);
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(current, '.git'))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(start);
}

function personalSkillDirectories(): string[] {
  const home = homedir();
  return [join(home, '.copilot', 'skills'), join(home, '.agents', 'skills'), join(home, '.claude', 'skills')].map((directory) => resolve(directory));
}

function isInsideRoot(target: string, root: string): boolean {
  const resolved = resolve(target);
  return resolved === root || resolved.startsWith(`${root}${sep}`);
}

function sanitizeFrontmatterValue(value: string): string {
  return value
    .replace(/\r?\n+/g, ' ')
    .replace(/^["']+|["']+$/g, '')
    .trim();
}

function serializeSkillFile(name: string, description: string, argumentHint: string | undefined, body: string): string {
  const lines = ['---', `name: ${sanitizeFrontmatterValue(name)}`];
  const safeDescription = sanitizeFrontmatterValue(description);
  if (safeDescription) lines.push(`description: ${safeDescription}`);
  if (argumentHint) lines.push(`argument-hint: ${sanitizeFrontmatterValue(argumentHint)}`);
  lines.push('---', '');
  return `${lines.join('\n')}${body}`;
}

function skillDirectories(): Array<{ source: SkillSource; directory: string }> {
  const roots: Array<{ source: SkillSource; directory: string }> = personalSkillDirectories().map((directory) => ({
    source: 'personal' as const,
    directory,
  }));
  const projectRoots = new Set<string>([findProjectRoot(process.cwd()), resolve(process.cwd())]);
  for (const root of projectRoots) {
    for (const folder of ['.github/skills', '.claude/skills', '.agents/skills']) {
      roots.push({ source: 'project', directory: join(root, ...folder.split('/')) });
    }
  }
  const seen = new Set<string>();
  return roots.filter((entry) => {
    const key = resolve(entry.directory).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return existsSync(entry.directory);
  });
}

function scanSkills(db: DatabaseSync): ExtensionItem[] {
  const prefs = readKv<Record<string, boolean>>(db, SKILL_PREFS_KEY, {});
  const items: ExtensionItem[] = [];
  const seenPaths = new Set<string>();
  for (const root of skillDirectories()) {
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>;
    try {
      entries = readdirSync(root.directory, { withFileTypes: true });
    } catch {
      continue;
    }
    const candidates: Array<{ file: string; folderName: string; path: string }> = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const folder = join(root.directory, entry.name);
        const skillFile = ['SKILL.md', 'skill.md'].map((file) => join(folder, file)).find((file) => existsSync(file));
        if (skillFile) candidates.push({ file: skillFile, folderName: entry.name, path: skillFile });
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') {
        candidates.push({ file: join(root.directory, entry.name), folderName: entry.name.replace(/\.md$/i, ''), path: join(root.directory, entry.name) });
      }
    }
    candidates.sort((a, b) => a.folderName.localeCompare(b.folderName));
    for (const candidate of candidates) {
      const normalizedPath = resolve(candidate.file);
      if (seenPaths.has(normalizedPath.toLowerCase())) continue;
      seenPaths.add(normalizedPath.toLowerCase());
      let raw = '';
      let modifiedAt: string | undefined;
      try {
        raw = readFileSync(candidate.file, 'utf8');
        modifiedAt = statSync(candidate.file).mtime.toISOString();
      } catch {
        continue;
      }
      const { fields, body } = parseSkillFrontmatter(raw);
      const name = fields.name?.trim() || candidate.folderName;
      const description = fields.description?.trim() || firstBodyParagraph(body);
      const rawName = slugify(name, 'skill');
      const hash = createHash('sha1').update(normalizedPath.toLowerCase()).digest('hex').slice(0, 8);
      const id = `skill-${root.source}-${rawName}-${hash}`;
      const envHint = fields['argument-hint']?.trim();
      items.push({
        id,
        type: 'skill',
        name,
        rawName,
        description,
        enabled: prefs[id] !== false,
        sourceLabel: root.source === 'personal' ? 'Personal' : 'Project',
        path: candidate.file,
        updatedAt: modifiedAt,
        skill: { source: root.source, path: candidate.file, ...(envHint ? { argumentHint: envHint } : {}), body: body.trim() },
      });
    }
  }
  return items;
}

function parseEntryKind(raw: unknown): ExtensionEntryKind {
  const value = pickString(raw).toLowerCase();
  if (value === 'local' || value === 'remote') return value;
  throw new ExtensionError('Choose whether the extension is local or remote.', 'invalid_request');
}

function validateEntryLocation(kind: ExtensionEntryKind, rawLocation: unknown): string {
  const location = pickString(rawLocation);
  if (!location) throw new ExtensionError('Enter the extension path or URL.', 'invalid_request');
  if (kind === 'local') {
    if (!existsSync(resolve(location))) throw new ExtensionError('Local extension path does not exist.', 'invalid_request');
    return location;
  }
  let parsed: URL;
  try {
    parsed = new URL(location);
  } catch {
    throw new ExtensionError('Enter a valid HTTP or HTTPS URL for a remote extension.', 'invalid_request');
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
    throw new ExtensionError('Enter a valid HTTP or HTTPS URL for a remote extension.', 'invalid_request');
  }
  return location;
}

function toMarketplaceRepository(raw: unknown): MarketplaceRepository | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const fullName = pickString(record.full_name);
  if (!fullName) return null;
  return {
    id: typeof record.id === 'number' ? record.id : 0,
    fullName,
    name: pickString(record.name) || fullName.split('/').at(-1) || fullName,
    description: typeof record.description === 'string' ? record.description : '',
    htmlUrl: pickString(record.html_url) || `https://github.com/${fullName}`,
    stars: typeof record.stargazers_count === 'number' ? record.stargazers_count : 0,
    topics: Array.isArray(record.topics) ? record.topics.filter((topic): topic is string => typeof topic === 'string') : [],
    updatedAt: pickString(record.updated_at) || undefined,
  };
}

export function registerCommands(registry: CommandRegistry, deps: Dependencies): void {
  const { db, broadcast } = deps;

  const notify = (event: string, payload: Record<string, unknown> = {}): void => {
    broadcast({ type: event, ...payload });
  };

  const listMcpItems = (): ExtensionItem[] => listMcpRecords(db).map(mcpToItem).sort((a, b) => a.name.localeCompare(b.name));
  const listEntryItems = (): ExtensionItem[] => listEntryRecords(db).map(entryToItem).sort((a, b) => a.name.localeCompare(b.name));

  const saveMcpServer = (params: Params, mode: 'auto' | 'create' | 'update' = 'auto') => {
    const existingKey = pickString(params.old_name ?? params.oldName);
    const existing =
      mode === 'create'
        ? undefined
        : findMcpRecord(db, {
            id: pickString(params.id) || undefined,
            name: existingKey || undefined,
          });
    if (mode === 'update' && !existing) throw new ExtensionError('MCP server not found.', 'not_found');
    const name = normalizeName(params.name, 'Name');
    const config = normalizeMcpConfig(params.config);
    const description = pickString(params.description);
    const rawName = slugify(name, 'server');
    const duplicate = listMcpRecords(db).find((record) => record.rawName === rawName && record.id !== existing?.id);
    if (duplicate) throw new ExtensionError('Name in use.', 'already_exists');
    const stamp = nowIso();
    const enabled = typeof params.enabled === 'boolean' ? params.enabled : (existing?.enabled ?? true);
    const record: McpServerRecord = {
      id: existing?.id ?? `mcp-${rawName}`,
      name,
      rawName,
      description: description || existing?.description || 'Custom MCP server.',
      config,
      enabled,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    upsertRecord(db, MCP_COLLECTION, record.id, record);
    const item = mcpToItem(record);
    notify('mcp_status', { event: existing ? 'server_updated' : 'server_added', server: item });
    notify('mcp_server_changed', { server: item });
    notify('extensions_changed', { item });
    return { server: item, item };
  };

  const removeMcpServer = (params: Params) => {
    const record = findMcpRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('MCP server not found.', 'not_found');
    deleteRecord(db, MCP_COLLECTION, record.id);
    notify('mcp_status', { event: 'server_removed', name: record.rawName });
    notify('extensions_changed', { removedId: record.id });
    return { ok: true, id: record.id, name: record.rawName };
  };

  const toggleMcpServer = (params: Params) => {
    const record = findMcpRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('MCP server not found.', 'not_found');
    const enabled = params.enabled !== false && params.disabled !== true;
    const updated: McpServerRecord = { ...record, enabled, updatedAt: nowIso() };
    upsertRecord(db, MCP_COLLECTION, updated.id, updated);
    const item = mcpToItem(updated);
    notify('mcp_status', { event: enabled ? 'server_enabled' : 'server_disabled', server: item });
    notify('mcp_server_changed', { server: item });
    notify('extensions_changed', { item });
    return { server: item, item };
  };

  registry.register(EXTENSION_COMMANDS.mcpListServers, () => ({ servers: listMcpItems() }));
  registry.register('list_mcp_config_servers', () => ({ servers: listMcpItems() }));
  registry.register(EXTENSION_COMMANDS.mcpSaveServer, (params) => saveMcpServer(params, 'auto'));
  registry.register('add_mcp_config_server', (params) => saveMcpServer(params, 'create'));
  registry.register('update_mcp_config_server', (params) => saveMcpServer(params, 'update'));
  registry.register(EXTENSION_COMMANDS.mcpRemoveServer, removeMcpServer);
  registry.register('remove_mcp_config_server', removeMcpServer);
  registry.register(EXTENSION_COMMANDS.mcpToggleServer, toggleMcpServer);

  const setServersEnabled = (params: Params, forced?: boolean) => {
    const names = Array.isArray(params.names)
      ? (params.names as unknown[]).map((value) => String(value))
      : typeof params.name === 'string'
        ? [params.name]
        : typeof params.id === 'string'
          ? [params.id]
          : [];
    const enabled = forced ?? (params.enabled !== false);
    const servers: ExtensionItem[] = [];
    for (const key of names) {
      const record = findMcpRecord(db, { id: key, name: key });
      if (!record) continue;
      const updated: McpServerRecord = { ...record, enabled, updatedAt: nowIso() };
      upsertRecord(db, MCP_COLLECTION, updated.id, updated);
      servers.push(mcpToItem(updated));
    }
    notify('mcp_status', { event: enabled ? 'servers_enabled' : 'servers_disabled', names });
    notify('extensions_changed', { servers });
    return { servers, ok: true };
  };
  registry.register('mcp_set_servers_enabled', (params) => setServersEnabled(params));
  registry.register('enable_mcp_config_servers', (params) => setServersEnabled(params, true));
  registry.register('disable_mcp_config_servers', (params) => setServersEnabled(params, false));

  registry.register(EXTENSION_COMMANDS.refreshMcpStatus, () => {
    const servers = listMcpItems();
    notify('mcp_status', { event: 'refreshed', servers });
    return { servers };
  });
  registry.register('check_mcp_reauth', (params) => {
    const record = findMcpRecord(db, { name: pickString(params.name ?? params.serverName) || undefined });
    if (!record) throw new ExtensionError('MCP server not found.', 'not_found');
    return { server: mcpToItem(record), reauthRequired: false };
  });
  registry.register(EXTENSION_COMMANDS.subscribeMcpStatus, (_params, ctx) => {
    ctx.send({ type: 'mcp_status', event: 'subscribed', servers: listMcpItems() });
    return { subscribed: true };
  });
  registry.register(EXTENSION_COMMANDS.unsubscribeMcpStatus, () => ({ subscribed: false }));

  const skillsList = () => ({ skills: scanSkills(db) });
  registry.register(EXTENSION_COMMANDS.skillsList, skillsList);
  registry.register('list_skills', skillsList);
  registry.register('list_global_skills', () => ({ skills: scanSkills(db).filter((skill) => skill.skill?.source === 'personal') }));

  const setSkillEnabled = (params: Params, enabled: boolean) => {
    const key = pickString(params.id ?? params.name ?? params.rawName);
    const skill = scanSkills(db).find((item) => item.id === key || item.rawName === key || item.name.toLowerCase() === key.toLowerCase());
    if (!skill) throw new ExtensionError('Skill not found.', 'not_found');
    const prefs = readKv<Record<string, boolean>>(db, SKILL_PREFS_KEY, {});
    prefs[skill.id] = enabled;
    writeKv(db, SKILL_PREFS_KEY, prefs);
    const updated: ExtensionItem = { ...skill, enabled };
    notify('skills_changed', { skill: updated });
    notify('extensions_changed', { item: updated });
    return { skill: updated, item: updated };
  };
  registry.register(EXTENSION_COMMANDS.skillsSetEnabled, (params) => setSkillEnabled(params, params.enabled !== false && params.disabled !== true));
  registry.register('set_skill_disabled', (params) => setSkillEnabled(params, params.disabled === false));

  const findSkill = (params: Params): ExtensionItem => {
    const key = pickString(params.id ?? params.name ?? params.rawName);
    const skill = scanSkills(db).find((item) => item.id === key || item.rawName === key || item.name.toLowerCase() === key.toLowerCase());
    if (!skill) throw new ExtensionError('Skill not found.', 'not_found');
    return skill;
  };

  const deleteSkill = (params: Params) => {
    const skill = findSkill(params);
    if (skill.skill?.source !== 'personal') {
      throw new ExtensionError('Only personal skills can be deleted from the app. Remove project skill files from the repository instead.', 'forbidden');
    }
    const skillPath = skill.skill.path;
    const roots = personalSkillDirectories();
    const personalRoot = roots.find((root) => isInsideRoot(skillPath, root));
    if (!personalRoot) throw new ExtensionError('Skill is outside the personal skill directories.', 'forbidden');
    const folder = dirname(skillPath);
    if (resolve(folder) === personalRoot) {
      rmSync(skillPath, { force: true });
    } else {
      rmSync(folder, { recursive: true, force: true });
    }
    const prefs = readKv<Record<string, boolean>>(db, SKILL_PREFS_KEY, {});
    if (skill.id in prefs) {
      delete prefs[skill.id];
      writeKv(db, SKILL_PREFS_KEY, prefs);
    }
    notify('skills_changed', { removed: skill.id });
    notify('extensions_changed', { removedId: skill.id });
    return { ok: true, id: skill.id, path: skillPath };
  };
  registry.register(EXTENSION_COMMANDS.skillsDelete, deleteSkill);
  registry.register('delete_personal_skill', deleteSkill);

  const saveSkill = (params: Params) => {
    const existing = params.id ? findSkill(params) : undefined;
    if (existing && existing.skill?.source !== 'personal') {
      throw new ExtensionError('Only personal skills can be edited from the app.', 'forbidden');
    }
    const name = normalizeName(params.name ?? existing?.name, 'Name');
    const description = pickString(params.description) || existing?.description || '';
    const argumentHint = pickString(params.argument_hint ?? params.argumentHint) || existing?.skill?.argumentHint;
    const body = typeof params.body === 'string' && params.body.trim().length > 0 ? `${params.body.replace(/^\r?\n+/, '')}\n` : '';
    const root = personalSkillDirectories()[0];
    const rawName = slugify(name, 'skill');
    let target: string;
    if (existing?.skill?.path) {
      target = resolve(existing.skill.path);
      if (!isInsideRoot(target, root)) throw new ExtensionError('Skill is outside the personal skill directories.', 'forbidden');
    } else {
      const duplicate = scanSkills(db).find((item) => item.rawName === rawName);
      if (duplicate) throw new ExtensionError('Name in use.', 'already_exists');
      target = join(root, rawName, 'SKILL.md');
    }
    mkdirSync(dirname(target), { recursive: true });
    const fallbackBody = body || `# ${name}\n\n${description}\n`;
    writeFileSync(target, serializeSkillFile(name, description, argumentHint, fallbackBody), 'utf8');
    const updated = scanSkills(db).find((item) => resolve(item.skill?.path ?? '') === target);
    if (!updated) throw new ExtensionError('Skill could not be saved.', 'internal_error');
    notify('skills_changed', { skill: updated });
    notify('extensions_changed', { item: updated });
    return { skill: updated, item: updated };
  };
  registry.register('skills_save', saveSkill);
  registry.register('save_personal_skill', saveSkill);

  const saveEntry = (params: Params, mode: 'auto' | 'create' = 'auto') => {
    const rawId = pickString(params.id) || undefined;
    const existingKey = pickString(params.old_name ?? params.oldName);
    const existing =
      mode === 'create'
        ? undefined
        : findEntryRecord(db, {
            id: rawId,
            name: existingKey || undefined,
          });
    const name = normalizeName(params.name ?? params.title, 'Name');
    const kind = parseEntryKind(params.kind ?? (pickString(params.source).match(/^https?:\/\//i) ? 'remote' : 'local'));
    const location = validateEntryLocation(kind, params.location ?? params.source ?? params.url);
    const description = pickString(params.description);
    const version = pickString(params.version);
    const rawName = slugify(name, 'extension');
    const duplicate = listEntryRecords(db).find((record) => record.rawName === rawName && record.id !== existing?.id);
    if (duplicate) throw new ExtensionError('Name in use.', 'already_exists');
    const stamp = nowIso();
    const enabled = typeof params.enabled === 'boolean' ? params.enabled : (existing?.enabled ?? true);
    const record: ExtensionEntryRecord = {
      id: existing?.id ?? `ext-${rawName}`,
      name,
      rawName,
      kind,
      location,
      description,
      ...(version ? { version } : {}),
      enabled,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    upsertRecord(db, ENTRY_COLLECTION, record.id, record);
    const item = entryToItem(record);
    notify('extensions_changed', { item });
    return { entry: item, item };
  };

  const removeEntry = (params: Params) => {
    const record = findEntryRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('Extension not found.', 'not_found');
    deleteRecord(db, ENTRY_COLLECTION, record.id);
    notify('extensions_changed', { removedId: record.id });
    return { ok: true, id: record.id };
  };

  const toggleEntry = (params: Params) => {
    const record = findEntryRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('Extension not found.', 'not_found');
    const enabled = params.enabled !== false && params.disabled !== true;
    const updated: ExtensionEntryRecord = { ...record, enabled, updatedAt: nowIso() };
    upsertRecord(db, ENTRY_COLLECTION, updated.id, updated);
    const item = entryToItem(updated);
    notify('extensions_changed', { item });
    return { entry: item, item };
  };

  const entriesList = () => ({ entries: listEntryItems() });
  registry.register(EXTENSION_COMMANDS.entriesList, entriesList);
  registry.register('list_agent_extensions', () => ({ extensions: listEntryItems() }));
  registry.register('plugins_list', () => ({ plugins: listEntryItems() }));
  registry.register('list_plugins', () => ({ plugins: listEntryItems() }));
  registry.register(EXTENSION_COMMANDS.entrySave, (params) => saveEntry(params, 'auto'));
  registry.register('plugins_install', (params) =>
    saveEntry({ ...params, name: params.name ?? pickString(params.source).split('/').at(-1) }, 'create'),
  );
  registry.register('install_plugin', (params) =>
    saveEntry({ ...params, name: params.name ?? pickString(params.source).split('/').at(-1) }, 'create'),
  );
  registry.register(EXTENSION_COMMANDS.entryRemove, removeEntry);
  registry.register('plugins_uninstall', removeEntry);
  registry.register('uninstall_plugin', removeEntry);
  registry.register(EXTENSION_COMMANDS.entrySetEnabled, toggleEntry);

  const setEntriesEnabled = (params: Params, forced?: boolean) => {
    const names = Array.isArray(params.names)
      ? (params.names as unknown[]).map((value) => String(value))
      : typeof params.name === 'string'
        ? [params.name]
        : typeof params.id === 'string'
          ? [params.id]
          : [];
    const enabled = forced ?? (params.enabled !== false);
    const entries: ExtensionItem[] = [];
    for (const key of names) {
      const record = findEntryRecord(db, { id: key, name: key });
      if (!record) continue;
      const updated: ExtensionEntryRecord = { ...record, enabled, updatedAt: nowIso() };
      upsertRecord(db, ENTRY_COLLECTION, updated.id, updated);
      entries.push(entryToItem(updated));
    }
    notify('extensions_changed', { items: entries });
    return { entries, plugins: entries };
  };
  registry.register('plugins_set_enabled', (params) => setEntriesEnabled(params));
  registry.register('enable_plugins', (params) => setEntriesEnabled(params, true));
  registry.register('disable_plugins', (params) => setEntriesEnabled(params, false));

  const listConnectorItems = (): ExtensionItem[] => listConnectorRecords(db).map(connectorToItem).sort((a, b) => a.name.localeCompare(b.name));

  const saveConnector = (params: Params, mode: 'auto' | 'create' | 'update' = 'auto') => {
    const existingKey = pickString(params.old_name ?? params.oldName);
    const existing =
      mode === 'create'
        ? undefined
        : findConnectorRecord(db, { id: pickString(params.id) || undefined, name: existingKey || undefined });
    if (mode === 'update' && !existing) throw new ExtensionError('Connector not found.', 'not_found');
    const name = normalizeName(params.name, 'Name');
    const config = normalizeConnectorConfig(params.config);
    const description = pickString(params.description);
    const rawName = slugify(name, 'connector');
    const duplicate = listConnectorRecords(db).find((record) => record.rawName === rawName && record.id !== existing?.id);
    if (duplicate) throw new ExtensionError('Name in use.', 'already_exists');
    const stamp = nowIso();
    const enabled = typeof params.enabled === 'boolean' ? params.enabled : (existing?.enabled ?? true);
    const record: ConnectorRecord = {
      id: existing?.id ?? `connector-${rawName}`,
      name,
      rawName,
      description: description || existing?.description || 'Custom connector.',
      config,
      enabled,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    upsertRecord(db, CONNECTOR_COLLECTION, record.id, record);
    const item = connectorToItem(record);
    notify('connectors_changed', { event: existing ? 'connector_updated' : 'connector_added', connector: item });
    notify('extensions_changed', { item });
    return { connector: item, item };
  };

  const removeConnector = (params: Params) => {
    const record = findConnectorRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('Connector not found.', 'not_found');
    deleteRecord(db, CONNECTOR_COLLECTION, record.id);
    notify('connectors_changed', { event: 'connector_removed', id: record.id });
    notify('extensions_changed', { removedId: record.id });
    return { ok: true, id: record.id, name: record.rawName };
  };

  const toggleConnector = (params: Params) => {
    const record = findConnectorRecord(db, {
      id: pickString(params.id) || undefined,
      name: pickString(params.name ?? params.rawName) || undefined,
    });
    if (!record) throw new ExtensionError('Connector not found.', 'not_found');
    const enabled = params.enabled !== false && params.disabled !== true;
    const updated: ConnectorRecord = { ...record, enabled, updatedAt: nowIso() };
    upsertRecord(db, CONNECTOR_COLLECTION, updated.id, updated);
    const item = connectorToItem(updated);
    notify('connectors_changed', { event: enabled ? 'connector_enabled' : 'connector_disabled', connector: item });
    notify('extensions_changed', { item });
    return { connector: item, item };
  };

  registry.register(EXTENSION_COMMANDS.connectorSave, (params) => saveConnector(params, 'auto'));
  registry.register(EXTENSION_COMMANDS.connectorRemove, removeConnector);
  registry.register(EXTENSION_COMMANDS.connectorToggle, toggleConnector);
  registry.register('connect_connector', (params) => toggleConnector({ ...params, enabled: true }));
  registry.register('disconnect_connector', (params) => toggleConnector({ ...params, enabled: false }));
  registry.register('connectors_connect', (params) => toggleConnector({ ...params, enabled: true }));
  registry.register('connectors_disconnect', (params) => toggleConnector({ ...params, enabled: false }));

  const connectorsResponse = (): ConnectorsResponse => {
    const connectors = listConnectorItems();
    return { connectors, plugins: connectors, note: connectors.length > 0 ? '' : CONNECTORS_UNAVAILABLE_NOTE };
  };
  registry.register(EXTENSION_COMMANDS.connectorsList, connectorsResponse);
  registry.register('list_connector_plugins', (_params, ctx) => {
    const response = connectorsResponse();
    ctx.send({ type: 'connector_plugins', plugins: response.plugins, note: response.note });
    return response;
  });

  registry.register(EXTENSION_COMMANDS.extensionsList, (params) => {
    let items = [...listMcpItems(), ...scanSkills(db), ...listEntryItems(), ...listConnectorItems()];
    const type = pickString(params.type);
    if (type) items = items.filter((item) => item.type === type);
    if (params.enabled === true) items = items.filter((item) => item.enabled);
    return { items };
  });

  const findAnyItem = (params: Params): ExtensionItem | undefined => {
    const id = pickString(params.id) || undefined;
    const name = pickString(params.name ?? params.rawName).toLowerCase() || undefined;
    const all = [...listMcpItems(), ...scanSkills(db), ...listEntryItems(), ...listConnectorItems()];
    return all.find((item) => (id && item.id === id) || (name && (item.rawName.toLowerCase() === name || item.name.toLowerCase() === name)));
  };

  registry.register('extensions_set_enabled', (params) => {
    const item = findAnyItem(params);
    if (!item) throw new ExtensionError('Extension not found.', 'not_found');
    const enabled = params.enabled !== false;
    if (item.type === 'mcp') return toggleMcpServer({ id: item.id, enabled });
    if (item.type === 'extension') return toggleEntry({ id: item.id, enabled });
    if (item.type === 'connector') return toggleConnector({ id: item.id, enabled });
    return setSkillEnabled({ id: item.id }, enabled);
  });

  registry.register('extensions_install', (params) => {
    const item = findAnyItem(params);
    if (!item) throw new ExtensionError('Extension not found.', 'not_found');
    if (item.type === 'mcp') return toggleMcpServer({ id: item.id, enabled: true });
    if (item.type === 'extension') return toggleEntry({ id: item.id, enabled: true });
    if (item.type === 'connector') return toggleConnector({ id: item.id, enabled: true });
    return setSkillEnabled({ id: item.id }, true);
  });

  registry.register('extensions_uninstall', (params) => {
    const item = findAnyItem(params);
    if (!item) throw new ExtensionError('Extension not found.', 'not_found');
    if (item.type === 'mcp') return removeMcpServer({ id: item.id });
    if (item.type === 'extension') return removeEntry({ id: item.id });
    if (item.type === 'connector') return removeConnector({ id: item.id });
    if (item.type === 'skill') return deleteSkill({ id: item.id });
    throw new ExtensionError('Extension not found.', 'not_found');
  });

  registry.register(EXTENSION_COMMANDS.marketplaceSearch, async (params) => {
    const query = pickString(params.query).slice(0, 200);
    const rawPage = Number(params.page);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(Math.floor(rawPage), 50) : 1;
    const client = getGithubClient({ db });
    if (!client.getActiveAccount()?.token) {
      throw new ExtensionError('Sign in to GitHub to search the marketplace.', 'authorization_required');
    }
    const searchQuery = [MARKETPLACE_SEARCH_TOPIC, query].filter(Boolean).join(' ');
    try {
      const response = await client.request<{ items?: unknown[]; total_count?: number }>({
        path: '/search/repositories',
        query: { q: searchQuery, sort: 'stars', order: 'desc', per_page: MARKETPLACE_PAGE_SIZE, page },
      });
      const items = (response.data.items ?? [])
        .map(toMarketplaceRepository)
        .filter((repository): repository is MarketplaceRepository => repository !== null);
      const total = typeof response.data.total_count === 'number' ? response.data.total_count : items.length;
      return { items, page, hasMore: page * MARKETPLACE_PAGE_SIZE < total && items.length === MARKETPLACE_PAGE_SIZE };
    } catch (error) {
      const code = typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : 'github_error';
      const message = error instanceof Error ? error.message : 'GitHub request failed.';
      if (code === 'github_unauthorized') throw new ExtensionError('Sign in to GitHub to search the marketplace.', 'authorization_required');
      throw new ExtensionError(message, code);
    }
  });
}

export default registerCommands;
