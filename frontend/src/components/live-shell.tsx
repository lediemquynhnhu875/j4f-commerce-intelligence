"use client";
import { ErrorPopup } from "@/components/popup";
import { useState, type ReactNode } from "react";
import type { Account } from "@/types/api";
import { Header } from "./layout/header";
import { Sidebar } from "./layout/sidebar";
import { Icon } from "./ui";

import { workspacePages } from "@/lib/workspace-pages";

export function LiveShell({
  account,
  page,
  children,
  suggestionCount = 0,
  storeName,
  onLogout,
}: {
  account: Account;
  page: string;
  children: ReactNode;
  suggestionCount?: number;
  storeName?: string;
  onLogout: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    try {
      await onLogout();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <div className={`app-shell live-app-shell ${account.role}`}>
      <a className="skip-link" href="#main-content">
        Đến nội dung chính
      </a>
      <Sidebar
        role={account.role}
        page={page}
        open={open}
        onClose={() => setOpen(false)}
        onLogout={() => void logout()}
        pages={workspacePages[account.role]}
        suggestionCount={suggestionCount}
      />
      <div className="workspace">
        <Header
          role={account.role}
          page={page}
          onOpenMenu={() => setOpen(true)}
          account={account}
          pages={workspacePages[account.role]}
          storeName={storeName}
          suggestionCount={suggestionCount}
        />
        <main id="main-content" className="main-content">
          {error && <ErrorPopup message={error} />}
          {children}
          <footer className="app-footer">
            <span>
              <Icon name="shield" size={14} /> Sellens · Trợ lý phân tích bán hàng
            </span>
            <span>Đề xuất dựa trên dữ liệu đối chiếu · Hỗ trợ ra quyết định</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
