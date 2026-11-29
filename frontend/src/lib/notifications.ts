"use client";

import { useEffect, useState } from "react";
import { api } from "./api-client";

export type AnalysisRunItem = {
  id: string;
  batchId: string;
  order: number;
  productId: string;
  productName: string;
  idempotencyKey: string;
  status: "running" | "done" | "error";
  analysisId?: string;
  resultStatus?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
};

export type WelcomeItem = {
  storeName: string;
  createdAt: string;
};

const RUN_KEY_PREFIX = "sellens_analysis_runs_v2:";
const WELCOME_KEY_PREFIX = "sellens_welcome_v1:";
const READ_KEY_PREFIX = "sellens_read_notifications_v1:";
const EVENT_NAME = "sellens-notifications-changed";

let activeAccountId = "default";
const memoryRunsByAccount = new Map<string, AnalysisRunItem[]>();

function runsKey(accountId: string) {
  return `${RUN_KEY_PREFIX}${accountId}`;
}

export function setNotificationAccount(accountId: string) {
  activeAccountId = accountId || "default";
}

function readStorageRuns(accountId = activeAccountId): AnalysisRunItem[] {
  if (typeof window === "undefined") return [];
  const cached = memoryRunsByAccount.get(accountId);
  if (cached) return cached;
  try {
    const raw = window.sessionStorage.getItem(runsKey(accountId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryRunsByAccount.set(accountId, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore storage read issues.
  }
  return [];
}

function writeRuns(next: AnalysisRunItem[], accountId = activeAccountId) {
  const sliced = next.slice(0, 30);
  memoryRunsByAccount.set(accountId, sliced);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(runsKey(accountId), JSON.stringify(sliced));
  } catch {}
  window.dispatchEvent(new Event(EVENT_NAME));
}

export function clearNotificationSession(accountId?: string) {
  const target = accountId || activeAccountId;
  memoryRunsByAccount.delete(target);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(runsKey(target));
    window.sessionStorage.removeItem(`${WELCOME_KEY_PREFIX}${target}`);
    // Clear legacy unscoped v1 key so old sessions never leak across accounts.
    window.sessionStorage.removeItem("sellens_analysis_runs_v1");
  } catch {}
  window.dispatchEvent(new Event(EVENT_NAME));
}

export function recordWelcomeNotification(accountId: string, storeName: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${WELCOME_KEY_PREFIX}${accountId}`,
      JSON.stringify({
        storeName,
        createdAt: new Date().toISOString(),
      } satisfies WelcomeItem),
    );
  } catch {}
  window.dispatchEvent(new Event(EVENT_NAME));
}

export function readWelcomeNotification(accountId: string): WelcomeItem | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${WELCOME_KEY_PREFIX}${accountId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WelcomeItem>;
    if (typeof parsed.createdAt === "string") {
      return {
        storeName: typeof parsed.storeName === "string" ? parsed.storeName : "cửa hàng của bạn",
        createdAt: parsed.createdAt,
      };
    }
  } catch {}
  return null;
}

export function notifyChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT_NAME));
  }
}

export function startAnalysisRun(item: {
  batchId: string;
  order: number;
  productId: string;
  productName: string;
  idempotencyKey: string;
}): AnalysisRunItem {
  const entry: AnalysisRunItem = {
    id: `${item.batchId}:${item.order}:${item.productId}`,
    batchId: item.batchId,
    order: item.order,
    productId: item.productId,
    productName: item.productName,
    idempotencyKey: item.idempotencyKey,
    status: "running",
    startedAt: new Date().toISOString(),
  };
  const current = readStorageRuns().filter((row) => row.id !== entry.id);
  writeRuns([entry, ...current]);
  return entry;
}

export function finishAnalysisRun(
  id: string,
  result: { analysisId?: string; resultStatus: string },
) {
  const current = readStorageRuns();
  writeRuns(
    current.map((row) =>
      row.id === id
        ? {
            ...row,
            status: "done",
            analysisId: result.analysisId,
            resultStatus: result.resultStatus,
            error: undefined,
            finishedAt: new Date().toISOString(),
          }
        : row,
    ),
  );
}

export function failAnalysisRun(id: string, error: string) {
  const current = readStorageRuns();
  writeRuns(
    current.map((row) =>
      row.id === id
        ? {
            ...row,
            status: "error",
            error,
            finishedAt: new Date().toISOString(),
          }
        : row,
    ),
  );
}

export async function retryAnalysisRun(item: AnalysisRunItem) {
  const current = readStorageRuns();
  writeRuns(
    current.map((row) =>
      row.id === item.id ? { ...row, status: "running", error: undefined } : row,
    ),
  );
  try {
    const { data } = await api<{ data: { id?: string; status: string } }>(
      `products/${encodeURIComponent(item.productId)}/analyses`,
      {
        method: "POST",
        headers: { "Idempotency-Key": item.idempotencyKey },
      },
    );
    finishAnalysisRun(item.id, {
      analysisId: data.id,
      resultStatus: data.status,
    });
    return true;
  } catch (err) {
    failAnalysisRun(item.id, (err as Error).message);
    return false;
  }
}

export function useAnalysisRuns(accountId: string) {
  const [runs, setRuns] = useState<AnalysisRunItem[]>(() =>
    readStorageRuns(accountId),
  );
  useEffect(() => {
    setNotificationAccount(accountId);
    const sync = () => setRuns([...readStorageRuns(accountId)]);
    window.addEventListener(EVENT_NAME, sync);
    return () => window.removeEventListener(EVENT_NAME, sync);
  }, [accountId]);
  return runs;
}

export function useWelcomeNotification(accountId: string) {
  const [welcome, setWelcome] = useState<WelcomeItem | null>(() =>
    readWelcomeNotification(accountId),
  );
  useEffect(() => {
    const sync = () => setWelcome(readWelcomeNotification(accountId));
    window.addEventListener(EVENT_NAME, sync);
    return () => window.removeEventListener(EVENT_NAME, sync);
  }, [accountId]);
  return welcome;
}

export function loadReadIds(accountId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(`${READ_KEY_PREFIX}${accountId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveReadIds(accountId: string, ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${READ_KEY_PREFIX}${accountId}`,
      JSON.stringify([...ids].slice(-200)),
    );
  } catch {}
}
