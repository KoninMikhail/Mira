/**
 * Parse the pack.yml mcp list. Values are checked, not resolved: ${MIRA_MCP_*} references stay as
 * text.
 */
import { isPlainObject } from 'es-toolkit';

import {
  HarnessError,
  type McpHttpServerSpec,
  type McpServerSpec,
  type McpStdioServerSpec,
} from '../ports/index.ts';

const MCP_SERVER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const MCP_REF_PATTERN = /\$\{([^}]*)\}/g;
const MCP_REF_NAME_PATTERN = /^MIRA_MCP_[A-Z0-9_]+$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STDIO_KEYS = ['name', 'transport', 'command', 'args', 'env', 'tools'];
const HTTP_KEYS = ['name', 'transport', 'url', 'headers', 'tools'];

export function parseMcpServers(where: string, value: unknown): McpServerSpec[] {
  if (!Array.isArray(value))
    throw new HarnessError(`${where}: mcp must be a list`);
  const servers = value.map((item, index) => parseServer(where, item, index));
  const seen = new Set<string>();
  for (const server of servers) {
    if (seen.has(server.name))
      throw new HarnessError(`${where}: mcp: duplicate server name "${server.name}"`);
    seen.add(server.name);
  }
  return servers;
}

function parseServer(where: string, value: unknown, index: number): McpServerSpec {
  const path = `mcp[${String(index)}]`;
  if (!isPlainObject(value))
    throw new HarnessError(`${where}: ${path} must be a mapping`);
  const name = readName(where, value, path);
  if (value['transport'] === 'stdio')
    return parseStdio(where, value, path, name);
  if (value['transport'] === 'http')
    return parseHttp(where, value, path, name);
  throw new HarnessError(`${where}: ${path}.transport must be stdio or http`);
}

function readName(where: string, record: Record<string, unknown>, path: string): string {
  const name = record['name'];
  if (typeof name === 'string' && MCP_SERVER_NAME_PATTERN.test(name))
    return name;
  throw new HarnessError(
    `${where}: ${path}.name must be a letter followed by up to 31 letters, digits, "_" or "-"`,
  );
}

function rejectUnknown(
  where: string,
  record: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
): void {
  const extra = Object.keys(record).find((key) => !allowed.includes(key));
  if (extra !== undefined)
    throw new HarnessError(`${where}: ${path}: unknown key "${extra}"`);
}

function parseStdio(
  where: string,
  record: Record<string, unknown>,
  path: string,
  name: string,
): McpStdioServerSpec {
  rejectUnknown(where, record, STDIO_KEYS, path);
  const server: McpStdioServerSpec = {
    name,
    transport: 'stdio',
    command: readCommand(where, record, path),
    args: readArgs(where, record, path),
    env: readEnv(where, record, path),
  };
  checkRefs(where, `${path}.env`, server.env);
  const tools = readTools(where, record, path);
  if (tools)
    server.tools = tools;
  return server;
}

function parseHttp(
  where: string,
  record: Record<string, unknown>,
  path: string,
  name: string,
): McpHttpServerSpec {
  rejectUnknown(where, record, HTTP_KEYS, path);
  const server: McpHttpServerSpec = {
    name,
    transport: 'http',
    url: readUrl(where, record, path),
    headers: readHeaders(where, record, path),
  };
  checkRefs(where, `${path}.headers`, server.headers);
  const tools = readTools(where, record, path);
  if (tools)
    server.tools = tools;
  return server;
}

function readCommand(where: string, record: Record<string, unknown>, path: string): string {
  const command = record['command'];
  if (typeof command === 'string' && command.trim() !== '')
    return command;
  throw new HarnessError(`${where}: ${path}.command must be a non-empty string`);
}

function readArgs(where: string, record: Record<string, unknown>, path: string): readonly string[] {
  if (record['args'] === undefined)
    return [];
  return readStringList(where, record['args'], `${path}.args must be a list of strings`);
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function readStringList(where: string, value: unknown, error: string): readonly string[] {
  if (!isStringList(value))
    throw new HarnessError(`${where}: ${error}`);
  return value;
}

function readEnv(
  where: string,
  record: Record<string, unknown>,
  path: string,
): Record<string, string> {
  if (record['env'] === undefined)
    return {};
  return readStringMap(
    where,
    record['env'],
    `${path}.env must map variable names to strings`,
    (key) => ENV_NAME.test(key),
  );
}

function readHeaders(
  where: string,
  record: Record<string, unknown>,
  path: string,
): Record<string, string> {
  if (record['headers'] === undefined)
    return {};
  return readStringMap(
    where,
    record['headers'],
    `${path}.headers must map names to strings`,
    (key) => key !== '',
  );
}

function readStringMap(
  where: string,
  value: unknown,
  error: string,
  nameOk: (key: string) => boolean,
): Record<string, string> {
  if (!isPlainObject(value))
    throw new HarnessError(`${where}: ${error}`);
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!nameOk(key) || typeof item !== 'string')
      throw new HarnessError(`${where}: ${error}`);
    result[key] = item;
  }
  return result;
}

function readTools(
  where: string,
  record: Record<string, unknown>,
  path: string,
): readonly string[] | undefined {
  if (!Object.hasOwn(record, 'tools'))
    return undefined;
  const error = `${path}.tools must be a non-empty list of tool names`;
  const value = record['tools'];
  if (!Array.isArray(value) || value.length === 0)
    throw new HarnessError(`${where}: ${error}`);
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0)
      throw new HarnessError(`${where}: ${error}`);
    names.push(item);
  }
  return names;
}

function readUrl(where: string, record: Record<string, unknown>, path: string): string {
  const url = record['url'];
  if (typeof url === 'string' && isHttpUrl(url))
    return url;
  throw new HarnessError(`${where}: ${path}.url must be an http(s) URL`);
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function checkRefs(where: string, path: string, map: Readonly<Record<string, string>>): void {
  for (const [key, text] of Object.entries(map))
    for (const match of text.matchAll(MCP_REF_PATTERN)) {
      const name = match[1] ?? '';
      if (!MCP_REF_NAME_PATTERN.test(name))
        throw new HarnessError(
          `${where}: ${path}.${key}: "${match[0]}" is not allowed; use \${MIRA_MCP_<NAME>}`,
        );
    }
}
