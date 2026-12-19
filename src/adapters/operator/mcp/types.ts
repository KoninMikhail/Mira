/**
 * Optional filters for status reads. `limit` is clamped to 1..100 by the adapter
 * when the caller sets it. Omitted `limit` is left for the query's own default.
 */
export interface ReviewStatusFilter {
  projectId?: string;
  mrIid?: number;
  verdict?: string;
  severity?: string;
  category?: string;
  limit?: number;
}
