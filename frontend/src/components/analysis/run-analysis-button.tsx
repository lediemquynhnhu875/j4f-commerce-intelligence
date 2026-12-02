"use client";

import { useEffect, useRef, useState } from "react";
import { usePopup } from "@/components/popup";
import { Icon } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  failAnalysisRun,
  finishAnalysisRun,
  notifyChanged,
  startAnalysisRun,
} from "@/lib/notifications";

export function RunAnalysisButton({
  productId,
  productName = "Sản phẩm đã chọn",
  onAnalyzed,
}: {
  productId: string;
  productName?: string;
  onAnalyzed: () => void;
}) {
  const { notify } = usePopup();
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const requestKey = useRef<string | null>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  async function run() {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    requestKey.current ??= crypto.randomUUID();
    const key = requestKey.current;
    const tracked = startAnalysisRun({
      batchId: `single-${key}`,
      order: 1,
      productId,
      productName,
      idempotencyKey: key,
    });
    setElapsed(0);
    setRunning(true);
    try {
      const { data } = await api<{ data: { id?: string; status: string } }>(
        `products/${encodeURIComponent(productId)}/analyses`,
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
          signal: request.signal,
        },
      );
      if (request.signal.aborted) return;
      requestKey.current = null;
      finishAnalysisRun(tracked.id, {
        analysisId: data.id,
        resultStatus: data.status,
      });
      notifyChanged();
      onAnalyzed();
      notify(
        data.status === "insufficient_data"
          ? "Kết quả đã lưu. Bạn có thể xem lý do chưa đủ dữ liệu ở phần bằng chứng."
          : "Kết quả phân tích và các đề xuất (nếu có) đã được lưu.",
        "Phân tích hoàn tất",
      );
    } catch (error) {
      if (request.signal.aborted) return;
      failAnalysisRun(tracked.id, (error as Error).message);
      if (error instanceof ApiError && error.code === "ANALYSIS_INPUT_CHANGED")
        requestKey.current = null;
      notify((error as Error).message, "Chưa thể phân tích");
    } finally {
      if (active.current === request) active.current = null;
      if (!request.signal.aborted) setRunning(false);
    }
  }

  return (
    <button type="button" className="button primary" disabled={running} onClick={run}>
      <Icon name="sparkles" size={17} />
      {running
        ? elapsed >= 5
          ? `Đang phân tích (${elapsed}s)…`
          : "Đang phân tích…"
        : "Chạy phân tích"}
    </button>
  );
}
