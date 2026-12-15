"use client";
import { ErrorPopup } from "@/components/popup";
import { useState, useRef, type FormEvent } from "react";
import { usePopup } from "@/components/popup";
import { api } from "@/lib/api-client";
import type { Account, List } from "@/types/api";
import { Badge, Empty, Modal, Panel } from "@/components/ui";
import {
  AdminListPagination,
  AdminListSearch,
  useAdminList,
} from "@/components/admin/admin-list";

import { WorkspaceSkeleton } from "@/components/layout/workspace-skeleton";
import { WorkspaceLayout } from "@/components/layout/workspace-layout";
import { exportAdminWorkspace } from "@/lib/workspace-data";
import { useAuth } from "@/page/auth";

export default function AdminAccounts() {
  const { account } = useAuth();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refresh = () => setRefreshVersion((version) => version + 1);
  return (
    <WorkspaceLayout
      page="accounts"
      onExport={exportAdminWorkspace}
      onRefresh={refresh}
    >
      <AccountsList
        actor={account}
        refresh={refresh}
        refreshVersion={refreshVersion}
      />
    </WorkspaceLayout>
  );
}

function AccountsList({
  actor,
  refresh,
  refreshVersion,
}: {
  actor: Account;
  refresh: () => void;
  refreshVersion: number;
}) {
  const popup = usePopup();
  const [status, setStatus] = useState("");
  const list = useAdminList<List<Account>>("admin/accounts", refreshVersion, {
    status,
  });
  const [overrides, setOverrides] = useState<Record<string, Account>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const inFlight = useRef(new Set<string>());
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("full_name")).trim();
    const email = String(form.get("email")).trim();
    if (!fullName) {
      setError("Vui lòng nhập họ tên.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await api("admin/accounts", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName,
          email,
          password: form.get("password"),
          role: form.get("role"),
        }),
      });
      setAdding(false);
      popup.notify("Đã tạo tài khoản và thiết lập quyền truy cập.");
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("full_name")).trim();
    const password = String(form.get("password") ?? "");
    const role = String(form.get("role")) as "user" | "admin";
    if (!fullName) {
      setError("Vui lòng nhập họ tên.");
      return;
    }
    if (password && password.length < 12) {
      setError("Mật khẩu mới phải có tối thiểu 12 ký tự.");
      return;
    }
    const payload: Record<string, unknown> = { full_name: fullName, role };
    if (password) payload.password = password;
    setPending(true);
    setError("");
    try {
      const result = await api<{ data: Account }>(
        `admin/accounts/${editing.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      );
      setOverrides((rows) => ({ ...rows, [editing.id]: result.data }));
      setEditing(null);
      popup.notify(
        password
          ? "Đã cập nhật tài khoản và đặt lại mật khẩu."
          : "Đã cập nhật thông tin tài khoản.",
      );
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function toggle(account: Account) {
    if (inFlight.current.has(account.id)) return;
    if (
      !(await popup.confirm(
        `${account.is_active ? "Tạm khóa" : "Kích hoạt"} tài khoản ${account.full_name}?`,
      ))
    )
      return;
    if (inFlight.current.has(account.id)) return;
    inFlight.current.add(account.id);
    setPendingIds(new Set(inFlight.current));
    setOverrides((rows) => ({
      ...rows,
      [account.id]: { ...account, is_active: !account.is_active },
    }));
    try {
      const result = await api<{ data: Account }>(
        `admin/accounts/${account.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_active: !account.is_active }),
        },
      );
      setOverrides((rows) => ({ ...rows, [account.id]: result.data }));
      if (status) refresh();
      popup.notify(
        result.data.is_active
          ? "Đã kích hoạt tài khoản."
          : "Đã tạm khóa tài khoản.",
      );
    } catch (error) {
      setOverrides((rows) => ({ ...rows, [account.id]: account }));
      popup.notify((error as Error).message, "Thay đổi trạng thái thất bại");
    } finally {
      inFlight.current.delete(account.id);
      setPendingIds(new Set(inFlight.current));
    }
  }
  return (
    <>
      <Panel
        title="Quản lý tài khoản"
        subtitle="Mỗi tài khoản User được gắn với một cửa hàng riêng"
        action={
          <button
            type="button"
            className="button primary"
            onClick={() => {
              setAdding(true);
              setError("");
            }}
          >
            Thêm tài khoản
          </button>
        }
      >
        <AdminListSearch
          label="Tìm theo tên hoặc email"
          onSubmit={list.submitSearch}
        >
          <select
            aria-label="Trạng thái tài khoản"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              list.setPage(1);
            }}
          >
            <option value="">Mọi trạng thái</option>
            <option value="active">Hoạt động</option>
            <option value="suspended">Tạm khóa</option>
          </select>
        </AdminListSearch>
        <div
          className="quick-pills"
          role="tablist"
          aria-label="Bộ lọc nhanh"
          style={{ marginTop: "0", marginBottom: "14px" }}
        >
          {[
            { value: "", label: "Tất cả", dot: "" },
            { value: "active", label: "Hoạt động", dot: "#10b981" },
            { value: "suspended", label: "Tạm khóa", dot: "#ef4444" },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              className={`quick-pill${status === tab.value ? " active" : ""}`}
              onClick={() => {
                setStatus(tab.value);
                list.setPage(1);
              }}
            >
              {tab.dot && (
                <span
                  className="pill-dot"
                  style={{ background: tab.dot }}
                  aria-hidden="true"
                />
              )}
              {tab.label}
            </button>
          ))}
        </div>
        {list.error && <ErrorPopup message={list.error} />}
        {!list.result && !list.error && (
          <WorkspaceSkeleton label="Đang tải tài khoản…" />
        )}
        <div className="table-card responsive-kv-card">
          <div className="table-scroll">
            <table className="responsive-kv-table">
              <thead>
                <tr>
                  <th>TÊN</th>
                  <th>EMAIL</th>
                  <th>VAI TRÒ</th>
                  <th>TRẠNG THÁI</th>
                  <th>THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {(list.result?.data ?? [])
                  .map((original) =>
                    overrides[original.id] &&
                    (overrides[original.id].updated_at ?? "") >=
                      (original.updated_at ?? "")
                      ? overrides[original.id]
                      : original,
                  )
                  .map((account) => (
                    <tr key={account.id}>
                      <td className="responsive-kv-title">{account.full_name}</td>
                      <td data-label="Email">{account.email}</td>
                      <td data-label="Vai trò">{account.role === "admin" ? "Admin" : "User"}</td>
                      <td data-label="Trạng thái">
                        <Badge tone={account.is_active ? "green" : "gray"}>
                          {account.is_active ? "Hoạt động" : "Tạm khóa"}
                        </Badge>
                      </td>
                      <td className="responsive-kv-actions">
                        <div className="catalog-row-actions">
                          <button
                            type="button"
                            className="button subtle small"
                            disabled={pendingIds.has(account.id)}
                            onClick={() => {
                              setEditing(account);
                              setError("");
                            }}
                          >
                            Sửa / Đổi MK
                          </button>
                          <button
                            type="button"
                            className="button subtle small"
                            disabled={
                              pendingIds.has(account.id) || account.id === actor.id
                            }
                            onClick={() => toggle(account)}
                          >
                            {pendingIds.has(account.id)
                              ? "Đang lưu…"
                              : account.is_active
                                ? "Tạm khóa"
                                : "Kích hoạt"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
        {list.result && !list.result.data.length && <Empty />}
        {list.result && (
          <AdminListPagination
            page={list.page}
            total={list.result.pagination.total}
            onChange={list.setPage}
          />
        )}
      </Panel>
      {adding && (
        <Modal
          title="Tạo tài khoản"
          onClose={() => {
            if (pending) return;
            setAdding(false);
            setError("");
          }}
        >
          <form className="connected-form" onSubmit={create}>
            <label>
              Họ tên
              <input name="full_name" maxLength={150} required />
            </label>
            <label>
              Email
              <input name="email" type="email" required autoComplete="off" />
            </label>
            <label>
              Mật khẩu
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </label>
            <label>
              Vai trò
              <select name="role">
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <p className="muted">
              Mật khẩu tối thiểu 12 ký tự. Tài khoản User được tạo kèm cửa hàng
              riêng.
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="popup-buttons">
              <button
                type="button"
                className="button subtle"
                disabled={pending}
                onClick={() => {
                  setAdding(false);
                  setError("");
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={pending}
              >
                {pending ? "Đang tạo…" : "Tạo tài khoản"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal
          title="Sửa thông tin & mật khẩu"
          onClose={() => {
            if (pending) return;
            setEditing(null);
            setError("");
          }}
        >
          <form
            className="connected-form"
            key={editing.id}
            onSubmit={saveEdit}
          >
            <label>
              Email
              <input value={editing.email} disabled />
            </label>
            <label>
              Họ tên
              <input
                name="full_name"
                maxLength={150}
                required
                defaultValue={editing.full_name}
              />
            </label>
            <label>
              Vai trò
              <select name="role" defaultValue={editing.role}>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label>
              Mật khẩu mới (để trống nếu giữ nguyên)
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Tối thiểu 12 ký tự"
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
                disabled={pending}
                onClick={() => {
                  setEditing(null);
                  setError("");
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={pending}
              >
                {pending ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
