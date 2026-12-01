import { z } from "zod";
import { ApiError } from "./errors";
import { mlStatuses } from "./ml-sample";

export const id = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/, "Expected a positive record ID")
  .refine(
    (v) =>
      /^[1-9][0-9]{0,18}$/.test(v) &&
      BigInt(v) <= BigInt("9223372036854775807"),
    "Record ID exceeds bigint range",
  );
const fk = id.nullable().optional();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max = 10000) =>
  z.string().trim().max(max).nullable().optional();
const money = z
  .number()
  .finite()
  .min(0)
  .max(999999999999999)
  .multipleOf(0.01)
  .nullable()
  .optional();
const count = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .nullable()
  .optional();
const json = z.record(z.string(), z.json());
const url = z
  .url()
  .refine(
    (v) => ["http:", "https:"].includes(new URL(v).protocol),
    "Only HTTP(S) URLs are allowed",
  )
  .nullable()
  .optional();
const timestamp = z.iso.datetime({ offset: true }).nullable().optional();
export const productSchema = z
  .object({
    category_id: fk,
    name: text(500),
    description: optionalText(100000),
    brand: optionalText(255),
    product_url: url,
    thumbnail_url: url,
    image_urls: z.array(url.unwrap().unwrap()).max(100).optional(),
    video_url: url,
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    price: money,
    original_price: money,
    quantity_sold: count,
    rating_average: z
      .number()
      .finite()
      .min(0)
      .max(5)
      .multipleOf(0.01)
      .nullable()
      .optional(),
    review_count: z.number().int().min(0).max(2147483647).nullable().optional(),
    number_of_images: z
      .number()
      .int()
      .min(0)
      .max(2147483647)
      .nullable()
      .optional(),
    has_video: z.boolean().nullable().optional(),
    sales_scope: z.enum(["unknown", "listing", "product_page"]).optional(),
    sales_label_verified: z.boolean().optional(),
    source_data_json: json.nullable().optional(),
    observed_at: timestamp,
  })
  .strict();
export const categorySchema = z
  .object({
    code: text(80).regex(/^[a-z0-9_]+$/),
    name: text(150),
    description: optionalText(),
  })
  .strict();
export const accountSchema = z
  .object({
    full_name: text(150),
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(12).max(128),
    role: z.enum(["admin", "user", "reviewer"]).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();
export const loginSchema = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();
export const analysisStatuses = [
  "positive_feedback_below_reference",
  "low_rating_below_reference",
  "at_or_above_reference",
  "zero_sales_needs_investigation",
  "zero_sales_no_priority_signal",
  "below_reference_insufficient_reviews",
  "monitor_gap",
  "undecided",
  "insufficient_basis",
] as const;
export const analysisSchema = z
  .object({
    product_id: id,
    reference_sold: z
      .number()
      .finite()
      .min(0)
      .max(999999999999999)
      .nullable()
      .optional(),
    probability_positive_sales: z
      .number()
      .finite()
      .min(0)
      .max(1)
      .nullable()
      .optional(),
    status: z.enum([...analysisStatuses, ...mlStatuses]).optional(),
    status_schema_version: z.enum(["legacy_v1", "ml_v2"]).optional(),
    status_reason: optionalText(),
    product_type: optionalText(150),
    taxonomy_version: optionalText(100),
    prediction_lower: z
      .number()
      .finite()
      .min(0)
      .max(999999999999999)
      .nullable()
      .optional(),
    prediction_upper: z
      .number()
      .finite()
      .min(0)
      .max(999999999999999)
      .nullable()
      .optional(),
    is_eligible: z.boolean().optional(),
    needs_review: z.boolean().optional(),
    priority_score: z
      .number()
      .finite()
      .min(-999999)
      .max(999999)
      .nullable()
      .optional(),
    model_version: optionalText(100),
    pipeline_version: text(100),
    comparison_json: json.nullable().optional(),
    evidence_json: json.nullable().optional(),
    config_json: json,
    limitation_note: optionalText(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const version = value.status_schema_version ?? "legacy_v1";
    const status = value.status ?? "insufficient_basis";
    const allowed: readonly string[] =
      version === "ml_v2" ? mlStatuses : analysisStatuses;
    if (!allowed.includes(status))
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Status does not match status_schema_version",
      });
    if (
      value.prediction_lower != null &&
      value.prediction_upper != null &&
      value.prediction_lower > value.prediction_upper
    )
      ctx.addIssue({
        code: "custom",
        path: ["prediction_upper"],
        message: "Upper reference must not be below lower reference",
      });
  });
export const actionStatuses = [
  "proposed",
  "accepted",
  "in_progress",
  "completed",
  "rejected",
  "cancelled",
] as const;
const actionTypes = [
  "review_price",
  "complete_description",
  "review_images_or_video",
  "review_images",
  "review_video",
  "inspect_reviews",
  "verify_listing_and_stock",
  "verify_exposure",
  "other",
] as const;
export const actionCardFilters = z.object({
  analysis_id: id.optional(),
  type: z.enum(actionTypes).optional(),
  status: z.enum(actionStatuses).optional(),
  search: z.string().trim().max(200).optional(),
});
export const actionSchema = z
  .object({
    analysis_id: id,
    type: z.enum(actionTypes),
    title: text(255),
    description: optionalText(),
    original_suggestion_json: json,
    information_needed: optionalText(),
    assigned_to: fk,
    due_at: timestamp,
  })
  .strict();
export const actionPatchSchema = z
  .object({
    title: text(255).optional(),
    description: optionalText(),
    information_needed: optionalText(),
    status: z.enum(actionStatuses).optional(),
    assigned_to: fk,
    decision_reason: optionalText(),
    due_at: timestamp,
    outcome_note: optionalText(),
    expected_updated_at: z.iso.datetime({ offset: true }),
  })
  .strict();
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "Invalid request input",
      result.error.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
      })),
    );
  return result.data;
}
export function nonempty(data: Record<string, unknown>) {
  if (!Object.keys(data).length)
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "Provide at least one editable field",
    );
}
export async function body(request: Request) {
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 262144)
    throw new ApiError(
      413,
      "PAYLOAD_TOO_LARGE",
      "JSON body must be at most 256 KiB",
    );
  if (
    !(request.headers.get("content-type") ?? "")
      .toLowerCase()
      .includes("application/json")
  )
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json");
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Malformed JSON body");
  }
}
export function pagination(url: URL) {
  const schema = z.object({
    page: z.coerce.number().int().min(1).max(1000000),
    limit: z.coerce.number().int().min(1).max(100),
  });
  return parse(schema, {
    page: url.searchParams.get("page") ?? 1,
    limit: url.searchParams.get("limit") ?? 20,
  });
}

export const isoDate = z.iso.date();
export const productFilterSchema = z.object({
  view: z.enum(["catalog"]).optional(),
  status: z.string().max(80).optional(),
  sort: z.enum(["price", "sales"]).optional(),
  concluded_only: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).optional(),
  search: z.string().max(200).optional(),
  category_id: id.optional(),
  min_price: z.coerce.number().min(0).optional(),
  max_price: z.coerce.number().min(0).optional(),
  min_sold: z.coerce.number().int().min(0).optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
});

export const adminListSearch = z.string().trim().max(200);
export const storeListSort = z.enum(["products_desc", "products_asc"]).optional();
export type StoreListSort = z.infer<typeof storeListSort>;
export const accountListStatus = z.enum(["active", "suspended"]).optional();
export const adminSummaryView = z.enum(["overview", "monitor", "configuration"]).optional();

const selfPassword = z
  .string()
  .min(8, "Mật khẩu cần tối thiểu 8 ký tự")
  .max(128, "Mật khẩu tối đa 128 ký tự");

export const registerRequestOtpSchema = z
  .object({
    full_name: text(150),
    store_name: text(200),
    email: z
      .email("Địa chỉ email không hợp lệ")
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: selfPassword,
    confirm_password: z.string().min(1).max(128),
    confirm_info: z.literal(true, {
      error: "Vui lòng xác nhận thông tin đăng ký là chính xác.",
    }),
    google_prefill_token: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .optional(),
  })
  .strict()
  .refine((v) => v.password === v.confirm_password, {
    path: ["confirm_password"],
    message: "Mật khẩu nhập lại không khớp.",
  });

export const otpVerifySchema = z
  .object({
    email: z
      .email("Địa chỉ email không hợp lệ")
      .max(254)
      .transform((v) => v.toLowerCase()),
    otp: z.string().regex(/^\d{6}$/, "Mã OTP phải gồm đúng 6 chữ số."),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: z
      .email("Địa chỉ email không hợp lệ")
      .max(254)
      .transform((v) => v.toLowerCase()),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    email: z
      .email("Địa chỉ email không hợp lệ")
      .max(254)
      .transform((v) => v.toLowerCase()),
    otp: z.string().regex(/^\d{6}$/, "Mã OTP phải gồm đúng 6 chữ số."),
    password: selfPassword,
    confirm_password: z.string().min(1).max(128),
  })
  .strict()
  .refine((v) => v.password === v.confirm_password, {
    path: ["confirm_password"],
    message: "Mật khẩu nhập lại không khớp.",
  });

export const googleCallbackSchema = z
  .object({
    code: z.string().min(1).max(4096),
    state: z.string().min(1).max(1024),
    redirect_uri: z.string().min(1).max(1024),
  })
  .strict();
