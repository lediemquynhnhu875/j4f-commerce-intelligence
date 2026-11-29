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

export function isSmtpConfigured(): boolean {
  const { user, pass } = resolveSmtpCredentials();
  return Boolean(user && pass);
}

export async function sendOtpEmail(message: MailMessage): Promise<void> {
  if (customSender) {
    await customSender(message);
    return;
  }

  const { user, pass } = resolveSmtpCredentials();
  if (!user || !pass) {
    throw new ApiError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Chưa cấu hình email gửi OTP (SMTP_USER và mật khẩu ứng dụng trong .env).",
    );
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
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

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

  try {
    await transporter.sendMail({
      from: `"Sellens DSS" <${user}>`,
      to: message.to,
      subject,
      text,
      html,
    });
  } catch {
    throw new ApiError(
      503,
      "EMAIL_DELIVERY_FAILED",
      "Không thể gửi email OTP qua Gmail. Vui lòng kiểm tra cấu hình Gmail App Password trong .env.",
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
