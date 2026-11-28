import { AppService } from '@/types/system';

/**
 * Shared access to enrichment.db (Data dir): ratings, stored service responses,
 * your own ratings and written texts. Included in Readest backups.
 */
const DB_SCHEMA = 'enrichment';
const DB_PATH = 'enrichment.db';

export type EnrichmentDb = Awaited<ReturnType<AppService['openDatabase']>>;

// One open at a time: on the web the database is an OPFS file that allows a single
// access handle, so a second concurrent open fails (NoModificationAllowedError).
let dbQueue: Promise<unknown> = Promise.resolve();

export const withDb = <T>(
  appService: AppService,
  fn: (db: EnrichmentDb) => Promise<T>,
): Promise<T> => {
  const run = dbQueue.then(async () => {
    const db = await appService.openDatabase(DB_SCHEMA, DB_PATH, 'Data');
    try {
      return await fn(db);
    } finally {
      await db.close();
    }
  });
  dbQueue = run.catch(() => {});
  return run;
};

export interface ApiCacheEntry {
  source: string;
  query: string;
  response: string;
  fetchedAt: number;
}

/**
 * Run a service call at most once per (source, query): the whole response is
 * stored and every later call is answered from the store. `refresh` forces a
 * new call and replaces the stored answer.
 */
export const cachedCall = async <T>(
  appService: AppService,
  source: string,
  query: string,
  call: () => Promise<T>,
  refresh = false,
): Promise<T> => {
  if (!refresh) {
    const hit = await withDb(appService, (db) =>
      db.select<{ response: string }>(
        'SELECT response FROM api_cache WHERE source = ? AND query = ?',
        [source, query],
      ),
    );
    if (hit[0]) return JSON.parse(hit[0].response) as T;
  }
  const response = await call();
  await withDb(appService, (db) =>
    db.execute(
      `INSERT INTO api_cache (source, query, response, fetched_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(source, query) DO UPDATE SET
         response = excluded.response, fetched_at = excluded.fetched_at`,
      [source, query, JSON.stringify(response), Date.now()],
    ),
  );
  return response;
};

/** Every stored service response, for backups. */
export const exportApiCache = (appService: AppService) =>
  withDb(appService, async (db) =>
    (
      await db.select<{ source: string; query: string; response: string; fetched_at: number }>(
        'SELECT * FROM api_cache',
      )
    ).map((r) => ({
      source: r.source,
      query: r.query,
      response: r.response,
      fetchedAt: r.fetched_at,
    })),
  );

/** Restore stored responses from a backup; a newer local answer is kept. */
export const importApiCache = (appService: AppService, entries: ApiCacheEntry[]) =>
  withDb(appService, async (db) => {
    for (const e of entries) {
      await db.execute(
        `INSERT INTO api_cache (source, query, response, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(source, query) DO UPDATE SET
           response = excluded.response, fetched_at = excluded.fetched_at
         WHERE excluded.fetched_at > api_cache.fetched_at`,
        [e.source, e.query, e.response, e.fetchedAt],
      );
    }
  });
