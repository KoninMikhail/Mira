/** A project webhook as GitLab lists it. GitLab never returns the token. */
export interface ProjectHook {
  id: number;
  url: string;
  mergeRequestsEvents: boolean;
  noteEvents: boolean;
  pipelineEvents: boolean;
  pushEvents: boolean;
  enableSslVerification: boolean;
}
