import nodemailer from "nodemailer";
import { ApiError } from "./errors";

export type OtpEmailPurpose = "register" | "reset_password";

export type MailMessage = {
  to: string;
  otp: string;
  purpose: OtpEmailPurpose;
  fullName?: string;
};

let customSender: ((message: MailMessage) => Promise<void>) | null = null;

export function setMailSenderForTests(
  sender: ((message: MailMessage) => Promise<void>) | null,
) {
  customSender = sender;
}

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function resolveSmtpCredentials() {
  const user =
    cleanEnvValue(process.env.SMTP_USER) ||
    cleanEnvValue(process.env.GMAIL_USER) ||
    cleanEnvValue(process.env.MAIL_USER) ||
    cleanEnvValue(process.env.SEED_ADMIN_EMAIL);
  const rawPass =
    cleanEnvValue(process.env.SMTP_PASS) ||
    cleanEnvValue(process.env.GMAIL_APP_PASSWORD) ||
    cleanEnvValue(process.env.PASSWWORD) ||
    cleanEnvValue(process.env.PASSWORD);
  // Gmail displays 16-char app passwords in 4-char groups separated by spaces.
  const pass = rawPass.replace(/\s+/g, "");
  return { user, pass };
}

function resolveOtpEmailDelivery() {
  const clientId = cleanEnvValue(process.env.GMAIL_API_CLIENT_ID);
  const clientSecret = cleanEnvValue(process.env.GMAIL_API_CLIENT_SECRET);
  const refreshToken = cleanEnvValue(process.env.GMAIL_API_REFRESH_TOKEN);
  const gmailFrom = cleanEnvValue(process.env.GMAIL_API_FROM_EMAIL);
  if (clientId || clientSecret || refreshToken || gmailFrom) {
    if (!clientId || !clientSecret || !refreshToken || !gmailFrom) return null;
    return { kind: "gmail-api" as const, clientId, clientSecret, refreshToken, fromEmail: gmailFrom };
  }

  const apiKey = cleanEnvValue(process.env.BREVO_API_KEY);
  const fromEmail = cleanEnvValue(process.env.BREVO_FROM_EMAIL);
  if (apiKey || fromEmail) {
    return apiKey && fromEmail ? { kind: "brevo" as const, apiKey, fromEmail } : null;
  }
  const { user, pass } = resolveSmtpCredentials();
  return user && pass ? { kind: "smtp" as const, user, pass } : null;
}

export function isOtpEmailConfigured(): boolean {
  return resolveOtpEmailDelivery() !== null;
}

export async function sendOtpEmail(message: MailMessage): Promise<void> {
  if (customSender) {
    await customSender(message);
    return;
  }

  const delivery = resolveOtpEmailDelivery();
  if (!delivery) {
    throw new ApiError(503, "EMAIL_NOT_CONFIGURED", "Hệ thống chưa cấu hình gửi email OTP.");
  }

  const isRegister = message.purpose === "register";
  const subject = isRegister
    ? `[Sellens] Mã OTP kích hoạt tài khoản: ${message.otp}`
    : `[Sellens] Mã OTP đặt lại mật khẩu: ${message.otp}`;
  const greetingName = message.fullName?.trim() || "bạn";
  const title = isRegister
    ? "Xác nhận kích hoạt tài khoản Sellens"
    : "Xác nhận đặt lại mật khẩu Sellens";
  const description = isRegister
    ? "Vui lòng nhập mã OTP 6 chữ số bên dưới để kích hoạt tài khoản cửa hàng của bạn:"
    : "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Nhập mã OTP 6 chữ số bên dưới để tiếp tục:";

  const text = `${title}\n\nXin chào ${greetingName},\n\n${description}\n\nMã OTP của bạn: ${message.otp}\n\nMã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu thao tác này, vui lòng bỏ qua email này.\n\nSellens DSS`;

  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#fdf8ff;border:1px solid #ede6f6;border-radius:16px;color:#1e1b4b;">
      <div style="font-size:18px;font-weight:800;color:#713acf;margin-bottom:12px;">Sellens DSS</div>
      <h2 style="margin:0 0 12px;font-size:20px;color:#1e1b4b;">${title}</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#4b5563;">Xin chào <strong>${escapeHtml(greetingName)}</strong>,<br/>${description}</p>
      <div style="background:#ffffff;border:1px solid #d8b4fe;border-radius:12px;padding:18px;text-align:center;margin:18px 0;">
        <div style="font-size:32px;font-weight:800;letter-spacing:10px;color:#713acf;">${message.otp}</div>
      </div>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">Mã OTP có hiệu lực trong <strong>10 phút</strong>. Vui lòng không chia sẻ mã này cho bất kỳ ai.</p>
    </div>
  `;

  const email = { to: message.to, subject, text, html };
  try {
    if (delivery.kind === "gmail-api") {
      const composer = nodemailer.createTransport({ streamTransport: true, buffer: true });
      const { message: rawMessage } = await composer.sendMail({
        ...email,
        from: { name: "Sellens DSS", address: delivery.fromEmail },
      });
      const signal = AbortSignal.timeout(10_000);
      const token = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: delivery.clientId,
          client_secret: delivery.clientSecret,
          refresh_token: delivery.refreshToken,
          grant_type: "refresh_token",
        }),
        redirect: "error",
        signal,
      });
      if (!token.ok) {
        await token.body?.cancel().catch(() => {});
        throw new Error("Google OAuth rejected the refresh token");
      }
      const { access_token: accessToken } = (await token.json()) as { access_token?: string };
      if (!accessToken || typeof accessToken !== "string") {
        throw new Error("Google OAuth did not return an access token");
      }
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({ raw: rawMessage.toString("base64url") }),
        redirect: "error",
        signal,
      });
      await response.body?.cancel().catch(() => {});
      if (!response.ok) throw new Error("Gmail API rejected the message");
      return;
    }

    if (delivery.kind === "brevo") {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": delivery.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          sender: { name: "Sellens DSS", email: delivery.fromEmail },
          to: [{ email: message.to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel().catch(() => {});
      if (!response.ok) throw new Error("Email API rejected the request");
      return;
    }

    const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
    const port = Number(process.env.SMTP_PORT?.trim() || "465");
    const secure = process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === "true"
      : port === 465;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user: delivery.user, pass: delivery.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transporter.sendMail({
      from: `"Sellens DSS" <${delivery.user}>`,
      ...email,
    });
  } catch {
    throw new ApiError(
      503,
      "EMAIL_DELIVERY_FAILED",
      "Không thể gửi email OTP. Vui lòng thử lại sau hoặc liên hệ quản trị viên.",
    );
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
