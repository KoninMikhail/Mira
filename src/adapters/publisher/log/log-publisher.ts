/**
 * `LogPublisher` — the dry-run `Publisher`. It emits a structured summary of a
 * review (verdict, severity tally, each finding, degradations) to the
 * observability logger and does not write to the MR.
 */
import type { Finding } from '../../../contracts/worker/index.ts';
import { orderFindings } from '../../../core/findings/index.ts';
import type { PublishInput, Publisher } from '../../../core/ports/index.ts';
import type { Logger } from '../../../observability/index.ts';
import { countBySeverity } from '../count-by-severity.ts';

export interface LogPublisherOptions {
  logger: Logger;
}

export class LogPublisher implements Publisher {
  readonly #logger: Logger;

  constructor(options: LogPublisherOptions) {
    this.#logger = options.logger;
  }

  publish(input: PublishInput): Promise<void> {
    const { job, result } = input;
    const log = this.#logger.child({
      project_id: job.projectId,
      mr_iid: job.mrIid,
      head_sha: job.headSha,
      dry_run: true,
    });

    log.info('review.summary', {
      verdict: result.verdict,
      ...(input.readiness && { readiness: input.readiness }),
      findings_total: result.findings.length,
      by_severity: countBySeverity(result.findings),
      summary: result.summary,
    });

    for (const finding of orderFindings(result.findings))
      log.info('review.finding', toFindingFields(finding));

    if (result.degradations && result.degradations.length > 0)
      log.warn('review.degraded', { degradations: result.degradations });

    return Promise.resolve();
  }
}

function toFindingFields(finding: Finding): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    severity: finding.severity,
    category: finding.category,
    file: finding.filePath,
    message: finding.message,
  };

  if (finding.lineStart !== undefined)
    fields['line_start'] = finding.lineStart;

  if (finding.lineEnd !== undefined)
    fields['line_end'] = finding.lineEnd;

  if (finding.suggestion !== undefined)
    fields['suggestion'] = finding.suggestion;

  if (finding.confidence)
    fields['confidence'] = finding.confidence;

  return fields;
}
