/** True when `url` is the operator MCP path, ignoring the query string. */
export function isOperatorMcpPath(url: string | undefined): boolean {
  if (url === undefined)
    return false;

  return url.split('?')[0] === '/mcp';
}
