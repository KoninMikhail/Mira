/** How long to treat "no pipeline yet" as "still starting" after enqueue. */
export const CI_GRACE_MS = 60_000;

/** How long to wait on required jobs before reviewing anyway. */
export const CI_WAIT_TIMEOUT_MS = 25 * 60 * 1000;

/** Worker re-enqueue delay while waiting (composition root). */
export const CI_RETRY_MS = 30_000;

/** Cap how many failed-job logs we inject into the prompt. */
export const CI_FAILURE_JOB_CAP = 3;

/** Last N characters of a job trace (full logs are huge and noisy). */
export const CI_TRACE_MAX_CHARS = 4_000;
