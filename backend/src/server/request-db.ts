import { AsyncLocalStorage } from "node:async_hooks";
import type { PoolClient } from "pg";
import { pool as basePool, transaction as baseTransaction } from "./db";

type Scope = { id: string; client?: PoolClient };
const scope = new AsyncLocalStorage<Scope>();

// The ID is resolved from the authenticated session, never from request data.
// SET LOCAL is reset on both commit and rollback, including with pooled Neon.
// Excluding public prevents a missing demo view from reaching a real table.
async function inTrial<T>(id: string, run: (client: PoolClient) => Promise<T>) {
  if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new Error("Invalid trial ID");
  return baseTransaction(async (client) => {
    await client.query(
      `SET LOCAL search_path TO pg_catalog, sellens_demo; SET LOCAL sellens.trial_id = '${id}'`,
    );
    return scope.run({ id, client }, () => run(client));
  });
}

export function guestRequest<T>(id: string, inference: boolean, run: () => Promise<T>) {
  // Never hold a transaction while waiting for the external inference service.
  return inference ? scope.run({ id }, run) : inTrial(id, run);
}

export function transaction<T>(run: (client: PoolClient) => Promise<T>) {
  const trial = scope.getStore();
  if (!trial) return baseTransaction(run);
  if (trial.client) return run(trial.client);
  return inTrial(trial.id, run);
}

export function pool(): Pick<PoolClient, "query"> {
  const trial = scope.getStore();
  if (!trial) return basePool();
  if (trial.client) return trial.client;
  // Only the inference path executes standalone, parameterized statements.
  const query = (sql: string, values?: unknown[]) =>
    inTrial(trial.id, (client) => client.query(sql, values));
  return { query: query as PoolClient["query"] };
}
