import { NextResponse } from "next/server";

const SESSION = "sellens-session";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const publicOrigin =
    process.env.FRONTEND_ORIGIN ??
    `${reqUrl.protocol}//${request.headers.get("host") ?? reqUrl.host}`;

  const loginRedirect = (params: Record<string, string>) => {
    const target = new URL("/login", publicOrigin);
    for (const [key, value] of Object.entries(params)) {
      if (value) target.searchParams.set(key, value);
    }
    return NextResponse.redirect(target, { status: 302 });
  };

  const oauthError = reqUrl.searchParams.get("error");
  if (oauthError) {
    return loginRedirect({
      auth_error: "Bạn đã hủy cấp quyền Google hoặc quá trình đăng nhập Google bị gián đoạn.",
    });
  }

  const code = reqUrl.searchParams.get("code");
  const state = reqUrl.searchParams.get("state");
  if (!code || !state) {
    return loginRedirect({
      auth_error: "Thiếu mã xác thực từ Google. Vui lòng thử lại.",
    });
  }

  const redirectUri = `${new URL(publicOrigin).origin}/api/auth/google/callback`;
  const base = process.env.BACKEND_API_URL ?? "http://127.0.0.1:3001/api/v1";

  try {
    const upstream = await fetch(
      `${base.replace(/\/$/, "")}/auth/google/callback`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ code, state, redirect_uri: redirectUri }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      },
    );
    const payload = await upstream.json();

    if (!upstream.ok) {
      return loginRedirect({
        auth_error:
          payload?.error?.message ?? "Không thể xác thực tài khoản Google.",
      });
    }

    const data = payload?.data;
    if (data?.outcome === "logged_in" && data?.access_token && data?.account?.role) {
      const dest = new URL(`/${data.account.role}/overview`, publicOrigin);
      const response = NextResponse.redirect(dest, { status: 302 });
      response.cookies.set(SESSION, data.access_token, {
        httpOnly: true,
        sameSite: "lax",
        secure: new URL(publicOrigin).protocol === "https:",
        path: "/",
        maxAge: 86400,
      });
      return response;
    }

    if (data?.outcome === "prefill" && data?.prefill_token) {
      return loginRedirect({
        tab: "register",
        google_prefill: String(data.prefill_token),
        ...(data.hint ? { hint: String(data.hint) } : {}),
      });
    }

    return loginRedirect({
      auth_error: "Phản hồi xác thực Google không hợp lệ.",
    });
  } catch {
    return loginRedirect({
      auth_error: "Không thể kết nối backend để hoàn tất đăng nhập Google.",
    });
  }
}
