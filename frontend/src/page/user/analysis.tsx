"use client";
import { ErrorPopup } from "@/components/popup";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { StatusBadge } from "@/components/status-badge";
import { api, analysisLabels, price } from "@/lib/api-client";
import {
  actionTypeLabels,
  exportSaved,
  quantity,
  productCode,
} from "@/lib/analysis-presentation";
import { Badge, Empty, Icon, Panel } from "@/components/ui";
import {
  AnalysisTimeline,
  useAnalysisDateRange,
  analysisTime,
} from "@/components/analysis/analysis-timeline";
import { SuggestionGuide } from "@/components/analysis/suggestion-guide";
import { actionTitle, priorityTones } from "@/lib/guidance";
import { ProductIdentity } from "@/components/products/product-identity";
import { RunAnalysisButton } from "@/components/analysis/run-analysis-button";
import {
  InsufficientReason,
  ObservableSummary,
  UnblockPanel,
} from "@/components/analysis/insufficient-data";
import { isInsufficient, metricLabels } from "@/lib/insufficient-data";
import type { AnalysisWorkspace, ProductAnalysis } from "@/types/api";

import { WorkspaceSkeleton } from "@/components/layout/workspace-skeleton";
import { WorkspaceLayout } from "@/components/layout/workspace-layout";
import { useWorkspaceData } from "@/lib/use-workspace-data";
import {
  exportUserWorkspace,
  loadWorkspaceSummary,
} from "@/lib/workspace-data";

export default function UserAnalysis() {
  const params = useSearchParams();
  const { data, loading, error, refresh, refreshVersion } =
    useWorkspaceData(loadWorkspaceSummary);
  return (
    <WorkspaceLayout
      page="analysis"
      storeName={data?.store_name}
      suggestionCount={data?.proposed_count}
      latestResult={data?.latest_analyzed_at ?? null}
      loading={loading}
      error={error}
      canExport={Boolean(data)}
      onExport={exportUserWorkspace}
      onRefresh={refresh}
    >
      <div className="analysis-back">
        <Link className="button subtle" href="/user/products">
          <span aria-hidden="true">←</span>
          Quay lại danh mục sản phẩm
        </Link>
      </div>
      <AnalysisEvidence
        productId={params.get("product")}
        analysisId={params.get("analysis")}
        refreshVersion={refreshVersion}
        onAnalyzed={refresh}
      />
    </WorkspaceLayout>
  );
}

// Presentation association only: an action must already exist on this analysis.
const metricActionTypes: Record<string, readonly string[]> = {
  price: ["review_price"],
  image_count: ["review_images", "review_images_or_video"],
  has_video: ["review_video", "review_images_or_video"],
  description_length: ["complete_description"],
  rating_average: ["inspect_reviews"],
  review_count: ["inspect_reviews"],
  quantity_sold: ["verify_listing_and_stock", "verify_exposure"],
  observed_sales: ["verify_listing_and_stock", "verify_exposure"],
  sale_probability: ["verify_listing_and_stock", "verify_exposure"],
};
const actionTones: Record<string, string> = {
  review_price: "amber",
  review_images: "blue",
  review_video: "pink",
  review_images_or_video: "blue",
  complete_description: "purple",
  inspect_reviews: "red",
  verify_listing_and_stock: "green",
  verify_exposure: "green",
};
function peerValue(item: Record<string, unknown>) {
  if (item.metric === "peer_quality")
    return `Độ tương đồng trung bình: ${quantity(item.mean_peer_similarity)}`;
  if (item.metric === "quantity_sold") return value(item.reference_sales);
  if (item.metric === "peer_sales")
    return `Trung vị nhóm ${value(item.peer_median)} · mức thấp (P25) của ${value(item.selling_peer_count)} sản phẩm đã có bán: ${value(item.selling_peer_sales_p25)}`;
  if (item.metric === "has_video")
    return item.good_peer_share != null
      ? `${quantity(Number(item.good_peer_share) * 100)}% peer bán tốt có video (${quantity(item.good_peer_video_known_count)} mẫu đã biết)`
      : item.peer_share != null
        ? `${quantity(Number(item.peer_share) * 100)}% peer có video`
        : "—";
  return value(item.peer_median);
}
function value(v: unknown) {
  return v === null || v === undefined
    ? "—"
    : typeof v === "boolean"
      ? v
        ? "Có"
        : "Không"
      : typeof v === "number"
        ? quantity(v)
        : String(v);
}

function AnalysisEvidence({
  productId,
  analysisId,
  refreshVersion,
  onAnalyzed,
}: {
  productId: string | null;
  analysisId: string | null;
  refreshVersion: number;
  onAnalyzed: () => void;
}) {
  const range = useAnalysisDateRange();
  const lookupId = productId ?? analysisId;
  const lookupKey = productId ? "product_id" : "analysis_id";
  const lookup = `${lookupKey}:${lookupId ?? ""}`;
  const query = new URLSearchParams({ from: range.from, to: range.to });
  if (lookupId) query.set(lookupKey, lookupId);
  const path = `analysis-workspace?${query}`;
  const [workspace, setWorkspace] = useState<{
    path: string;
    productPath: string;
    lookup: string;
    version: number;
    data: AnalysisWorkspace;
  }>();
  const [detail, setDetail] = useState<ProductAnalysis>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  const [detailFailure, setDetailFailure] = useState<{
    id: string;
    message: string;
  }>();
  const current =
    workspace?.path === path || workspace?.productPath === path
      ? workspace.data
      : undefined;

  useEffect(() => {
    if (
      workspace?.version === refreshVersion &&
      (workspace.path === path || workspace.productPath === path)
    )
      return;
    const controller = new AbortController();
    void api<{ data: AnalysisWorkspace }>(path, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const productQuery = new URLSearchParams(path.split("?")[1]);
        productQuery.delete("analysis_id");
        if (data.product) productQuery.set("product_id", data.product.id);
        setWorkspace({
          path,
          productPath: `analysis-workspace?${productQuery}`,
          lookup,
          version: refreshVersion,
          data,
        });
        setFailure(undefined);
        setDetail(undefined);
        setDetailFailure(undefined);
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted)
          setFailure({ path, message: err.message });
      });
    return () => controller.abort();
  }, [lookup, path, refreshVersion, workspace]);

  // Keep the product visible during date changes only when the lookup still
  // identifies the same product. A new product shows the loading state.
  const sameProduct =
    workspace &&
    (workspace.lookup === lookup ||
      (productId !== null && workspace.data.product?.id === productId));
  const displayed = current ?? (sameProduct ? workspace.data : undefined);
  const product = displayed?.product;
  const hasAnalysis = displayed?.has_analysis;
  const inRange = current?.timeline ?? [];
  const latest = current?.latest;
  const selectedId = inRange.some((row) => row.id === analysisId)
    ? analysisId
    : latest?.analysis.id;
  const historicalId =
    selectedId && selectedId !== latest?.analysis.id ? selectedId : null;

  useEffect(() => {
    if (!historicalId || !product) return;
    const controller = new AbortController();
    void api<{ data: ProductAnalysis }>(
      `products/${encodeURIComponent(product.id)}/analyses/${encodeURIComponent(historicalId)}`,
      { signal: controller.signal },
    )
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setDetail(data);
          setDetailFailure(undefined);
        }
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted)
          setDetailFailure({ id: historicalId, message: err.message });
      });
    return () => controller.abort();
  }, [historicalId, product, refreshVersion]);

  const result = historicalId
    ? detail?.analysis.id === historicalId
      ? detail
      : undefined
    : latest;
  const analysis = result?.analysis;
  const suggestions = result?.actions ?? [];
  function selectAnalysis(id?: string) {
    const url = new URL(window.location.href);
    if (!productId && !analysisId && !id) return;
    if (product) url.searchParams.set("product", product.id);
    if (id) url.searchParams.set("analysis", id);
    else url.searchParams.delete("analysis");
    window.history.replaceState(null, "", url);
  }
  if (failure?.path === path)
    return (
      <Panel>
        <ErrorPopup message={failure.message} />
      </Panel>
    );
  if (!product)
    return current ? (
      <Empty title="Catalog chưa có sản phẩm" />
    ) : (
      <WorkspaceSkeleton label="Đang tải phân tích…" variant="analysis" />
    );
  const input = analysis?.input_snapshot_json ?? {};
  const observed = input.quantity_sold ?? null,
    reference = analysis?.reference_sold ?? null;
  const items = Array.isArray(analysis?.evidence_json?.items)
    ? (analysis.evidence_json.items as Record<string, unknown>[])
    : [];
  const comparison = analysis?.comparison_json ?? {};
  const undecided = isInsufficient(analysis?.status);
  const benchMax = Math.max(
    Number(observed ?? 0),
    Number(reference ?? 0),
    Number(analysis?.prediction_upper ?? 0),
    1,
  );
  const title =
    typeof input.product_name === "string"
      ? input.product_name
      : typeof input.name === "string"
        ? input.name
        : product.name;
  const observedAt = input.source_captured_at ?? input.observed_at;
  return (
    <>
      <div className="analysis-product panel">
        <ProductIdentity
          name={title}
          image={product.thumbnail_url}
          imageSize={300}
          detail={analysis?.product_type ?? product.category_name}
          code={productCode(product)}
        >
          <dl className="product-metrics">
            <div>
              <dt>Giá</dt>
              <dd className="product-price">
                {price(
                  analysis
                    ? input.price == null
                      ? null
                      : String(input.price)
                    : product.price,
                  product.currency,
                )}
              </dd>
            </div>
            <div>
              <dt>Số bán</dt>
              <dd>{quantity(analysis ? input.quantity_sold : product.quantity_sold)}</dd>
            </div>
            <div>
              <dt>Điểm đánh giá</dt>
              <dd>
                <Icon name="star" size={16} />
                {quantity(analysis ? input.rating_average : product.rating_average)}
              </dd>
            </div>
            <div>
              <dt>Lượt đánh giá</dt>
              <dd>{quantity(analysis ? input.review_count : product.review_count)}</dd>
            </div>
          </dl>
          <div className="catalog-product-status">
            {(analysis || hasAnalysis !== true) && (
              <StatusBadge status={analysis?.status} />
            )}
            {product.archived_at && <span className="badge gray">Đã lưu trữ</span>}
          </div>
          <div className="analysis-product-actions">
            {current && !product.archived_at && (
              <RunAnalysisButton
                key={product.id}
                productId={product.id}
                productName={title}
                onAnalyzed={() => {
                  const url = new URL(window.location.href);
                  url.searchParams.set("product", product.id);
                  url.searchParams.delete("analysis");
                  window.history.replaceState(null, "", url);
                  range.reset();
                  onAnalyzed();
                }}
              />
            )}
            <Link className="button subtle" href={"/user/products"}>
              Chọn sản phẩm khác
            </Link>
            <button
              type="button"
              className="button subtle"
              disabled={!analysis}
              onClick={() =>
                exportSaved(`analysis-${analysis!.id}`, {
                  product,
                  analysis,
                  suggestions,
                })
              }
            >
              <Icon name="download" size={16} />
              Xuất kết quả đã lưu
            </button>
          </div>
        </ProductIdentity>
      </div>
      {analysis && (
        <div className="diagnosis">
          <span className="tile-icon pink">
            <Icon name="sparkles" />
          </span>
          <div>
            <span className="eyebrow">CHẨN ĐOÁN HIỆU QUẢ BÁN HÀNG</span>
            <h3>{analysisLabels[analysis.status] ?? analysis.status}</h3>
            <p>
              {typeof analysis.evidence_json?.explanation === "string"
                ? analysis.evidence_json.explanation
                : "Xem bằng chứng đối chiếu và các bước khắc phục đề xuất bên dưới."}
            </p>
            <div className="diagnosis-metrics-strip">
              <span>
                Số bán của shop: <strong>{quantity(observed)} đơn</strong>
              </span>
              <span>
                Mức tham chiếu nhóm:{" "}
                <strong>
                  {reference === null ? "Chưa đủ cơ sở" : `${quantity(reference)} đơn`}
                </strong>
              </span>
              {analysis.prediction_lower != null &&
                analysis.prediction_upper != null && (
                  <span>
                    Khoảng phổ biến:{" "}
                    <strong>
                      {quantity(analysis.prediction_lower)} –{" "}
                      {quantity(analysis.prediction_upper)} đơn
                    </strong>
                  </span>
                )}
            </div>
            {(observed != null || reference != null) && (
              <div className="benchmark-box">
                <div className="benchmark-labels">
                  <span>
                    <strong style={{ color: "#f43f5e" }}>●</strong> Của shop:{" "}
                    <strong>{quantity(observed)} đơn</strong>
                  </span>
                  <span>
                    <strong style={{ color: "#8b5cf6" }}>●</strong> Mức tham
                    chiếu nhóm:{" "}
                    <strong>
                      {reference === null
                        ? "Chưa đủ cơ sở"
                        : `${quantity(reference)} đơn`}
                    </strong>
                    {analysis.sales_gap !== null && (
                      <>
                        {" "}
                        ({Number(analysis.sales_gap) > 0 ? "+" : ""}
                        {quantity(analysis.sales_gap)} đơn)
                      </>
                    )}
                  </span>
                </div>
                <div className="benchmark-track" aria-hidden="true">
                  {analysis.prediction_lower != null &&
                    analysis.prediction_upper != null && (
                      <span
                        className="benchmark-range"
                        style={{
                          left: `${Math.min(100, Math.max(0, (Number(analysis.prediction_lower) / benchMax) * 100))}%`,
                          width: `${Math.min(100, Math.max(4, ((Number(analysis.prediction_upper) - Math.max(0, Number(analysis.prediction_lower))) / benchMax) * 100))}%`,
                        }}
                      />
                    )}
                  {reference !== null && (
                    <span
                      className="benchmark-marker reference"
                      style={{
                        left: `${Math.min(100, Math.max(0, (Number(reference) / benchMax) * 100))}%`,
                      }}
                    />
                  )}
                  {observed !== null && (
                    <span
                      className="benchmark-marker observed"
                      style={{
                        left: `${Math.min(100, Math.max(0, (Number(observed) / benchMax) * 100))}%`,
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
          <StatusBadge status={analysis.status}>Kết quả đang xem</StatusBadge>
        </div>
      )}
      {analysis && undecided && <InsufficientReason analysis={analysis} />}
      {hasAnalysis !== false && (
        <AnalysisTimeline
          rows={inRange}
          range={range}
          onRangeChange={() => selectAnalysis()}
          currentId={selectedId ?? undefined}
          onSelect={selectAnalysis}
        />
      )}
      {historicalId && detailFailure?.id === historicalId ? (
        <Panel>
          <ErrorPopup message={detailFailure.message} />
        </Panel>
      ) : !current || (historicalId && !analysis) ? (
        <WorkspaceSkeleton label="Đang tải bằng chứng…" />
      ) : current.has_analysis === false ? (
        <Empty
          title="Sản phẩm đã chọn chưa có kết quả phân tích"
          description={null}
        />
      ) : !analysis ? (
        <Empty
          title="Chưa có bằng chứng trong khoảng đã chọn"
          description="Thử chọn khoảng ngày khác."
        />
      ) : (
        <>
          <Panel
            title="Việc nên làm với sản phẩm này"
            subtitle="Xếp theo thứ tự ưu tiên, kèm số liệu so với hàng tương tự"
          >
            <div className={`root-cause-grid${suggestions.some((row) => row.guidance) ? " guided" : ""}`}>
              {suggestions.map((row, index) => {
                const matchedItem = items.find((item) =>
                  metricActionTypes[String(item.metric)]?.includes(row.type),
                );
                const rawPriority = String(
                  row.original_suggestion_json.priority ?? "",
                ).toLowerCase();
                const guidance = row.guidance;
                const severity = guidance
                  ? ({ now: "high", next: "medium", later: "info", reference: "good" })[guidance.priority]
                  : rawPriority === "high" || rawPriority === "1"
                    ? "high"
                    : rawPriority === "low"
                      ? "good"
                      : index === 0
                        ? "high"
                        : "medium";
                return (
                  <article
                    className={`root-cause-card ${severity}`}
                    id={`analysis-action-${row.id}`}
                    tabIndex={-1}
                    key={row.id}
                  >
                    <div className="root-cause-head">
                      <Badge tone={actionTones[row.type] ?? "purple"}>
                        {actionTypeLabels[row.type] ?? row.type}
                      </Badge>
                      <Badge
                        tone={guidance ? priorityTones[guidance.priority]
                          : severity === "high"
                            ? "red"
                            : severity === "medium"
                              ? "amber"
                              : "green"
                        }
                      >
                        {guidance ? guidance.priority_label
                          : severity === "high"
                          ? "Ưu tiên cao"
                          : severity === "medium"
                            ? "Cần kiểm tra"
                            : "Gợi ý bổ sung"}
                      </Badge>
                    </div>
                    <h3>{actionTitle(row)}</h3>
                    {guidance ? <SuggestionGuide guidance={guidance} /> : <>
                    <div className="root-cause-compare">
                      {matchedItem && (
                        <span>
                          Shop: <strong>{value(matchedItem.observed)}</strong> · Nhóm
                          tương đồng: <strong>{peerValue(matchedItem)}</strong>
                        </span>
                      )}
                      <span>
                        <strong>Bằng chứng:</strong>{" "}
                        {String(
                          row.original_suggestion_json.evidence ??
                            row.information_needed ??
                            "Chưa có",
                        )}
                      </span>
                    </div>
                    <div className="root-cause-tip">
                      <strong>Cách khắc phục:</strong>{" "}
                      {String(
                        row.original_suggestion_json.hypothesis ??
                          row.description ??
                          "Chưa có",
                      )}
                    </div>
                    </>}
                    <Link
                      className="button primary small root-cause-cta"
                      href={`/user/suggestions?analysis=${analysis.id}`}
                    >
                      Mở trong danh sách việc{" "}
                      <Icon name="arrow" size={14} />
                    </Link>
                  </article>
                );
              })}
            </div>
            {!suggestions.length && (
              <Empty
                title="Không có đề xuất trong kết quả này"
                description="Hệ thống chỉ tạo đề xuất khi có đủ bằng chứng đối chiếu rõ ràng."
              />
            )}
          </Panel>
          <Panel
            title="Bằng chứng quan sát"
            subtitle={`Kết quả lúc ${analysisTime.format(new Date(analysis.analyzed_at))}`}
            action={
              analysis.id !== latest?.analysis.id && (
                <button
                  type="button"
                  className="button subtle small"
                  onClick={() => selectAnalysis()}
                >
                  Về mốc mới nhất
                </button>
              )
            }
          >
            {undecided && <ObservableSummary analysis={analysis} />}
            <div className="table-card responsive-kv-card">
              <div className="table-scroll">
                <table className="responsive-kv-table" aria-label="Bằng chứng theo từng yếu tố">
                  <thead>
                    <tr>
                      <th>YẾU TỐ</th>
                      <th>HIỆN TRẠNG</th>
                      <th>CƠ SỞ ĐỐI CHIẾU</th>
                      <th>CHÊNH LỆCH</th>
                      <th>HÀNH ĐỘNG RÀ SOÁT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, index) => {
                      const actions = suggestions.filter((row) =>
                        metricActionTypes[String(item.metric)]?.includes(
                          row.type,
                        ),
                      );
                      return (
                        <tr key={index}>
                          <td className="responsive-kv-title">
                            {metricLabels[String(item.metric)] ??
                              String(item.metric)}
                          </td>
                          <td data-label="Hiện trạng">
                            {item.metric === "peer_quality"
                              ? `${quantity(item.peer_count)} sản phẩm`
                              : value(item.observed)}
                          </td>
                          <td data-label="Cơ sở đối chiếu">{peerValue(item)}</td>
                          <td data-label="Chênh lệch">{value(item.difference)}</td>
                          <td data-label="Hành động rà soát">
                            {actions.length ? (
                              <div className="evidence-review-actions">
                                {actions.map((row) => (
                                  <a
                                    key={row.id}
                                    className={`badge ${actionTones[row.type] ?? "purple"}`}
                                    href={`#analysis-action-${row.id}`}
                                    title={
                                      typeof row.original_suggestion_json
                                        .action === "string"
                                        ? row.original_suggestion_json.action
                                        : row.title
                                    }
                                  >
                                    {actionTypeLabels[row.type] ?? row.type}
                                    <Icon name="arrow" size={12} />
                                  </a>
                                ))}
                              </div>
                            ) : (
                              <span className="muted">Chưa có đề xuất</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            {!items.length && (
              <Empty
                title="Chưa có bằng chứng chi tiết"
                description="Kết quả này chưa có dữ liệu đối chiếu theo từng yếu tố."
              />
            )}
          </Panel>
          {undecided && <UnblockPanel analysis={analysis} />}
          <Panel title="Phạm vi, đối chiếu nhóm & Hành động tiếp theo">
            <div className="action-banner">
              <div>
                <h3>Chuyển đề xuất vào bảng việc cần làm</h3>
                <p>
                  Chấp nhận, từ chối hoặc theo dõi tiến độ sửa tin đăng của đúng
                  kết quả phân tích này.
                </p>
              </div>
              <Link
                className="button primary"
                href={`/user/suggestions?analysis=${analysis.id}`}
              >
                <Icon name="sparkles" size={18} />
                Xem đề xuất
              </Link>
            </div>
            <div className="notice">
              <Icon name="shield" />
              <span>
                {analysis.status_schema_version === "ml_v2"
                  ? "Phân tích thử nghiệm, cần rà soát. "
                  : ""}
                {analysis.limitation_note ??
                  "Tham chiếu từ snapshot, không phải dự báo hoặc cam kết tăng doanh số."}
              </span>
            </div>
            <p className="muted">
              Thời điểm phân tích:{" "}
              {new Date(
                analysis.scored_at ?? analysis.analyzed_at,
              ).toLocaleString("vi-VN")}{" "}
              · Thời điểm quan sát nguồn:{" "}
              {typeof observedAt === "string"
                ? new Date(observedAt).toLocaleString("vi-VN")
                : "Chưa xác định"}
            </p>
            <details className="audit-details">
              <summary>Xem chi tiết đối chiếu nhóm tương đồng & thông số đã lưu</summary>
              <div className="context-grid" style={{ marginTop: "12px", marginBottom: "12px" }}>
                <div className="tinted">
                  <small>Nhóm sản phẩm</small>
                  <strong>{analysis.product_type ?? "Chưa có nhãn"}</strong>
                </div>
                <div className="tinted">
                  <small>Số mẫu đối chiếu</small>
                  <strong>{quantity(comparison.peer_count)} sản phẩm</strong>
                </div>
                <div className="tinted">
                  <small>Giá trung vị nhóm</small>
                  <strong>
                    {comparison.peer_median_price == null
                      ? "—"
                      : price(
                          String(comparison.peer_median_price),
                          product.currency,
                        )}
                  </strong>
                </div>
                <div className="tinted">
                  <small>Chất lượng kết quả</small>
                  <strong>
                    {analysis.config_json.quality_acceptance === true
                      ? "Theo đánh giá của đợt chạy"
                      : "Thử nghiệm, cần rà soát"}
                  </strong>
                </div>
              </div>
              {suggestions.map((row) => (
                <p key={row.id}>
                  Cần xác minh:{" "}
                  {String(
                    row.original_suggestion_json.validation_needed ??
                      row.information_needed ??
                      "Chưa có thông tin",
                  )}
                </p>
              ))}
              <p>
                Mô hình: {analysis.model_version ?? "Chưa có"} · Quy tắc:{" "}
                {analysis.pipeline_version} · Taxonomy:{" "}
                {analysis.taxonomy_version ?? "Chưa có"}
              </p>
              <pre className="connected-json">
                {JSON.stringify(
                  {
                    config: analysis.config_json,
                    comparison: analysis.comparison_json,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          </Panel>
        </>
      )}
    </>
  );
}
