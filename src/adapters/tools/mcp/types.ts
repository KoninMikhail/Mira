export interface McpListedTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpSession {
  listTools(): Promise<readonly McpListedTool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
  close(): Promise<void>;
}

export interface McpSessionBinding {
  server: string;
  session: McpSession;
  /** Remote tool names. Unset means every listed tool. */
  allow?: readonly string[];
}
