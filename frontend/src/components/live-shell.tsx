"use client";
import { ErrorPopup } from "@/components/popup";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Account } from "@/types/api";
import { Header } from "./layout/header";
import { Sidebar } from "./layout/sidebar";
import { ChatWidget } from "./chat-widget";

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
  const mainRef = useRef<HTMLElement>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  useEffect(() => {
    const update = () => setShowBackToTop(window.scrollY > 400);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  function backToTop() {
    mainRef.current?.focus({ preventScroll: true });
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "instant" : "smooth" });
  }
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
        <main ref={mainRef} id="main-content" className="main-content" tabIndex={-1}>
          {error && <ErrorPopup message={error} />}
          {children}
        </main>
        {showBackToTop && !open && (
          <button
            type="button"
            className="button subtle back-to-top"
            aria-label="Lên đầu trang"
            title="Lên đầu trang"
            onClick={backToTop}
          >
            <span aria-hidden="true">↑</span>
          </button>
        )}
        {account.role === "user" && !open && <ChatWidget key={account.id} accountId={account.id} />}
      </div>
    </div>
  );
}
