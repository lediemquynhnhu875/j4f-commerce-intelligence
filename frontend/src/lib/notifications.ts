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

const STORAGE_KEY = "sellens_analysis_runs_v1";
const READ_KEY_PREFIX = "sellens_read_notifications_v1:";
const EVENT_NAME = "sellens-notifications-changed";

let memoryRuns: AnalysisRunItem[] = [];
let loaded = false;

function readStorageRuns(): AnalysisRunItem[] {
  if (typeof window === "undefined") return [];
  if (loaded) return memoryRuns;
  loaded = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) memoryRuns = parsed;
    }
  } catch {
    memoryRuns = [];
  }
  return memoryRuns;
}

function writeRuns(next: AnalysisRunItem[]) {
  memoryRuns = next.slice(0, 30);
  loaded = true;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memoryRuns));
  } catch {}
  window.dispatchEvent(new Event(EVENT_NAME));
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

export function useAnalysisRuns() {
  const [runs, setRuns] = useState<AnalysisRunItem[]>(() => readStorageRuns());
  useEffect(() => {
    const sync = () => setRuns([...readStorageRuns()]);
    sync();
    window.addEventListener(EVENT_NAME, sync);
    return () => window.removeEventListener(EVENT_NAME, sync);
  }, []);
  return runs;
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
