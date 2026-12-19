export interface PgQueryResult<R> {
  rows: R[];
}

export interface PgPoolLike {
  query<R = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<PgQueryResult<R>>;
}

export interface PostgresStateStoreOptions {
  pool: PgPoolLike;
}
