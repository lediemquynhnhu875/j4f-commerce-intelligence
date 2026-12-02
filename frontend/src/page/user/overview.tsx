"use client";

import Link from "next/link";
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
  const missingBasis = analyzed - referenced;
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
  const priority = overview?.priority ?? [];
  const suggestions = overview?.suggestions ?? [];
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
      <div className="overview-source">
        <div><strong>Tổng quan sản phẩm</strong></div>
      </div>
      <div className="stats-grid six">
        <Stat
          label="Tổng số sản phẩm"
          value={total}
          suffix="sản phẩm"
          icon="box"
        />
        <Stat
          label="Có mức tham chiếu"
          value={referenced}
          suffix="sản phẩm"
          tone="blue"
        />
        <Stat
          label="Cần rà soát"
          value={reviewCount}
          suffix="sản phẩm"
          tone="pink"
          icon="warning"
        />
        <Stat
          label="Chưa có mức tham chiếu"
          value={missingBasis + noAnalysis}
          suffix="sản phẩm"
          note={`${missingBasis} thiếu căn cứ · ${noAnalysis} chưa phân tích`}
          tone="gray"
          icon="info"
        />
        <Stat
          label="Đang thực hiện"
          value={metrics?.in_progress_count ?? 0}
          suffix="việc"
          tone="blue"
          icon="clock"
        />
        <Stat
          label="Đề xuất cần duyệt"
          value={metrics?.pending_review_count ?? 0}
          suffix="việc"
          tone="green"
          icon="check"
        />
      </div>
      <div className="grid-two overview-charts">
        <Panel
          title="Trạng thái phân tích"
          subtitle={`${analyzed}/${total} sản phẩm đã phân tích`}
          action={
            <span className="tile-icon">
              <Icon name="chart" />
            </span>
          }
        >
          {!total ? (
            <Empty
              title="Chưa có sản phẩm"
              description="Dữ liệu sẽ xuất hiện sau khi sản phẩm được thêm vào catalog."
            />
          ) : (
            <div className="distribution" aria-label="Phân bố trạng thái">
              {groups.map((row) => (
                <div key={row.status} className="overview-status-row">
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
                </div>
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
                  <div className="overview-category-item" key={category.id}>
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
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>
      </div>
      <Panel
        title="Sản phẩm cần rà soát"
        subtitle={`${reviewCount} sản phẩm · Tối đa 8 mục ưu tiên`}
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
          <div className="table-card">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>SẢN PHẨM & MÃ SKU</th>
                    <th>DANH MỤC</th>
                    <th className="numeric">SỐ BÁN</th>
                    <th className="numeric">THAM CHIẾU</th>
                    <th>CHÊNH LỆCH</th>
                    <th>TRẠNG THÁI</th>
                    <th>THAO TÁC</th>
                  </tr>
                </thead>
                <tbody>
                  {priority.map((row) => (
                    <tr key={row.analysis_id}>
                      <td>
                        <ProductIdentity
                          name={row.name}
                          image={row.thumbnail_url}
                          detail={row.classification}
                          code={productCode(row)}
                        />
                      </td>
                      <td>{row.classification ?? "Chưa phân loại"}</td>
                      <td className="numeric">{quantity(row.observed_sold)}</td>
                      <td className="numeric">
                        {quantity(row.reference_sold)}
                      </td>
                      <td className="numeric">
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
                            ? "—"
                            : `${Number(row.sales_gap) > 0 ? "+" : ""}${quantity(row.sales_gap)} đơn vị`}
                        </Badge>
                      </td>
                      <td>
                        <StatusBadge status={row.status} />
                      </td>
                      <td>
                        <Link
                          className="button subtle small"
                          href={`/user/analysis?product=${row.id}&analysis=${row.analysis_id}`}
                          aria-label={`Xem phân tích ${row.name}`}
                        >
                          <Icon name="eye" size={16} />
                          Phân tích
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
                <h3>{action.title}</h3>
                <p>{action.product_name}</p>
                {typeof action.evidence === "string" && (
                  <p className="overview-work-evidence">{action.evidence}</p>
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
