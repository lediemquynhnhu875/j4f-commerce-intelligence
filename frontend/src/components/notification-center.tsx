"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, analysisLabels } from "@/lib/api-client";
import {
  loadReadIds,
  notifyChanged,
  retryAnalysisRun,
  saveReadIds,
  useAnalysisRuns,
  useWelcomeNotification,
  type AnalysisRunItem,
} from "@/lib/notifications";
import type {
  Account,
  AdminNotifications,
  WorkspaceNotifications,
} from "@/types/api";
import { Icon } from "./ui";

type FilterTab = "all" | "pending" | "results";

type NotificationEntry = {
  id: string;
  category: "pending" | "results";
  tone: "red" | "amber" | "purple" | "green";
  title: string;
  detail: string;
  timeLabel: string;
  href?: string;
  actionLabel?: string;
  runItem?: AnalysisRunItem;
};

function shortTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function NotificationCenter({
  account,
  suggestionCount = 0,
}: {
  account: Account;
  suggestionCount?: number;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<FilterTab>("all");
  const [readIds, setReadIds] = useState<Set<string>>(() =>
    loadReadIds(account.id),
  );
  const [userFeed, setUserFeed] = useState<WorkspaceNotifications | null>(null);
  const [adminFeed, setAdminFeed] = useState<AdminNotifications | null>(null);
  const [version, setVersion] = useState(0);
  const runs = useAnalysisRuns(account.id);
  const localWelcome = useWelcomeNotification(account.id);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("sellens-notifications-changed", refresh);
    return () =>
      window.removeEventListener("sellens-notifications-changed", refresh);
  }, []);

  useEffect(() => {
    if (!open && version === 0) return;
    const controller = new AbortController();
    if (account.role === "user") {
      void api<{ data: WorkspaceNotifications }>("workspace/notifications", {
        signal: controller.signal,
      })
        .then(({ data }) => {
          if (!controller.signal.aborted && data && typeof data === "object") {
            setUserFeed({
              declined: Array.isArray(data.declined) ? data.declined : [],
              pending_reanalysis: Array.isArray(data.pending_reanalysis)
                ? data.pending_reanalysis
                : [],
              completed: Array.isArray(data.completed) ? data.completed : [],
              welcome: data.welcome ?? null,
              ml_configured: Boolean(data.ml_configured),
            });
          }
        })
        .catch(() => {
          // Optional endpoint in isolated mocked tests; ignore gracefully.
        });
    } else {
      void api<{ data: AdminNotifications }>("admin/notifications", {
        signal: controller.signal,
      })
        .then(({ data }) => {
          if (!controller.signal.aborted && data && typeof data === "object") {
            setAdminFeed({
              ml_configured: Boolean(data.ml_configured),
              suspended_accounts: Number(data.suspended_accounts ?? 0),
              recent_batches: Array.isArray(data.recent_batches)
                ? data.recent_batches
                : [],
            });
          }
        })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [account.role, account.id, open, version]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (
        anchorRef.current &&
        !anchorRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const entries = useMemo<NotificationEntry[]>(() => {
    if (account.role === "admin") {
      const list: NotificationEntry[] = [];
      if (adminFeed) {
        if (!adminFeed.ml_configured) {
          list.push({
            id: "admin-ml-unconfigured",
            category: "pending",
            tone: "amber",
            title: "Dịch vụ phân tích ML chưa cấu hình",
            detail:
              "Kiểm tra biến môi trường ML_SERVICE_URL và ML_SERVICE_TOKEN ở backend.",
            timeLabel: "Hệ thống",
            href: "/admin/monitor",
            actionLabel: "Kiểm tra",
          });
        }
        if (adminFeed.suspended_accounts > 0) {
          list.push({
            id: `admin-suspended-${adminFeed.suspended_accounts}`,
            category: "pending",
            tone: "amber",
            title: `${adminFeed.suspended_accounts} tài khoản đang tạm khóa`,
            detail: "Xem và quản lý trạng thái truy cập trong Quản lý tài khoản.",
            timeLabel: "Tài khoản",
            href: "/admin/accounts",
            actionLabel: "Xem tài khoản",
          });
        }
        for (const batch of adminFeed.recent_batches) {
          list.push({
            id: `admin-batch-${batch.store_id}-${batch.completed_at}`,
            category: "results",
            tone: "green",
            title: `${batch.store_name}: đã lưu ${batch.product_count} kết quả`,
            detail: "Đợt phân tích tổng hợp hoàn tất.",
            timeLabel: shortTime(batch.completed_at),
            href: "/admin/monitor",
            actionLabel: "Hoạt động",
          });
        }
      }
      return list;
    }

    const list: NotificationEntry[] = [];
    const seenAnalysisIds = new Set<string>();

    // 1. Live / ordered runs in exact execution order (newest batch first, item #1 -> #N inside batch).
    const batchOrder: string[] = [];
    const byBatch = new Map<string, AnalysisRunItem[]>();
    for (const run of runs) {
      if (!byBatch.has(run.batchId)) {
        batchOrder.push(run.batchId);
        byBatch.set(run.batchId, []);
      }
      byBatch.get(run.batchId)!.push(run);
    }
    for (const batchId of batchOrder) {
      const items = [...(byBatch.get(batchId) ?? [])].sort(
        (a, b) => a.order - b.order,
      );
      for (const run of items) {
        if (run.analysisId) seenAnalysisIds.add(run.analysisId);
        const prefix = items.length > 1 ? `#${run.order} · ` : "";
        if (run.status === "running") {
          list.push({
            id: `run-${run.id}-running`,
            category: "results",
            tone: "purple",
            title: `${prefix}Đang phân tích: ${run.productName}`,
            detail:
              "Hệ thống đang đối chiếu dữ liệu (có thể mất 30–90 giây nếu dịch vụ ML vừa khởi động).",
            timeLabel: shortTime(run.startedAt),
            runItem: run,
          });
        } else if (run.status === "error") {
          list.push({
            id: `run-${run.id}-error`,
            category: "pending",
            tone: "red",
            title: `${prefix}Chưa thể phân tích: ${run.productName}`,
            detail: run.error ?? "Kết nối dịch vụ ML thất bại.",
            timeLabel: shortTime(run.finishedAt ?? run.startedAt),
            runItem: run,
          });
        } else {
          list.push({
            id: `run-${run.id}-done`,
            category: "results",
            tone: run.resultStatus === "insufficient_data" ? "amber" : "green",
            title: `${prefix}Hoàn tất phân tích: ${run.productName}`,
            detail:
              analysisLabels[run.resultStatus ?? ""] ??
              "Kết quả và gợi ý mới đã được lưu.",
            timeLabel: shortTime(run.finishedAt ?? run.startedAt),
            href: run.analysisId
              ? `/user/analysis?product=${run.productId}&analysis=${run.analysisId}`
              : `/user/analysis?product=${run.productId}`,
            actionLabel: "Xem kết quả",
          });
        }
      }
    }

    // 2. Declined compared to previous saved analysis (after user updated sales & re-analyzed).
    for (const row of userFeed?.declined ?? []) {
      const soldComparison =
        row.prev_sold !== null && row.latest_sold !== null
          ? `Số bán ghi nhận giảm từ ${row.prev_sold} xuống ${row.latest_sold} đơn`
          : `Trạng thái chuyển sang ${analysisLabels[row.latest_status] ?? row.latest_status}`;
      list.push({
        id: `declined-${row.product_id}-${row.analysis_id}`,
        category: "results",
        tone: "red",
        title: `Sụt giảm so với lần trước: ${row.product_name}`,
        detail: `${soldComparison}. Xem nguyên nhân và gợi ý khắc phục.`,
        timeLabel: shortTime(row.analyzed_at),
        href: `/user/analysis?product=${row.product_id}&analysis=${row.analysis_id}`,
        actionLabel: "Xem nguyên nhân",
      });
    }

    // 3. Updated / newly imported products that have NOT been analyzed yet.
    for (const row of userFeed?.pending_reanalysis ?? []) {
      list.push({
        id: `pending-${row.product_id}-${row.updated_at}`,
        category: "pending",
        tone: "amber",
        title: row.has_analysis
          ? `Đã cập nhật nhưng chưa phân tích lại: ${row.product_name}`
          : `Sản phẩm mới chưa phân tích: ${row.product_name}`,
        detail: row.has_analysis
          ? "Dữ liệu bán hàng mới đã lưu. Nhấn Chạy phân tích để cập nhật kết luận."
          : "Mở trang phân tích và nhấn Chạy phân tích để xem đối chiếu thị trường.",
        timeLabel: shortTime(row.updated_at),
        href: `/user/analysis?product=${row.product_id}`,
        actionLabel: "Phân tích ngay",
      });
    }

    // 4. Persisted live analyses in chronological order.
    for (const row of userFeed?.completed ?? []) {
      if (seenAnalysisIds.has(row.analysis_id)) continue;
      list.push({
        id: `completed-${row.analysis_id}`,
        category: "results",
        tone: row.status === "insufficient_data" ? "amber" : "purple",
        title: `Hoàn tất phân tích: ${row.product_name}`,
        detail: `${analysisLabels[row.status] ?? row.status}${row.action_count > 0 ? ` · ${row.action_count} gợi ý` : ""}`,
        timeLabel: shortTime(row.analyzed_at),
        href: `/user/analysis?product=${row.product_id}&analysis=${row.analysis_id}`,
        actionLabel: "Xem kết quả",
      });
    }

    // 5. Account welcome notice when newly created (before first product/analysis activity).
    const serverWelcome = userFeed?.welcome;
    if (localWelcome || serverWelcome) {
      const storeTitle =
        serverWelcome?.store_name || localWelcome?.storeName || "cửa hàng của bạn";
      const createdTime = serverWelcome?.created_at || localWelcome?.createdAt || "";
      list.push({
        id: `welcome-account-${account.id}`,
        category: "results",
        tone: "green",
        title: "Bạn đã tạo tài khoản thành công!",
        detail: `Chào mừng ${storeTitle} đến với Sellens. Hãy thêm hoặc nhập sản phẩm đầu tiên để bắt đầu phân tích.`,
        timeLabel: createdTime ? shortTime(createdTime) : "Mới tạo",
        href: "/user/products",
        actionLabel: "Thêm sản phẩm",
      });
    }

    // 6. Fallback summary when proposals exist (and no granular feed was loaded in isolated tests).
    if (!userFeed && suggestionCount > 0 && list.length === 0) {
      list.push({
        id: `proposals-${suggestionCount}`,
        category: "pending",
        tone: "purple",
        title: `${suggestionCount} đề xuất cải thiện đang chờ duyệt`,
        detail: "Xem bằng chứng đối chiếu trước khi chấp nhận hoặc từ chối.",
        timeLabel: "Đang mở",
        href: "/user/suggestions",
        actionLabel: "Xem đề xuất",
      });
    }

    return list;
  }, [account.id, account.role, adminFeed, localWelcome, runs, suggestionCount, userFeed]);

  const unreadCount = useMemo(
    () => entries.filter((item) => !readIds.has(item.id)).length,
    [entries, readIds],
  );

  const visibleEntries = useMemo(() => {
    if (account.role === "admin" || tab === "all") return entries;
    return entries.filter((item) => item.category === tab);
  }, [account.role, entries, tab]);

  function markRead(id: string) {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    saveReadIds(account.id, next);
  }

  function markAllRead() {
    const next = new Set(readIds);
    for (const entry of entries) next.add(entry.id);
    setReadIds(next);
    saveReadIds(account.id, next);
  }

  return (
    <div className="notification-anchor" ref={anchorRef}>
      <button
        type="button"
        className="icon-button notification-button"
        aria-label="Thông báo"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="bell" />
        {unreadCount > 0 && (
          <span className="notification-badge" aria-label={`${unreadCount} thông báo chưa đọc`}>
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          className="notification-dropdown"
          aria-label="Trung tâm thông báo"
        >
          <div className="notification-head">
            <strong>
              {account.role === "admin"
                ? "Thông báo hệ thống"
                : "Thông báo & Cảnh báo"}
            </strong>
            {entries.length > 0 && unreadCount > 0 && (
              <button
                type="button"
                className="text-link small-link"
                onClick={markAllRead}
              >
                Đánh dấu đã đọc
              </button>
            )}
          </div>

          {account.role === "user" && (
            <div className="notification-tabs" role="tablist">
              {(
                [
                  ["all", "Tất cả"],
                  ["pending", "Chờ phân tích"],
                  ["results", "Kết quả & Cảnh báo"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={tab === key ? "active" : undefined}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="notification-list">
            {visibleEntries.length === 0 ? (
              <div className="notification-empty">
                <Icon name="info" size={20} />
                <p>
                  {account.role === "admin"
                    ? "Hệ thống đang hoạt động bình thường. Xem nhật ký chi tiết tại Hoạt động phân tích."
                    : tab === "pending"
                      ? "Không có sản phẩm nào vừa cập nhật đang chờ phân tích."
                      : "Chưa có thông báo mới. Khi bạn cập nhật số liệu hoặc chạy phân tích, thông báo sẽ hiện ở đây."}
                </p>
                <Link
                  className="text-link"
                  href={
                    account.role === "admin"
                      ? "/admin/monitor"
                      : "/user/suggestions"
                  }
                  onClick={() => setOpen(false)}
                >
                  {account.role === "admin"
                    ? "Xem hoạt động phân tích"
                    : "Mở danh sách đề xuất"}
                  <Icon name="arrow" size={14} />
                </Link>
              </div>
            ) : (
              visibleEntries.map((item) => {
                const unread = !readIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`notification-item ${unread ? "unread" : ""}`}
                  >
                    <span className={`notif-dot ${item.tone}`} aria-hidden="true" />
                    <div className="notif-body">
                      <div className="notif-title">
                        {account.role === "user" && item.href?.startsWith("/user/analysis?") ? (
                          <Link
                            className="product-name-link"
                            href={item.href}
                            onClick={() => {
                              markRead(item.id);
                              setOpen(false);
                            }}
                          >
                            {item.title}
                          </Link>
                        ) : item.title}
                      </div>
                      <p className="notif-detail">{item.detail}</p>
                      <div className="notif-meta">
                        <span>{item.timeLabel}</span>
                        {item.href && (
                          <Link
                            className="text-link small-link"
                            href={item.href}
                            onClick={() => {
                              markRead(item.id);
                              setOpen(false);
                            }}
                          >
                            {item.actionLabel ?? "Xem chi tiết"}
                          </Link>
                        )}
                        {item.runItem?.status === "error" && (
                          <button
                            type="button"
                            className="text-link small-link"
                            onClick={() => {
                              void retryAnalysisRun(item.runItem!).then((ok) => {
                                if (ok) notifyChanged();
                              });
                            }}
                          >
                            Thử lại
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
