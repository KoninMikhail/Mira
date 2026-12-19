/** One CI job as Mira sees it (VCS-agnostic; GitLab `when`/`allow_failure` mapped here). */
export interface CiJob {
  /** VCS job id; used to fetch traces for failed required jobs. */
  id: number;
  name: string;
  status: string;
  /** Scheduler: `on_success`, `manual`, `always`, … */
  when: string;
  allowFailure: boolean;
}
