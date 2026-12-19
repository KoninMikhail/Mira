const FUNCTION_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function functionName(server: string, tool: string): string {
  const name = `${server}__${tool}`.replaceAll(/[^A-Za-z0-9_-]/g, '_');

  if (!FUNCTION_NAME.test(name))
    throw new Error(`MCP tool name is too long or not a function name: ${server}__${tool}`);

  return name;
}
