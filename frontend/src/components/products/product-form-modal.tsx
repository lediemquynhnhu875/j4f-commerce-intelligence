"use client";

import { useEffect, useState, type FormEvent } from "react";
import { usePopup } from "@/components/popup";
import { Modal } from "@/components/ui";
import { api } from "@/lib/api-client";
import { notifyChanged } from "@/lib/notifications";
import type { Category, Product } from "@/types/api";

export function ProductFormModal({
  productId,
  categories,
  onClose,
  onSaved,
}: {
  productId?: string | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = usePopup();
  const isEdit = Boolean(productId);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [fetched, setFetched] = useState<{
    id: string;
    data?: Partial<Product>;
    error?: string;
  }>();

  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    void api<{ data: Product }>(`products/${encodeURIComponent(productId)}`, {
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setFetched({ id: productId, data });
        }
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) {
          setFetched({ id: productId, error: err.message });
        }
      });
    return () => controller.abort();
  }, [productId]);

  const loading = Boolean(productId) && fetched?.id !== productId;
  const initial = fetched?.id === productId ? (fetched.data ?? {}) : {};
  const loadError = fetched?.id === productId ? (fetched.error ?? "") : "";
  const error = submitError || loadError;
  const setError = setSubmitError;

  function optionalNumber(value: FormDataEntryValue | null): number | null {
    const raw = String(value ?? "").trim();
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) {
      setError("Vui lòng nhập tên sản phẩm.");
      return;
    }
    const price = optionalNumber(form.get("price"));
    const originalPrice = optionalNumber(form.get("original_price"));
    const sold = optionalNumber(form.get("quantity_sold"));
    const rating = optionalNumber(form.get("rating_average"));
    const reviews = optionalNumber(form.get("review_count"));
    const images = optionalNumber(form.get("number_of_images"));

    if (
      [price, originalPrice, sold, rating, reviews, images].some(
        (v) => v !== null && Number.isNaN(v),
      )
    ) {
      setError("Vui lòng kiểm tra lại các trường số.");
      return;
    }

    const categoryRaw = String(form.get("category_id") ?? "").trim();
    const descriptionRaw = String(form.get("description") ?? "").trim();
    const payload = {
      name,
      category_id: categoryRaw || null,
      price,
      original_price: originalPrice,
      quantity_sold: sold === null ? null : Math.trunc(sold),
      rating_average: rating,
      review_count: reviews === null ? null : Math.trunc(reviews),
      number_of_images: images === null ? null : Math.trunc(images),
      has_video: form.get("has_video") === "on",
      description: descriptionRaw || null,
    };

    setSaving(true);
    setError("");
    try {
      if (productId) {
        await api(`products/${encodeURIComponent(productId)}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notifyChanged();
        notify(
          "Đã lưu thông tin mới. Bạn có thể nhấn Chạy phân tích để cập nhật đánh giá theo dữ liệu mới.",
          "Đã cập nhật sản phẩm",
        );
      } else {
        await api("products", {
          method: "POST",
          body: JSON.stringify({ ...payload, currency: "VND" }),
        });
        notifyChanged();
        notify(
          "Đã thêm sản phẩm vào cửa hàng. Mở Xem để chạy phân tích.",
          "Thêm sản phẩm thành công",
        );
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? "Cập nhật thông tin sản phẩm" : "Thêm sản phẩm mới"}
      onClose={() => !saving && onClose()}
    >
      {loading ? (
        <p role="status">Đang tải thông tin sản phẩm…</p>
      ) : (
        <form
          className="connected-form"
          key={productId ?? "new"}
          onSubmit={submit}
        >
          <label>
            Tên sản phẩm *
            <input
              name="name"
              required
              maxLength={500}
              defaultValue={initial.name ?? ""}
              placeholder="Ví dụ: Balo laptop chống nước 15.6 inch"
            />
          </label>
          <label>
            Danh mục
            <select
              name="category_id"
              defaultValue={initial.category_id ?? ""}
            >
              <option value="">Chưa phân loại</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <div className="form-two-cols">
            <label>
              Giá bán (VND)
              <input
                name="price"
                type="number"
                min={0}
                step="100"
                defaultValue={initial.price ?? ""}
              />
            </label>
            <label>
              Giá gốc trước giảm (VND)
              <input
                name="original_price"
                type="number"
                min={0}
                step="100"
                defaultValue={initial.original_price ?? ""}
              />
            </label>
          </div>
          <div className="form-two-cols">
            <label>
              Số lượng đã bán
              <input
                name="quantity_sold"
                type="number"
                min={0}
                step={1}
                defaultValue={initial.quantity_sold ?? ""}
              />
            </label>
            <label>
              Số lượng ảnh
              <input
                name="number_of_images"
                type="number"
                min={0}
                step={1}
                defaultValue={initial.number_of_images ?? ""}
              />
            </label>
          </div>
          <div className="form-two-cols">
            <label>
              Điểm đánh giá (0–5)
              <input
                name="rating_average"
                type="number"
                min={0}
                max={5}
                step="0.1"
                defaultValue={initial.rating_average ?? ""}
              />
            </label>
            <label>
              Số lượt đánh giá
              <input
                name="review_count"
                type="number"
                min={0}
                step={1}
                defaultValue={initial.review_count ?? ""}
              />
            </label>
          </div>
          <label className="filter-toggle">
            <input
              type="checkbox"
              name="has_video"
              defaultChecked={Boolean(initial.has_video)}
            />
            Sản phẩm đã có video giới thiệu
          </label>
          <label>
            Mô tả sản phẩm
            <textarea
              name="description"
              rows={3}
              defaultValue={initial.description ?? ""}
              placeholder="Chất liệu, kích thước, công dụng, hướng dẫn bảo quản…"
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="popup-buttons">
            <button
              type="button"
              className="button subtle"
              disabled={saving}
              onClick={onClose}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={saving}
            >
              {saving
                ? "Đang lưu…"
                : isEdit
                  ? "Lưu thay đổi"
                  : "Thêm sản phẩm"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
