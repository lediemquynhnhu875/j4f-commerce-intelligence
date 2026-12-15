"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api-client";
import type { Account } from "@/types/api";

type Session = { account: Account | null; loading: boolean; error: string };
const signedOut: Session = { account: null, loading: false, error: "" };
const checking: Session = { ...signedOut, loading: true };
const channelName = "sellens-session";

// Send only a change signal. Each tab must verify its own HttpOnly cookie.
export function announceSessionChange(action: "login" | "logout") {
  window.dispatchEvent(new Event(action === "logout" ? "sellens-session-expired" : "sellens-session-changed"));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage(action);
    channel.close();
  }
}

export function useLiveSession() {
  const [session, setSession] = useState<Session>(checking);
  const pending = useRef<AbortController | null>(null);

  const expire = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setSession(signedOut);
  }, []);

  const check = useCallback(async (blocking: boolean) => {
    if (pending.current && !blocking) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    if (blocking) setSession(checking);
    try {
      const { data } = await api<{ data: Account }>("auth/me", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setSession(data?.is_active ? { account: data, loading: false, error: "" } : signedOut);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setSession(signedOut);
      } else {
        // A transient network failure during a focus check should not tear down
        // the workspace. Every protected request still checks access server-side.
        setSession((prev) => prev.account ? prev : { ...signedOut, error: (error as Error).message });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, []);

  const refresh = useCallback(() => void check(true), [check]);
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === "visible") void check(false);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
    if (channel) channel.onmessage = ({ data }) => {
      if (data === "logout") expire();
      if (data === "login") refresh();
    };
    refresh();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", restore);
    window.addEventListener("sellens-session-expired", expire);
    window.addEventListener("sellens-session-changed", refresh);
    return () => {
      pending.current?.abort();
      pending.current = null;
      channel?.close();
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("sellens-session-expired", expire);
      window.removeEventListener("sellens-session-changed", refresh);
    };
  }, [check, expire, refresh]);

  return { ...session, refresh };
}
