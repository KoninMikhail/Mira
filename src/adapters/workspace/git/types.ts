export interface WorkspaceGcFs {
  readdir(dir: string): Promise<string[]>;
  stat(filePath: string): Promise<{ mtimeMs: number }>;
  rm(filePath: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>;
}
