export const METRIC_NAMES = {
  intentRoutesTotal: 'intent_routes_total',
  intentFeedbackTotal: 'intent_feedback_total',
  reviewsTotal: 'reviews_total',
  reviewDurationSeconds: 'review_duration_seconds',
  engineErrorsTotal: 'engine_errors_total',
  reviewUnitsTotal: 'review_units_total',
  tokensUsedTotal: 'tokens_used_total',
} as const;

export type MetricName = (typeof METRIC_NAMES)[keyof typeof METRIC_NAMES];
