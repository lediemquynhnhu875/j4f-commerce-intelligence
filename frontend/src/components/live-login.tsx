"use client";

import { ErrorPopup } from "@/components/popup";
import { OtpCodeInput } from "@/components/auth/otp-input";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { announceSessionChange } from "@/lib/use-live-session";
import { recordWelcomeNotification } from "@/lib/notifications";
import type { Account } from "@/types/api";
import { Badge, Icon, Logo } from "./ui";

type AuthMode = "login" | "register" | "register_otp" | "forgot";

const errorTextStyle = {
  margin: "5px 0 0",
  color: "#dc2626",
  fontSize: "11.5px",
  fontWeight: 600,
  lineHeight: 1.4,
} as const;

const invalidInputStyle = {
  borderColor: "#ef4444",
  boxShadow: "0 0 0 2px rgba(239, 68, 68, 0.14)",
} as const;

function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.96-.9 6.62-2.42l-3.3-2.56c-.9.6-2.06.96-3.32.96-2.55 0-4.72-1.72-5.49-4.04l-3.41 2.63C4.76 19.86 8.13 22 12 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.51 13.94A5.99 5.99 0 0 1 6.2 12c0-.67.12-1.33.31-1.94L3.1 7.43A9.97 9.97 0 0 0 2 12c0 1.61.39 3.14 1.1 4.57l3.41-2.63z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.02c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 3.02 14.7 2 12 2 8.13 2 4.76 4.14 3.1 7.43l3.41 2.63C7.28 7.74 9.45 6.02 12 6.02z"
      />
    </svg>
  );
}

export function LiveLogin() {
  return (
    <Suspense fallback={<main className="login-screen" />}>
      <LiveLoginContent />
    </Suspense>
  );
}

function LiveLoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const initialPrefill = params.get("google_prefill") ?? "";

  const [mode, setMode] = useState<AuthMode>(() =>
    params.get("tab") === "register" || initialPrefill ? "register" : "login",
  );
  const [notice, setNotice] = useState(() => params.get("hint") ?? "");
  const [error, setError] = useState(() => params.get("auth_error") ?? "");
  const [pending, setPending] = useState(false);

  const [guestEnabled, setGuestEnabled] = useState(false);
  const [guestPending, setGuestPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ data: { guest_enabled?: boolean } }>("auth/providers", {
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setGuestEnabled(data.guest_enabled === true);
    }).catch(() => {
      // An unavailable optional provider must not block regular sign-in.
    });
    return () => controller.abort();
  }, []);

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Register + Google prefill state
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regStore, setRegStore] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [regShowPassword, setRegShowPassword] = useState(false);
  const [regConfirmedInfo, setRegConfirmedInfo] = useState(false);
  const [googlePrefillToken, setGooglePrefillToken] = useState(initialPrefill);
  const [googleSyncedEmail, setGoogleSyncedEmail] = useState("");
  const [regOtp, setRegOtp] = useState("");
  const [regCooldown, setRegCooldown] = useState(0);
  const [regSubmitted, setRegSubmitted] = useState(false);

  // Forgot password state
  const [forgotStep, setForgotStep] = useState<1 | 2 | 3>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotOtp, setForgotOtp] = useState("");
  const [forgotOtpVerified, setForgotOtpVerified] = useState(false);
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");
  const [forgotShowPassword, setForgotShowPassword] = useState(false);
  const [forgotCooldown, setForgotCooldown] = useState(0);
  const [forgotSubmitted, setForgotSubmitted] = useState(false);

  const regPasswordError =
    (regPassword.length > 0 || regSubmitted) && regPassword.length < 8
      ? `Mật khẩu cần tối thiểu 8 ký tự.`
      : "";
  const regConfirmError =
    (regConfirmPassword.length > 0 || regSubmitted) &&
    regConfirmPassword !== regPassword
      ? "Mật khẩu nhập lại không khớp."
      : "";
  const forgotPasswordError =
    (forgotNewPassword.length > 0 || forgotSubmitted) &&
    forgotNewPassword.length < 8
      ? `Mật khẩu cần tối thiểu 8 ký tự (hiện có ${forgotNewPassword.length}/8).`
      : "";
  const forgotConfirmError =
    (forgotConfirmPassword.length > 0 || forgotSubmitted) &&
    forgotConfirmPassword !== forgotNewPassword
      ? "Mật khẩu nhập lại không khớp."
      : "";

  useEffect(() => {
    if (!initialPrefill) return;
    const controller = new AbortController();
    void api<{
      data: { email: string; full_name: string; prefill_token: string };
    }>(`auth/google/prefill?token=${encodeURIComponent(initialPrefill)}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRegName(res.data.full_name);
        setRegEmail(res.data.email);
        setGoogleSyncedEmail(res.data.email);
        setGooglePrefillToken(res.data.prefill_token);
        if (!regStore) {
          setRegStore(`Cửa hàng ${res.data.full_name}`);
        }
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted && err.name !== "AbortError") {
          setError(err.message);
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrefill]);

  useEffect(() => {
    if (regCooldown <= 0) return;
    const id = window.setTimeout(() => setRegCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [regCooldown]);

  useEffect(() => {
    if (forgotCooldown <= 0) return;
    const id = window.setTimeout(() => setForgotCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [forgotCooldown]);

  function switchTab(next: "login" | "register") {
    setMode(next);
    setError("");
    setNotice("");
  }

  async function startGoogleAuth(authMode: "login" | "register") {
    setPending(true);
    setError("");
    try {
      const redirectUri = `${window.location.origin}/api/auth/google/callback`;
      const result = await api<{ data: { url: string } }>(
        `auth/google/url?mode=${authMode}&redirect_uri=${encodeURIComponent(redirectUri)}`,
      );
      window.location.assign(result.data.url);
    } catch (err) {
      setError((err as Error).message);
      setPending(false);
    }
  }

  async function signIn(guest = false) {
    if (pending) return;
    setGuestPending(guest);
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ data: { account: Account } }>(
        guest ? "auth/guest" : "auth/login",
        {
          method: "POST",
          body: guest ? undefined : JSON.stringify({ email: email.trim(), password }),
        },
      );
      setPassword("");
      announceSessionChange("login");
      router.push(`/${result.data.account.role}/overview`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuestPending(false);
      setPending(false);
    }
  }

  async function submitRegisterOtpRequest(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    setNotice("");
    setRegSubmitted(true);
    if (!regName.trim()) {
      setError("Vui lòng nhập họ và tên.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError("Địa chỉ email không hợp lệ.");
      return;
    }
    if (!regStore.trim()) {
      setError("Vui lòng nhập tên cửa hàng.");
      return;
    }
    if (regPassword.length < 8 || regPassword !== regConfirmPassword) {
      return;
    }
    if (!regConfirmedInfo) {
      setError("Vui lòng xác nhận thông tin đăng ký là chính xác.");
      return;
    }
    setPending(true);
    try {
      const res = await api<{
        data: { email: string; cooldown_seconds: number };
      }>("auth/register/request-otp", {
        method: "POST",
        body: JSON.stringify({
          full_name: regName.trim(),
          store_name: regStore.trim() || `Cửa hàng ${regName.trim()}`,
          email: regEmail.trim(),
          password: regPassword,
          confirm_password: regConfirmPassword,
          confirm_info: true,
          ...(googlePrefillToken
            ? { google_prefill_token: googlePrefillToken }
            : {}),
        }),
      });
      setRegEmail(res.data.email);
      setRegCooldown(res.data.cooldown_seconds || 45);
      setRegOtp("");
      setMode("register_otp");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function submitVerifyRegisterOtp(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(regOtp)) {
      setError("Vui lòng nhập đủ 6 chữ số OTP.");
      return;
    }
    setPending(true);
    try {
      const result = await api<{
        data: { activated?: boolean; account: Account };
      }>("auth/register/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email: regEmail.trim(), otp: regOtp }),
      });
      recordWelcomeNotification(
        result.data.account.id,
        regStore.trim() || `Cửa hàng ${regName.trim()}`,
      );
      setEmail(result.data.account.email || regEmail.trim());
      setPassword("");
      setRegPassword("");
      setRegConfirmPassword("");
      setRegOtp("");
      setGooglePrefillToken("");
      setGoogleSyncedEmail("");
      setRegConfirmedInfo(false);
      setMode("login");
      setNotice(
        "Kích hoạt tài khoản thành công! Vui lòng đăng nhập để bắt đầu.",
      );
      router.replace("/login");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function submitForgotSendOtp(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    setNotice("");
    setPending(true);
    try {
      const res = await api<{ data: { cooldown_seconds: number } }>(
        "auth/password/forgot",
        {
          method: "POST",
          body: JSON.stringify({ email: forgotEmail.trim() }),
        },
      );
      setForgotCooldown(res.data.cooldown_seconds || 45);
      setForgotOtpVerified(false);
      setForgotStep(2);
      setNotice(
        `Nếu ${forgotEmail.trim()} đã đăng ký trên hệ thống, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function submitVerifyForgotOtp() {
    setError("");
    if (!/^\d{6}$/.test(forgotOtp)) {
      setError("Vui lòng nhập đủ 6 chữ số OTP.");
      return;
    }
    setPending(true);
    try {
      await api("auth/password/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email: forgotEmail.trim(), otp: forgotOtp }),
      });
      setForgotOtpVerified(true);
      setForgotStep(3);
    } catch (err) {
      setForgotOtpVerified(false);
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  async function submitResetPassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    setForgotSubmitted(true);
    if (!/^\d{6}$/.test(forgotOtp)) {
      setError("Vui lòng nhập đủ 6 chữ số OTP.");
      return;
    }
    if (
      forgotNewPassword.length < 8 ||
      forgotNewPassword !== forgotConfirmPassword
    ) {
      return;
    }
    setPending(true);
    try {
      await api("auth/password/reset", {
        method: "POST",
        body: JSON.stringify({
          email: forgotEmail.trim(),
          otp: forgotOtp,
          password: forgotNewPassword,
          confirm_password: forgotConfirmPassword,
        }),
      });
      setEmail(forgotEmail.trim());
      setPassword("");
      setForgotNewPassword("");
      setForgotConfirmPassword("");
      setForgotOtp("");
      setForgotStep(1);
      setMode("login");
      setNotice(
        "Đổi mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-screen login-simple">
      <div className="login-form-side">
        <div className="login-form">
          <Logo />

          {(mode === "login" || mode === "register") && (
            <div
              className="auth-tabs"
              role="tablist"
              aria-label="Chuyển đổi đăng nhập và đăng ký"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={`auth-tab${mode === "login" ? " active" : ""}`}
                onClick={() => switchTab("login")}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                className={`auth-tab${mode === "register" ? " active" : ""}`}
                onClick={() => switchTab("register")}
              >
                Đăng ký
              </button>
            </div>
          )}

          {mode === "login" && (
            <>
              <h2>Chào mừng trở lại</h2>
              <p>
                Đăng nhập bằng email và mật khẩu, hoặc dùng Google nếu tài khoản
                đã đăng ký.
              </p>
              {notice && <div className="auth-success-banner">{notice}</div>}
              <form onSubmit={(event) => {
                event.preventDefault();
                void signIn();
              }}>
                <label htmlFor="email">Địa chỉ email</label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  placeholder="chushop@example.com"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <div className="auth-field-row">
                  <label htmlFor="password">Mật khẩu</label>
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={() => {
                      setForgotEmail(email.trim());
                      setForgotStep(1);
                      setForgotOtp("");
                      setForgotOtpVerified(false);
                      setError("");
                      setNotice("");
                      setMode("forgot");
                    }}
                  >
                    Quên mật khẩu?
                  </button>
                </div>
                <div className="password-field">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    <Icon name="eye" />
                  </button>
                </div>
                {error && <ErrorPopup message={error} />}
                <button
                  className="button primary login-submit"
                  disabled={pending}
                >
                  {pending && !guestPending ? "Đang đăng nhập…" : "Đăng nhập"}
                  <Icon name="arrow" />
                </button>
              </form>
              <div className="auth-divider">
                <span>Hoặc</span>
              </div>
              <button
                type="button"
                className="google-auth-btn"
                disabled={pending}
                onClick={() => void startGoogleAuth("login")}
              >
                <GoogleGlyph />
                Đăng nhập nhanh với Google
              </button>
              {guestEnabled && (
                <>
                  <button
                    type="button"
                    className="google-auth-btn guest-auth-btn"
                    disabled={pending}
                    onClick={() => void signIn(true)}
                  >
                    <Icon name="users" size={18} />
                    {guestPending ? "Đang mở cửa hàng demo…" : "Đăng nhập với tư cách khách"}
                  </button>
                  <small className="guest-session-note">
                    Mọi khách đều có thể xem và sửa dữ liệu trong shop demo chung. Thay đổi vẫn được lưu sau khi đăng xuất. Chỉ nhập dữ liệu mẫu.
                  </small>
                </>
              )}
              <p className="auth-switch-hint">
                Chưa có tài khoản?{" "}
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() => switchTab("register")}
                >
                  Đăng ký ngay
                </button>
              </p>
            </>
          )}

          {mode === "register" && (
            <>
              <h2>Đăng ký tài khoản</h2>
              <p>
                Lấy thông tin nhanh từ Google hoặc điền trực tiếp và xác nhận
                qua OTP Email.
              </p>
              {notice && <div className="auth-success-banner">{notice}</div>}
              <button
                type="button"
                className="google-auth-btn"
                disabled={pending}
                onClick={() => void startGoogleAuth("register")}
              >
                <GoogleGlyph />
                Đăng ký nhanh với Google
              </button>
              {googleSyncedEmail && (
                <div className="auth-prefill-banner" role="status">
                  <Icon name="check" size={16} />
                  <span>
                    Đã lấy thông tin từ Google: <strong>{regName}</strong> (
                    {googleSyncedEmail})
                  </span>
                </div>
              )}
              <form onSubmit={submitRegisterOtpRequest} noValidate>
                <div className="form-two-cols">
                  <div>
                    <label htmlFor="reg-name">
                      Họ và tên{" "}
                      {googleSyncedEmail && (
                        <Badge tone="green">Từ Google</Badge>
                      )}
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      maxLength={150}
                      placeholder="Nguyễn Minh Anh"
                      value={regName}
                      onChange={(event) => setRegName(event.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-email">Email nhận OTP</label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      readOnly={Boolean(googleSyncedEmail)}
                      placeholder="shop@gmail.com"
                      value={regEmail}
                      onChange={(event) => setRegEmail(event.target.value)}
                    />
                  </div>
                </div>
                <label htmlFor="reg-store">Tên cửa hàng của bạn</label>
                <input
                  id="reg-store"
                  type="text"
                  required
                  maxLength={200}
                  placeholder="Ví dụ: Minh Anh Fashion"
                  value={regStore}
                  onChange={(event) => setRegStore(event.target.value)}
                />
                <div className="form-two-cols">
                  <div>
                    <label htmlFor="reg-pass">
                      Mật khẩu (tối thiểu 8 ký tự)
                    </label>
                    <div className="password-field">
                      <input
                        id="reg-pass"
                        type={regShowPassword ? "text" : "password"}
                        maxLength={128}
                        className={
                          regPasswordError ? "input-invalid" : undefined
                        }
                        style={regPasswordError ? invalidInputStyle : undefined}
                        aria-invalid={Boolean(regPasswordError)}
                        value={regPassword}
                        onChange={(event) => setRegPassword(event.target.value)}
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={
                          regShowPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                        }
                        onClick={() => setRegShowPassword(!regShowPassword)}
                      >
                        <Icon name="eye" />
                      </button>
                    </div>
                    {regPasswordError && (
                      <p
                        className="field-error-text"
                        role="alert"
                        style={errorTextStyle}
                      >
                        {regPasswordError}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="reg-confirm-pass">Nhập lại mật khẩu</label>
                    <input
                      id="reg-confirm-pass"
                      type={regShowPassword ? "text" : "password"}
                      maxLength={128}
                      className={regConfirmError ? "input-invalid" : undefined}
                      style={regConfirmError ? invalidInputStyle : undefined}
                      aria-invalid={Boolean(regConfirmError)}
                      value={regConfirmPassword}
                      onChange={(event) =>
                        setRegConfirmPassword(event.target.value)
                      }
                    />
                    {regConfirmError && (
                      <p
                        className="field-error-text"
                        role="alert"
                        style={errorTextStyle}
                      >
                        {regConfirmError}
                      </p>
                    )}
                  </div>
                </div>
                <label className="auth-confirm-check">
                  <input
                    type="checkbox"
                    checked={regConfirmedInfo}
                    onChange={(event) =>
                      setRegConfirmedInfo(event.target.checked)
                    }
                  />
                  <span>
                    Tôi xác nhận các thông tin trên là chính xác để nhận mã kích
                    hoạt
                  </span>
                </label>
                {error && <ErrorPopup message={error} />}
                <button
                  className="button primary login-submit"
                  disabled={pending}
                >
                  {pending ? "Đang gửi mã OTP…" : "Đăng ký & Nhận mã OTP"}
                  <Icon name="arrow" />
                </button>
              </form>
            </>
          )}

          {mode === "register_otp" && (
            <>
              <div className="auth-steps" aria-label="Tiến trình đăng ký">
                <span className="auth-step done">1. Thông tin ✓</span>
                <span className="auth-step active">2. Xác thực OTP 6 số</span>
              </div>
              <h2>Xác nhận kích hoạt tài khoản</h2>
              <p>
                Mã OTP 6 chữ số đã được gửi tới email{" "}
                <strong>{regEmail}</strong>. Vui lòng nhập mã bên dưới để kích
                hoạt tài khoản.
              </p>
              <form onSubmit={submitVerifyRegisterOtp}>
                <OtpCodeInput
                  value={regOtp}
                  onChange={setRegOtp}
                  disabled={pending}
                />
                <div className="auth-otp-meta">
                  <button
                    type="button"
                    className="auth-link-btn"
                    disabled={pending || regCooldown > 0}
                    onClick={() => void submitRegisterOtpRequest()}
                  >
                    {regCooldown > 0
                      ? `Gửi lại mã sau ${regCooldown}s`
                      : "Gửi lại mã OTP"}
                  </button>
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={() => {
                      setError("");
                      setMode("register");
                    }}
                  >
                    Sửa thông tin đăng ký
                  </button>
                </div>
                {error && <ErrorPopup message={error} />}
                <button
                  className="button primary login-submit"
                  disabled={pending}
                >
                  {pending ? "Đang kích hoạt…" : "Xác nhận kích hoạt tài khoản"}
                  <Icon name="check" />
                </button>
              </form>
            </>
          )}

          {mode === "forgot" && (
            <>
              <button
                type="button"
                className="auth-link-btn"
                onClick={() => switchTab("login")}
              >
                ← Quay lại đăng nhập
              </button>
              <h2>Quên mật khẩu</h2>
              <div
                className="auth-steps"
                aria-label="Tiến trình khôi phục mật khẩu"
              >
                <span
                  className={`auth-step ${forgotStep === 1 ? "active" : "done"}`}
                >
                  1. Nhập Email {forgotStep > 1 ? "✓" : ""}
                </span>
                <span
                  className={`auth-step ${
                    forgotStep === 2 ? "active" : forgotStep > 2 ? "done" : ""
                  }`}
                >
                  2. Nhập mã OTP {forgotOtpVerified ? "✓" : ""}
                </span>
                <span
                  className={`auth-step ${forgotStep === 3 ? "active" : ""}`}
                >
                  3. Mật khẩu mới
                </span>
              </div>
              {notice && <div className="auth-success-banner">{notice}</div>}

              {forgotStep === 1 && (
                <form onSubmit={submitForgotSendOtp}>
                  <label htmlFor="forgot-email">Địa chỉ email đã đăng ký</label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    placeholder="chushop@example.com"
                    value={forgotEmail}
                    onChange={(event) => setForgotEmail(event.target.value)}
                  />
                  {error && <ErrorPopup message={error} />}
                  <button
                    className="button primary login-submit"
                    disabled={pending}
                  >
                    {pending ? "Đang gửi mã OTP…" : "Gửi mã OTP qua Email"}
                    <Icon name="arrow" />
                  </button>
                </form>
              )}

              {forgotStep >= 2 && (
                <form onSubmit={submitResetPassword} noValidate>
                  <div className="auth-email-resend-row">
                    <span>
                      Email: <strong>{forgotEmail}</strong>
                    </span>
                    <button
                      type="button"
                      className="auth-link-btn"
                      disabled={pending || forgotCooldown > 0}
                      onClick={() => void submitForgotSendOtp()}
                    >
                      {forgotCooldown > 0
                        ? `Gửi lại (${forgotCooldown}s)`
                        : "Gửi lại OTP"}
                    </button>
                  </div>
                  <label>Nhập mã OTP 6 chữ số từ Email</label>
                  <OtpCodeInput
                    value={forgotOtp}
                    onChange={(next) => {
                      setForgotOtp(next);
                      setForgotOtpVerified(false);
                    }}
                    disabled={pending}
                    label="Mã OTP đặt lại mật khẩu"
                  />
                  {forgotOtpVerified ? (
                    <div className="auth-prefill-banner" role="status">
                      <Icon name="check" size={16} />
                      <span>
                        OTP hợp lệ — mời bạn đặt mật khẩu mới bên dưới
                      </span>
                    </div>
                  ) : (
                    <div className="auth-verify-otp-row">
                      <button
                        type="button"
                        className="button subtle small"
                        disabled={pending || forgotOtp.length < 6}
                        onClick={() => void submitVerifyForgotOtp()}
                      >
                        Xác nhận mã OTP
                      </button>
                    </div>
                  )}

                  {forgotStep === 3 && (
                    <>
                      <label htmlFor="forgot-new-pass">
                        Mật khẩu mới (tối thiểu 8 ký tự)
                      </label>
                      <div className="password-field">
                        <input
                          id="forgot-new-pass"
                          type={forgotShowPassword ? "text" : "password"}
                          maxLength={128}
                          className={
                            forgotPasswordError ? "input-invalid" : undefined
                          }
                          style={
                            forgotPasswordError ? invalidInputStyle : undefined
                          }
                          aria-invalid={Boolean(forgotPasswordError)}
                          value={forgotNewPassword}
                          onChange={(event) =>
                            setForgotNewPassword(event.target.value)
                          }
                        />
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={
                            forgotShowPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                          }
                          onClick={() =>
                            setForgotShowPassword(!forgotShowPassword)
                          }
                        >
                          <Icon name="eye" />
                        </button>
                      </div>
                      {forgotPasswordError && (
                        <p
                          className="field-error-text"
                          role="alert"
                          style={errorTextStyle}
                        >
                          {forgotPasswordError}
                        </p>
                      )}
                      <label htmlFor="forgot-confirm-pass">
                        Xác nhận mật khẩu mới
                      </label>
                      <input
                        id="forgot-confirm-pass"
                        type={forgotShowPassword ? "text" : "password"}
                        maxLength={128}
                        className={
                          forgotConfirmError ? "input-invalid" : undefined
                        }
                        style={
                          forgotConfirmError ? invalidInputStyle : undefined
                        }
                        aria-invalid={Boolean(forgotConfirmError)}
                        value={forgotConfirmPassword}
                        onChange={(event) =>
                          setForgotConfirmPassword(event.target.value)
                        }
                      />
                      {forgotConfirmError && (
                        <p
                          className="field-error-text"
                          role="alert"
                          style={errorTextStyle}
                        >
                          {forgotConfirmError}
                        </p>
                      )}
                    </>
                  )}
                  {error && <ErrorPopup message={error} />}
                  {forgotStep === 3 && (
                    <button
                      className="button primary login-submit"
                      disabled={pending}
                    >
                      {pending
                        ? "Đang cập nhật…"
                        : "Đổi mật khẩu & Quay lại đăng nhập"}
                      <Icon name="check" />
                    </button>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
