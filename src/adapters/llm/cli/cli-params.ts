export interface CliParams {
  command: string[];
  keyEnv?: string;
  env: Record<string, string>;
  cwd: 'workspace' | 'scratch';
}
