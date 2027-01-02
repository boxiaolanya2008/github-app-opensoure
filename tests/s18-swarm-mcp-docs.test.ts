import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function exists(rel: string): boolean {
  return fs.existsSync(path.join(ROOT, rel));
}

const TOOL_NAMES = ['spawn_subagent', 'send_agent_message', 'list_agents', 'wait_agent', 'cancel_agent'];
const LIMIT_NAMES = [
  'SWARM_MAX_DEPTH',
  'DEFAULT_WAIT_TIMEOUT_MS',
  'MAX_WAIT_TIMEOUT_MS',
  'WAIT_POLL_INTERVAL_MS',
  'MAX_TOOL_ROUNDS',
  'MAX_TOOL_OUTPUT_CHARS',
  'SWARM_MAX_AGENTS',
  'SWARM_MAX_MESSAGE_CHARS',
];

describe('S18 sub-agent tools MCP documentation', () => {
  it('ships research and subsystem docs 103', () => {
    for (const rel of ['docs/research/103-swarm-tools-mcp.md', 'docs/subsystems/103-swarm-tools-mcp.md']) {
      expect(exists(rel), rel).toBe(true);
    }
  });

  it('documents every sub-agent tool name and its JSON parameters', () => {
    const research = read('docs/research/103-swarm-tools-mcp.md');
    const subsystem = read('docs/subsystems/103-swarm-tools-mcp.md');
    for (const name of TOOL_NAMES) {
      expect(research, `research missing ${name}`).toContain(name);
      expect(subsystem, `subsystem missing ${name}`).toContain(name);
    }
    expect(research).toContain('SWARM_TOOL_NAMES');
    for (const field of ['"agent_id"', 'timeout_ms', 'model_id', 'prompt', 'role']) {
      expect(research).toContain(field);
    }
  });

  it('maps the protocol onto MCP tools/list, tools/call and CallToolResult shapes', () => {
    const research = read('docs/research/103-swarm-tools-mcp.md');
    const subsystem = read('docs/subsystems/103-swarm-tools-mcp.md');
    for (const token of ['tools/list', 'tools/call', 'inputSchema', 'input_schema', 'CallToolResult', 'ToolResult', 'isError']) {
      expect(research, `research missing ${token}`).toContain(token);
    }
    expect(research).toContain('TOOL_DEFINITIONS');
    expect(research).toContain('ANTHROPIC_TOOL_DEFINITIONS');
    expect(research).toContain('FALLBACK_TOOL_DEFINITIONS');
    expect(research).toContain('executeSwarmTool');
    expect(subsystem).toContain('tools/call');
    expect(subsystem).toContain('input_schema');
    expect(subsystem).toContain('executeSwarmTool');
  });

  it('names the safety limit constants', () => {
    const research = read('docs/research/103-swarm-tools-mcp.md');
    const subsystem = read('docs/subsystems/103-swarm-tools-mcp.md');
    for (const name of LIMIT_NAMES) {
      expect(research, `research missing ${name}`).toContain(name);
    }
    for (const name of ['SWARM_MAX_DEPTH', 'DEFAULT_WAIT_TIMEOUT_MS', 'MAX_WAIT_TIMEOUT_MS', 'WAIT_POLL_INTERVAL_MS', 'MAX_TOOL_OUTPUT_CHARS']) {
      expect(subsystem, `subsystem missing ${name}`).toContain(name);
    }
  });

  it('records that the engine tool round limit was removed', () => {
    const research = read('docs/research/103-swarm-tools-mcp.md');
    const subsystem = read('docs/subsystems/103-swarm-tools-mcp.md');
    for (const doc of [research, subsystem]) {
      expect(doc).toContain('无上限');
    }
    const engine = read('backend/src/engine/index.ts');
    expect(engine).not.toContain('MAX_TOOL_ROUNDS');
    expect(engine).not.toContain('TOOL_ROUND_LIMIT_SUMMARY_INSTRUCTION');
    expect(engine).toContain('for (;;)');
  });

  it('matches the sub-agent source constants', () => {
    const sharedSwarm = exists('shared/src/domain/swarm.ts');
    const swarmTools = exists('backend/src/engine/swarmTools.ts');
    if (!sharedSwarm && !swarmTools) {
      expect(exists('backend/src/agent/tools.ts')).toBe(true);
      return;
    }
    if (sharedSwarm) {
      const source = read('shared/src/domain/swarm.ts');
      expect(source).toContain('SWARM_MAX_DEPTH');
      for (const name of TOOL_NAMES) expect(source).toContain(name);
    }
    if (swarmTools) {
      const source = read('backend/src/engine/swarmTools.ts');
      expect(source).toContain('DEFAULT_WAIT_TIMEOUT_MS');
      expect(source).toContain('MAX_WAIT_TIMEOUT_MS');
      expect(source).toContain('WAIT_POLL_INTERVAL_MS');
      expect(source).toContain('executeSwarmTool');
      for (const name of TOOL_NAMES) expect(source).toContain(name);
    }
  });

  it('exposes the sub-agent tools in the fallback definition list', () => {
    const fallback = read('backend/src/engine/toolsFallback.ts');
    if (!fallback.includes('spawn_subagent')) return;
    for (const name of TOOL_NAMES) expect(fallback, `fallback missing ${name}`).toContain(`'${name}'`);
  });
});
