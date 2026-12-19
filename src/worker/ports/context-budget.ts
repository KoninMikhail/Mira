/** How diff size is estimated for chunking. */
export type ContextBudgetEstimate = 'bytes' | 'tokenizer';

/** Diff budget per model call. */
export interface ContextBudget {
  maxChunkTokens: number;
  estimate: ContextBudgetEstimate;
}
