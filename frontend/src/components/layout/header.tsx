"use client";
import type { Role, WorkspacePage } from "@/lib/workspace-pages";
import type { Account } from "@/types/api";
import { NotificationCenter } from "../notification-center";
import { Icon } from "../ui";

export function Header({
  role,
  page,
  onOpenMenu,
  account,
  pages,
  storeName,
  suggestionCount = 0,
}: {
  role: Role;
  page: string;
  onOpenMenu: () => void;
  account: Account;
  pages: WorkspacePage[];
  storeName?: string;
  suggestionCount?: number;
}) {
  const initials = account.full_name
    .split(" ")
    .slice(-2)
    .map((part) => part[0])
    .join("");
  return (
    <header className="topbar">
      <button
        type="button"
        className="menu-button icon-button"
        aria-label="Mở menu"
        onClick={onOpenMenu}
      >
        <Icon name="menu" />
      </button>
      <div className="topbar-context">
        {role === "user" ? (
          <span className="store-pill">
            <Icon name="store" size={16} />
            <span>
              Cửa hàng:
              <strong> {storeName ?? "Đang tải cửa hàng…"}</strong>
            </span>
          </span>
        ) : (
          <div>
            <strong>Quản trị hệ thống Sellens</strong>
            <small>
              <i className="dot" /> Dữ liệu đã kết nối
            </small>
          </div>
        )}
        <Icon name="chevron" size={14} />
        <span className="topbar-page">
          {pages.find((p) => p.slug === page)?.label}
        </span>
      </div>
      <div className="topbar-right">
        <NotificationCenter
          key={account.id}
          account={account}
          suggestionCount={suggestionCount}
        />
        <div className="profile">
          <div>
            <strong>{account.full_name}</strong>
            <small>{account.is_guest ? "Khách · Demo chung" : role === "admin" ? "Quản trị viên" : "Chủ cửa hàng"}</small>
          </div>
          <span className="avatar">{initials}</span>
        </div>
      </div>
    </header>
  );
}
