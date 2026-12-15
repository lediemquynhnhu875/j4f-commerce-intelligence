"use client";
import { ErrorPopup } from "@/components/popup";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Account } from "@/types/api";
import { Header } from "./layout/header";
import { Sidebar } from "./layout/sidebar";
import { ChatWidget } from "./chat-widget";

import { api } from "@/lib/api-client";
import { GuestChanges } from "@/lib/use-workspace-data";
import { workspacePages } from "@/lib/workspace-pages";

type StoreHeader = { storeName?: string; suggestionCount?: number };
const HeaderUpdate = createContext<(header: StoreHeader) => void>(() => {});

// Keep the current store visible while the next page fetches its own summary.
export function useStoreHeader(storeName?: string | null, suggestionCount?: number) {
  const update = useContext(HeaderUpdate);
  useEffect(() => {
    if (storeName != null || suggestionCount != null) {
      update({ storeName: storeName ?? undefined, suggestionCount });
    }
  }, [storeName, suggestionCount, update]);
}

function useGuestChanges(account: Account) {
  const [changes, setChanges] = useState(0);
  const lastSeen = useRef(account.guest_revision);

  useEffect(() => {
    if (!account.is_guest) return;
    const controller = new AbortController();
    let pending = false;
    const paused = () => document.hidden || document.querySelector(
      'dialog[open], [role="dialog"], [role="alertdialog"], [aria-busy="true"], input:focus, textarea:focus, select:focus',
    );
    async function check() {
      if (pending || paused()) return;
      pending = true;
      try {
        const { data } = await api<{ data: { revision: string } }>("auth/guest-revision", {
          signal: controller.signal,
        });
        if (controller.signal.aborted || paused() || !data?.revision || data.revision === lastSeen.current) return;
        lastSeen.current = data.revision;
        setChanges((count) => count + 1);
        window.dispatchEvent(new Event("sellens-notifications-changed"));
      } catch {
        // Keep the current view on transient failures. The API client handles expiry.
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(check, 10000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [account.is_guest, account.id]);
  return changes;
}

export function LiveShell({
  account,
  page,
  children,
  onLogout,
}: {
  account: Account;
  page: string;
  children: ReactNode;
  onLogout: () => Promise<void>;
}) {
  const changes = useGuestChanges(account);
  const [{ storeName, suggestionCount }, updateHeader] = useState<StoreHeader>({});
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
          <HeaderUpdate.Provider value={updateHeader}>
            <GuestChanges.Provider value={changes}>{children}</GuestChanges.Provider>
          </HeaderUpdate.Provider>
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
        {account.role === "user" && (
          <div hidden={open}><ChatWidget /></div>
        )}
      </div>
    </div>
  );
}
