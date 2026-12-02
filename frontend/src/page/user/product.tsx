"use client";
import { ErrorPopup, usePopup } from "@/components/popup";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { analysisColor } from "@/lib/status-colors";
import { useRouter, useSearchParams } from "next/navigation";
import {
  allPages,
  api,
  analysisLabels,
  display,
  price,
} from "@/lib/api-client";
import {
  failAnalysisRun,
  finishAnalysisRun,
  notifyChanged,
  startAnalysisRun,
} from "@/lib/notifications";
import type { CatalogProduct, Category, List, Product } from "@/types/api";
import { Empty, Icon, Panel } from "@/components/ui";
import { ProductIdentity } from "@/components/products/product-identity";
import { productCode } from "@/lib/analysis-presentation";
import { ImportProducts } from "@/components/products/import-products";
import { ProductFormModal } from "@/components/products/product-form-modal";
import { mlAnalysisLabels } from "@/lib/api-client";

import { WorkspaceLayout } from "@/components/layout/workspace-layout";
import { useWorkspaceData } from "@/lib/use-workspace-data";
import { loadWorkspaceSummary } from "@/lib/workspace-data";

async function loadCatalogHeader(signal: AbortSignal) {
  const [summary, categories] = await Promise.all([
    loadWorkspaceSummary(signal),
    allPages<Category>("categories", signal, 100),
  ]);
  return { summary, categories };
}

export default function UserProduct() {
  const { data, loading, error, refresh, refreshVersion } =
    useWorkspaceData(loadCatalogHeader);
  return (
    <WorkspaceLayout
      page="products"
      storeName={data?.summary.store_name}
      suggestionCount={data?.summary.proposed_count}
      latestResult={data?.summary.latest_analyzed_at ?? null}
      loading={loading}
      error={error}
      canExport={Boolean(data)}
      onExport={() => allPages<Product>("products", undefined, 100)}
      onRefresh={refresh}
    >
      <Catalog
        categories={data?.categories ?? []}
        legacyStatuses={data?.summary.legacy_statuses ?? []}
        refresh={refresh}
        refreshVersion={refreshVersion}
      />
    </WorkspaceLayout>
  );
}

function Catalog({
  categories,
  legacyStatuses,
  refresh,
  refreshVersion,
}: {
  categories: Category[];
  legacyStatuses: string[];
  refresh: () => void;
  refreshVersion: number;
}) {
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(() => params.get("category") ?? "");
  const [status, setStatus] = useState(() => params.get("status") ?? "");
  const [sort, setSort] = useState("");
  const [analysableOnly, setAnalysableOnly] = useState(false);
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [addingProduct, setAddingProduct] = useState(false);
  const [batchRunning, setBatchRunning] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);
  const popup = usePopup();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const query = new URLSearchParams({
    view: "catalog",
    page: String(page),
    limit: String(pageSize),
  });
  if (search) query.set("search", search);
  if (category) query.set("category_id", category);
  if (status) query.set("status", status);
  if (sort) query.set("sort", sort);
  if (analysableOnly) query.set("concluded_only", "true");
  if (archivedOnly) query.set("archived", "true");
  const path = `products?${query}`;
  type CatalogPage = List<CatalogProduct> & { undecided_count: number };
  const [result, setResult] = useState<{ path: string; value: CatalogPage }>();
  const [failure, setFailure] = useState<{ path: string; message: string }>();
  useEffect(() => {
    const controller = new AbortController();
    // Wait for typing to settle before querying the complete store catalog.
    const timeout = setTimeout(
      () => {
        void api<CatalogPage>(path, { signal: controller.signal })
          .then((value) => {
            if (controller.signal.aborted) return;
            const lastPage = Math.max(
              1,
              Math.ceil(value.pagination.total / pageSize),
            );
            if (page > lastPage) {
              setPage(lastPage);
              return;
            }
            setResult({ path, value });
            setFailure(undefined);
          })
          .catch((err: Error) => {
            if (!controller.signal.aborted)
              setFailure({ path, message: err.message });
          });
      },
      search ? 250 : 0,
    );
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [path, page, pageSize, search, refreshVersion]);

  const current = result?.path === path ? result.value : undefined;
  const error = failure?.path === path ? failure.message : "";
  const visible = current?.data ?? [];
  const total = current?.pagination.total ?? 0;
  const undecidedCount = current?.undecided_count ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const activePage = page;

  async function runBatchAnalysis() {
    if (batchRunning || !selected.length || archivedOnly) return;
    const targets = selected.map((id) => ({
      id,
      name:
        visible.find((row) => row.id === id)?.name ?? `Sản phẩm #${id}`,
    }));
    const batchId = crypto.randomUUID();
    let succeeded = 0;
    let failed = 0;
    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      setBatchRunning({
        done: index,
        total: targets.length,
        currentName: target.name,
      });
      const key = crypto.randomUUID();
      const tracked = startAnalysisRun({
        batchId,
        order: index + 1,
        productId: target.id,
        productName: target.name,
        idempotencyKey: key,
      });
      try {
        const { data } = await api<{ data: { id?: string; status: string } }>(
          `products/${encodeURIComponent(target.id)}/analyses`,
          {
            method: "POST",
            headers: { "Idempotency-Key": key },
          },
        );
        finishAnalysisRun(tracked.id, {
          analysisId: data.id,
          resultStatus: data.status,
        });
        succeeded++;
      } catch (err) {
        failAnalysisRun(tracked.id, (err as Error).message);
        failed++;
      }
    }
    setBatchRunning(null);
    notifyChanged();
    refresh();
    popup.notify(
      failed === 0
        ? `Đã phân tích xong ${succeeded} sản phẩm theo thứ tự. Mở biểu tượng chuông Thông báo để xem chi tiết từng sản phẩm.`
        : `Hoàn tất ${succeeded}/${targets.length} sản phẩm (${failed} lỗi). Mở biểu tượng chuông Thông báo để thử lại mục lỗi.`,
      "Phân tích hàng loạt hoàn tất",
    );
  }

  function onArchived(id: string) {
    setSelected((ids) => ids.filter((selectedId) => selectedId !== id));
    setResult((previous) => {
      if (previous?.path !== path || !previous.value.data.some((row) => row.id === id))
        return previous;
      const { value } = previous;
      return {
        ...previous,
        value: {
          ...value,
          data: value.data.filter((row) => row.id !== id),
          pagination: { ...value.pagination, total: value.pagination.total - 1 },
        },
      };
    });
    refresh();
  }

  const pageNumbers = [
    ...new Set([1, activePage - 1, activePage, activePage + 1, pages]),
  ]
    .filter((number) => number >= 1 && number <= pages)
    .sort((a, b) => a - b);
  return (
    <>
      {error && <ErrorPopup message={error} />}
      <Panel className="filters catalog-filters">
        <div className="filter-search-row">
          <div className="search-field">
            <Icon name="search" />
            <input
              aria-label="Tìm sản phẩm"
              placeholder="Tìm theo tên hoặc mã…"
              maxLength={200}
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setPage(1);
              }}
            />
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => setAddingProduct(true)}
          >
            <Icon name="plus" size={16} />
            Thêm sản phẩm
          </button>
          <ImportProducts refresh={refresh} />
        </div>
        <div className="quick-pills" role="tablist" aria-label="Bộ lọc nhanh">
          {[
            { label: "Tất cả", statusValue: "", archived: false },
            { label: "Phản hồi tốt nhưng bán thấp", statusValue: "positive_feedback_low_sales", archived: false },
            { label: "Tiềm năng chưa khai thác", statusValue: "untapped_potential", archived: false },
            { label: "Đang tốt", statusValue: "performing_well", archived: false },
            { label: "Chưa đủ dữ liệu", statusValue: "insufficient_data", archived: false },
            { label: "Đã lưu trữ", statusValue: "", archived: true },
          ].map((pill) => {
            const active = pill.archived
              ? archivedOnly
              : !archivedOnly && status === pill.statusValue;
            return (
              <button
                key={pill.label}
                type="button"
                role="tab"
                aria-selected={active}
                className={`quick-pill${active ? " active" : ""}`}
                onClick={() => {
                  setArchivedOnly(pill.archived);
                  setStatus(pill.statusValue);
                  setSelected([]);
                  setPage(1);
                }}
              >
                {pill.statusValue && (
                  <span
                    className="pill-dot"
                    style={{ background: analysisColor(pill.statusValue) }}
                    aria-hidden="true"
                  />
                )}
                {pill.label}
              </button>
            );
          })}
        </div>
        <div className="filter-row">
          <select
            aria-label="Danh mục sản phẩm"
            value={category}
            onChange={(event) => {
              setCategory(event.currentTarget.value);
              setPage(1);
            }}
          >
            <option value="">Danh mục: Tất cả</option>
            {categories.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Trạng thái phân tích"
            style={status ? { color: analysisColor(status) } : undefined}
            value={status}
            onChange={(event) => {
              setStatus(event.currentTarget.value);
              setPage(1);
            }}
          >
            <option value="">Trạng thái: Tất cả</option>
            <option value="no_analysis">Chưa có phân tích</option>
            {legacyStatuses
              .filter(
                (key) =>
                  !(key in mlAnalysisLabels) &&
                  key !== "no_analysis" &&
                  key !== "unanalyzed",
              )
              .map((key) => (
                <option key={key} value={key}>
                  {analysisLabels[key] ?? key}
                </option>
              ))}
            {Object.entries(mlAnalysisLabels).map(([key, label]) => (
              <option
                key={key}
                value={key}
                style={{ color: analysisColor(key) }}
              >
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button subtle"
            onClick={() => {
              setSearch("");
              setCategory("");
              setStatus("");
              setSort("");
              setSelected([]);
              setAnalysableOnly(false);
              setArchivedOnly(false);
              setPage(1);
            }}
          >
            Đặt lại
          </button>
          <label className="filter-toggle">
            <input
              type="checkbox"
              checked={analysableOnly}
              onChange={(event) => {
                setAnalysableOnly(event.currentTarget.checked);
                setPage(1);
              }}
            />
            Chỉ hiện mục có kết luận
            {undecidedCount > 0 && (
              <span className="muted"> ({undecidedCount} chưa đủ cơ sở)</span>
            )}
          </label>
          <label className="filter-toggle">
            <input
              type="checkbox"
              checked={archivedOnly}
              onChange={(event) => {
                setArchivedOnly(event.currentTarget.checked);
                setSelected([]);
                setPage(1);
              }}
            />
            Đã lưu trữ
          </label>
          <select
            aria-label="Sắp xếp sản phẩm"
            value={sort}
            onChange={(event) => {
              setSort(event.currentTarget.value);
              setPage(1);
            }}
          >
            <option value="">Sắp xếp: Mặc định</option>
            <option value="price">Giá: Thấp đến cao</option>
            <option value="sales">Số bán: Cao đến thấp</option>
          </select>
        </div>
      </Panel>
      {selected.length > 0 && (
        <div className="bulk-action-bar" role="region" aria-label="Thao tác hàng loạt">
          <span>
            Đã chọn <strong>{selected.length}</strong> sản phẩm
          </span>
          <div className="bulk-action-buttons">
            {!archivedOnly && (
              <button
                type="button"
                className="button subtle small"
                disabled={Boolean(batchRunning)}
                onClick={() => void runBatchAnalysis()}
              >
                <Icon name="sparkles" size={15} />
                {batchRunning
                  ? `Đang phân tích (${batchRunning.done + 1}/${batchRunning.total})…`
                  : `Phân tích hàng loạt (${selected.length})`}
              </button>
            )}
            <button
              type="button"
              className="button primary small"
              onClick={async () => {
                if (selected.length > 1) {
                  const confirmed = await popup.confirm(
                    `Trang phân tích hiện hiển thị chi tiết từng sản phẩm. Mở phân tích cho sản phẩm đầu tiên trong ${selected.length} sản phẩm đã chọn?`,
                    "Mở trang phân tích",
                  );
                  if (!confirmed) return;
                }
                router.push(`/user/analysis?product=${selected[0]}`);
              }}
            >
              <Icon name="sparkles" size={15} />
              Xem phân tích đã chọn ({selected.length})
            </button>
            <button
              type="button"
              className="button subtle small"
              onClick={() => setSelected([])}
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      )}
      <div className="table-card seller-catalog">
        <div className="catalog-results">
          <h2>Danh sách sản phẩm</h2>
          <span role="status">
            {current && `${total.toLocaleString("vi-VN")} sản phẩm`}
          </span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Chọn trang sản phẩm"
                    checked={
                      visible.length > 0 &&
                      visible.every((row) => selected.includes(row.id))
                    }
                    onChange={(event) =>
                      setSelected(
                        event.currentTarget.checked
                          ? [
                              ...new Set([
                                ...selected,
                                ...visible.map((row) => row.id),
                              ]),
                            ]
                          : selected.filter(
                              (id) => !visible.some((row) => row.id === id),
                            ),
                      )
                    }
                  />
                </th>
                <th>SẢN PHẨM</th>
                <th>DANH MỤC</th>
                <th>GIÁ</th>
                <th>SỐ BÁN</th>
                <th>ĐÁNH GIÁ</th>
                <th>TRẠNG THÁI</th>
                <th>ĐỀ XUẤT</th>
                <th>THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((product) => (
                <tr key={product.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${product.id}`}
                      checked={selected.includes(product.id)}
                      onChange={() =>
                        setSelected(
                          selected.includes(product.id)
                            ? selected.filter((id) => id !== product.id)
                            : [...selected, product.id],
                        )
                      }
                    />
                  </td>
                  <td>
                    <ProductIdentity
                      name={product.name}
                      image={product.thumbnail_url}
                      detail={
                        product.product_type ??
                        categories.find((row) => row.id === product.category_id)
                          ?.name
                      }
                      code={productCode(product)}
                    />
                  </td>
                  <td>
                    {categories.find((row) => row.id === product.category_id)
                      ?.name ?? "Chưa phân loại"}
                  </td>
                  <td>{price(product.price, product.currency)}</td>
                  <td>{display(product.quantity_sold)}</td>
                  <td>
                    <span className="rating">
                      <Icon name="star" size={14} />
                      {display(product.rating_average)} (
                      {display(product.review_count)})
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={product.latest_status ?? undefined}>
                      {analysisLabels[product.latest_status ?? ""] ??
                        "Chưa được phân tích"}
                    </StatusBadge>
                  </td>
                  <td>
                    {(() => {
                      const actions = product.action_titles;
                      if (!actions.length)
                        return <span className="muted">—</span>;
                      return (
                        <Link
                          href={`/user/analysis?product=${product.id}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            fontSize: "14px",
                            background: "rgba(51, 156, 255, 0.12)",
                            color: "#0066cc",
                            fontWeight: 500,
                            textDecoration: "none",
                          }}
                          title={actions.join("\n")}
                        >
                          <Icon name="sparkles" size={13} />
                          {actions.length === 1
                            ? actions[0]
                            : `${actions.length} đề xuất`}
                        </Link>
                      );
                    })()}
                  </td>
                  <td>
                    <div className="catalog-row-actions">
                      <Link
                        className="button subtle small"
                        href={`/user/analysis?product=${product.id}`}
                      >
                        Xem
                      </Link>
                      {!archivedOnly && (
                        <>
                          <button
                            type="button"
                            className="button subtle small"
                            aria-label={`Sửa ${product.name}`}
                            onClick={() => setEditingProductId(product.id)}
                          >
                            Sửa
                          </button>
                          <ArchiveProductButton product={product} onArchived={onArchived} />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!current && !error && <p role="status">Đang tải sản phẩm…</p>}
        {current && !visible.length && (
          archivedOnly ? <Empty title="Không có sản phẩm đã lưu trữ" /> :
          search || category || status || analysableOnly
            ? <p className="catalog-message">Không tìm thấy sản phẩm. Thử đổi từ khóa hoặc đặt lại bộ lọc.</p>
            : <Empty />
        )}
        <div className="table-footer">
          <span>
            Hiển thị{" "}
            {visible.length
              ? `${(activePage - 1) * pageSize + 1}–${Math.min(activePage * pageSize, total)}`
              : "0"}{" "}
            / {total} sản phẩm
          </span>
          <label>
            Số sản phẩm mỗi trang
            <select
              aria-label="Số sản phẩm mỗi trang"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <div className="pagination">
            <button
              type="button"
              aria-label="Trang trước"
              disabled={activePage <= 1}
              onClick={() => setPage(activePage - 1)}
            >
              ‹
            </button>
            {pageNumbers.map((number, index) => (
              <Fragment key={number}>
                {index > 0 && number - pageNumbers[index - 1] > 1 && (
                  <span aria-hidden="true">…</span>
                )}
                <button
                  type="button"
                  aria-label={`Trang ${number}`}
                  aria-current={activePage === number ? "page" : undefined}
                  className={activePage === number ? "active" : undefined}
                  onClick={() => setPage(number)}
                >
                  {number}
                </button>
              </Fragment>
            ))}
            <button
              type="button"
              aria-label="Trang sau"
              disabled={activePage >= pages}
              onClick={() => setPage(activePage + 1)}
            >
              ›
            </button>
          </div>
        </div>
      </div>
      {(addingProduct || editingProductId) && (
        <ProductFormModal
          productId={editingProductId}
          categories={categories}
          onClose={() => {
            setAddingProduct(false);
            setEditingProductId(null);
          }}
          onSaved={refresh}
        />
      )}
    </>
  );
}

function ArchiveProductButton({
  product,
  onArchived,
}: {
  product: CatalogProduct;
  onArchived: (id: string) => void;
}) {
  const popup = usePopup();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);

  async function archive() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const accepted = await popup.confirm(
        `Xóa “${product.name}” khỏi danh mục? Bạn vẫn có thể xem lịch sử phân tích trong mục Đã lưu trữ.`,
        "Xóa sản phẩm",
      );
      if (!accepted) return;
      await api(`products/${encodeURIComponent(product.id)}`, { method: "DELETE" });
      onArchived(product.id);
      notifyChanged();
      popup.notify("Bạn có thể tìm sản phẩm trong mục Đã lưu trữ.", "Đã xóa khỏi danh mục");
    } catch (error) {
      popup.notify((error as Error).message, "Không thể xóa sản phẩm");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      className="button danger small"
      aria-label={`Xóa ${product.name} khỏi danh mục`}
      disabled={pending}
      onClick={archive}
    >
      Xóa
    </button>
  );
}
