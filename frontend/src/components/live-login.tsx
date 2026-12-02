"use client";
import { ErrorPopup } from "@/components/popup";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { Account } from "@/types/api";
import { Icon, Logo } from "./ui";

export function LiveLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ data: { account: Account } }>("auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setPassword("");
      window.dispatchEvent(new Event("sellens-session-changed"));
      router.push(`/${result.data.account.role}/overview`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <main
      className="login-screen login-simple"
      style={{
        backgroundImage:
          "linear-gradient(150deg, #cdc6ec 0%, #c8e2f8 30%, #eee3f7 57%, #f8c1dc 100%)",
      }}
    >
      <div className="login-form-side">
        <div className="login-form">
          <Logo />
          <h1>Đăng nhập</h1>
          <form onSubmit={submit}>
            <label htmlFor="email">Địa chỉ email</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <label htmlFor="password">Mật khẩu</label>
            <div className="password-field">
              <input
                id="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShow(!show)}
              >
                <Icon name="eye" />
              </button>
            </div>
            {error && <ErrorPopup message={error} />}
            <button className="button primary login-submit" disabled={pending}>
              {pending ? "Đang đăng nhập…" : "Đăng nhập"}
              <Icon name="arrow" />
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
