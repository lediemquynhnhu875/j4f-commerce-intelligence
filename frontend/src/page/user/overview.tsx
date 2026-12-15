"use client";

import { actionTitle } from "@/lib/guidance";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { analysisColor } from "@/lib/status-colors";
import { Donut } from "@/components/charts/donut";
import { Badge, Empty, Icon, Panel, Stat } from "@/components/ui";
import { api, analysisLabels, mlAnalysisLabels } from "@/lib/api-client";
import type { StoreOverview } from "@/types/api";
import { ProductIdentity } from "@/components/products/product-identity";
import { quantity, productCode } from "@/lib/analysis-presentation";

import { WorkspaceLayout } from "@/components/layout/workspace-layout";
import { useAuth } from "@/page/auth";
import { useWorkspaceData } from "@/lib/use-workspace-data";
import { exportUserWorkspace } from "@/lib/workspace-data";

async function loadOverview(signal: AbortSignal) {
  return (await api<{ data: StoreOverview }>("workspace/overview", { signal }))
    .data;
}

export default function UserOverview() {
  const { account } = useAuth();
  const { data, loading, error, refresh } = useWorkspaceData(loadOverview);
  return (
    <WorkspaceLayout
      page="overview"
      heading={`Xin chào ${account.full_name}`}
      storeName={data?.summary?.store_name}
      suggestionCount={data?.summary?.proposed_count}
      latestResult={data?.summary?.latest_analyzed_at ?? null}
      loading={loading}
      error={error}
      canExport={Boolean(data)}
      onExport={exportUserWorkspace}
      onRefresh={refresh}
    >
      {data && <OverviewContent overview={data} />}
    </WorkspaceLayout>
  );
}

const palette = [
  "#8b5cf6",
  "#3b82f6",
  "#ec4899",
  "#f59e0b",
  "#14b8a6",
  "#6366f1",
  "#a855f7",
  "#64748b",
];
const typeLabels: Record<string, string> = {
  review_price: "Giá",
  review_images: "Ảnh",
  review_video: "Video",
  complete_description: "Mô tả",
  inspect_reviews: "Phản hồi",
  verify_listing_and_stock: "Hiển thị / tồn kho",
  verify_exposure: "Hiển thị",
  review_images_or_video: "Ảnh / video",
  other: "Khác",
};
const percent = (count: number, total: number) =>
  total ? (count / total) * 100 : 0;

function OverviewContent({ overview }: { overview: StoreOverview }) {
  const metrics = overview?.metrics;
  const total = metrics?.product_count ?? 0;
  const analyzed = metrics?.analyzed_product_count ?? 0;
  const referenced = metrics?.reference_product_count ?? 0;
  const reviewCount = metrics?.review_product_count ?? 0;
  const noAnalysis = total - analyzed;
  const hasMl = (metrics?.ml_product_count ?? 0) > 0;
  const groups = Object.entries(analysisLabels)
    .map(([status, label]) => ({
      status,
      label,
      count: metrics?.status_counts[status] ?? 0,
      color: analysisColor(status),
    }))
    .filter(
      (row) => row.count > 0 || (hasMl && row.status in mlAnalysisLabels),
    );
  if (noAnalysis)
    groups.push({
      status: "no_analysis",
      label: "Chưa có phân tích",
      count: noAnalysis,
      color: analysisColor("no_analysis"),
    });

  const categories = overview?.categories ?? [];
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const primary = overview.priority ?? [];
  const alternates = overview.priority_alternates;
  const candidates = [...primary, ...(alternates ?? [])];
  const canShow = (row: StoreOverview["priority"][number]) =>
    row.thumbnail_url?.trim() && !failedImages.has(row.thumbnail_url);
  // Keep score order among usable thumbnails, then fill any gaps from the
  // original selection. Only visible rows request their images.
  const priority = alternates
    ? [...candidates.filter(canShow), ...primary.filter((row) => !canShow(row))].slice(0, primary.length)
    : primary;
  function markFailed(url: string) {
    setFailedImages((prev) => prev.has(url) ? prev : new Set(prev).add(url));
  }
  const suggestions = overview?.suggestions ?? [];
  const healthyCount =
    (metrics?.status_counts?.performing_well ?? 0) +
    (metrics?.status_counts?.at_or_above_reference ?? 0);
  const pending = metrics?.pending_review_count ?? 0;
  const nextStep = pending > 0
    ? { title: `${pending} đề xuất cần duyệt`, link: "/user/suggestions", action: "Xem đề xuất" }
    : noAnalysis > 0
      ? { title: `${noAnalysis} sản phẩm chưa phân tích`, link: "/user/analysis", action: "Mở phân tích" }
      : { title: "Danh mục cửa hàng", link: "/user/products", action: "Mở danh mục" };
  return (
    <div className="live-overview">
      <section className="overview-next-step" aria-labelledby="overview-next-title">
        <div className="overview-next-copy">
          <h2 id="overview-next-title">{nextStep.title}</h2>
        </div>
        <Link className="button primary" href={nextStep.link}>
          {nextStep.action}
          <Icon name="arrow" size={17} />
        </Link>
      </section>
      <div className="overview-subbar">
        <div>
          <strong>Tổng quan sức khỏe cửa hàng</strong>
        </div>
        <Link className="button primary" href="/user/products">
          <Icon name="box" size={16} />
          Quản lý & Nhập sản phẩm
        </Link>
      </div>
      <div className="stats-grid three">
        <Stat
          label="Sản phẩm cần chú ý ngay"
          value={reviewCount}
          suffix="sản phẩm"
          note="Có dấu hiệu bán dưới mức tham chiếu hoặc đang có đề xuất mở"
          tone="pink"
          icon="warning"
        />
        <Stat
          label="Đề xuất chờ bạn duyệt"
          value={metrics?.pending_review_count ?? 0}
          suffix="việc"
          note={`${metrics?.in_progress_count ?? 0} việc đang thực hiện sửa tin đăng`}
          tone="blue"
          icon="clock"
        />
        <Stat
          label="Sản phẩm đang bán tốt"
          value={healthyCount}
          suffix="sản phẩm"
          note={`${analyzed}/${total} đã phân tích · ${referenced} có tham chiếu`}
          tone="green"
          icon="check"
        />
      </div>
      <div className="grid-two overview-charts">
        <Panel
          title="Tình hình bán hàng so với nhóm tương tự"
          subtitle={`${analyzed}/${total} sản phẩm đã phân tích · Bấm vào từng dòng để lọc sản phẩm`}
          action={
            <span className="tile-icon">
              <Icon name="chart" />
            </span>
          }
        >
          {!total ? (
            <Empty
              title="Chưa có sản phẩm"
              description="Hãy thêm sản phẩm hoặc nhập file CSV/JSON ở mục Danh mục sản phẩm."
            />
          ) : (
            <div className="distribution" aria-label="Phân bố trạng thái">
              {groups.map((row) => (
                <Link
                  key={row.status}
                  href={`/user/products?status=${encodeURIComponent(row.status)}`}
                  className="overview-status-row overview-interactive-row"
                >
                  <div className="distribution-label">
                    <span>
                      <i
                        className="legend-dot"
                        style={{ background: row.color }}
                      />
                      {row.label}
                    </span>
                    <strong>
                      {row.count}{" "}
                      <small>
                        sản phẩm · {percent(row.count, total).toFixed(1)}%
                      </small>
                    </strong>
                  </div>
                  <div className="progress" aria-hidden="true">
                    <span
                      style={{
                        width: `${percent(row.count, total)}%`,
                        background: row.color,
                      }}
                    />
                  </div>
                </Link>
              ))}
            </div>
          )}
          <details className="overview-footnote">
            <summary>Cách đọc kết quả</summary>
            <p>Thiếu dữ liệu không có nghĩa là sản phẩm kém. Tiến độ xử lý nằm ở mục Đề xuất.</p>
            {hasMl && <p>Dữ liệu mẫu không đại diện cho toàn thị trường.</p>}
          </details>
        </Panel>
        <Panel
          title="Theo danh mục"
          action={
            <span className="tile-icon pink">
              <Icon name="box" />
            </span>
          }
        >
          {!total ? (
            <Empty title="Chưa có danh mục để thống kê" />
          ) : (
            <div className="donut-layout overview-category-chart">
              <Donut
                total={total}
                label="SẢN PHẨM"
                segments={categories.map((category, index) => ({
                  value: category.count,
                  color: palette[index % palette.length],
                }))}
              />
              <div className="overview-category-legend">
                {categories.map((category, index) => (
                  <Link
                    href={
                      category.id === "none"
                        ? "/user/products"
                        : `/user/products?category=${encodeURIComponent(category.id)}`
                    }
                    className="overview-category-item overview-interactive-row"
                    key={category.id}
                  >
                    <span className="overview-category-name">
                      <i
                        className="legend-dot"
                        style={{ background: palette[index % palette.length] }}
                      />
                      {category.name}
                    </span>
                    <strong>
                      {category.count} <small>sản phẩm</small>
                    </strong>
                    <span className="overview-category-percent">
                      {percent(category.count, total).toFixed(0)}%
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </Panel>
      </div>
      {hasMl && (
        <p className="overview-sample-note">
          <Icon name="info" size={17} />
          Các kết luận và gợi ý được đối chiếu từ nhóm sản phẩm tương đồng đã
          lưu nhằm hỗ trợ ra quyết định, không phải cam kết doanh số.
        </p>
      )}
      <Panel
        title="Sản phẩm cần rà soát"
        subtitle={`${reviewCount} sản phẩm · Tối đa 8 mục${alternates ? " · Ưu tiên sản phẩm có ảnh" : " ưu tiên"}`}
        action={
          <Link className="text-link" href="/user/products">
            Xem danh mục <Icon name="arrow" size={16} />
          </Link>
        }
      >
        {!priority.length ? (
          <Empty
            title="Không có đề xuất đang mở"
            description={null}
          />
        ) : (
          <div className="table-card overview-priority-card">
            <div className="table-scroll">
              <table className="overview-priority-table">
                <thead>
                  <tr>
                    <th>SẢN PHẨM</th>
                    <th>TÌNH TRẠNG</th>
                    <th>ĐÃ BÁN VS THỊ TRƯỜNG</th>
                    <th>THAO TÁC</th>
                  </tr>
                </thead>
                <tbody>
                  {priority.map((row) => (
                    <tr key={row.analysis_id}>
                      <td className="overview-priority-product">
                        <ProductIdentity
                          name={row.name}
                          href={`/user/analysis?product=${row.id}&analysis=${row.analysis_id}`}
                          image={canShow(row) ? row.thumbnail_url : null}
                          onImageError={alternates ? markFailed : undefined}
                          detail={row.classification ?? "Chưa phân loại"}
                          code={productCode(row)}
                        />
                      </td>
                      <td data-label="Tình trạng">
                        <StatusBadge status={row.status} />
                      </td>
                      <td data-label="Đã bán vs thị trường">
                        <div className="overview-priority-sales">
                          <span style={{ fontWeight: 700, color: "#1e1b4b" }}>
                            {quantity(row.observed_sold)} đã bán{" "}
                            <span className="muted" style={{ fontWeight: 500 }}>
                              / Tham chiếu {quantity(row.reference_sold)}
                            </span>
                          </span>
                          <div>
                            <Badge
                              tone={
                                row.sales_gap === null
                                  ? "gray"
                                  : Number(row.sales_gap) < 0
                                    ? "red"
                                    : "green"
                              }
                            >
                              {row.sales_gap === null
                                ? "Chưa đủ căn cứ"
                                : `${Number(row.sales_gap) > 0 ? "+" : ""}${quantity(row.sales_gap)} đơn vị`}
                            </Badge>
                          </div>
                        </div>
                      </td>
                      <td className="overview-priority-action">
                        <Link
                          className="button primary small"
                          href={`/user/analysis?product=${row.id}&analysis=${row.analysis_id}`}
                          aria-label={`Xem phân tích ${row.name}`}
                        >
                          Xem cách cải thiện
                          <Icon name="arrow" size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>
      <Panel
        title="Đề xuất đang theo dõi"
        action={
          <Badge tone="gradient">
            {metrics?.open_suggestion_count ?? 0} đề xuất đang mở
          </Badge>
        }
      >
        {!suggestions.length ? (
          <Empty title="Chưa có công việc cần theo dõi" />
        ) : (
          <div className="grid-two">
            {suggestions.map((action) => (
              <Link
                className="work-card"
                href={`/user/analysis?product=${action.product_id}&analysis=${action.analysis_id}`}
                key={action.id}
              >
                <div>
                  <span className="overview-work-type">
                    {typeLabels[action.type] ?? "Rà soát"}
                  </span>
                  <StatusBadge kind="action" status={action.status} />
                </div>
                <h3>{actionTitle(action)}</h3>
                <p>{action.product_name}</p>
                {(action.guidance || typeof action.evidence === "string") && (
                  <p className="overview-work-evidence">
                    {action.guidance?.why ?? String(action.evidence)}
                  </p>
                )}
                <span className="text-link">
                  Xem bằng chứng <Icon name="arrow" size={15} />
                </span>
              </Link>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
