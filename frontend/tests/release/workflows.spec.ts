import { test, expect } from "@playwright/test";

test("account state changes immediately and only the selected row is pending", async ({
  page,
}) => {
  let locked = false;
  let release: (() => void) | undefined;
  const account = {
    id: "90",
    full_name: "Admin",
    email: "admin@example.test",
    role: "admin",
    is_active: true,
  };
  const users = [
    account,
    { ...account, id: "91", full_name: "User1", role: "user" },
    { ...account, id: "92", full_name: "User2", role: "user" },
  ];
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "PATCH") {
      locked = !JSON.parse(route.request().postData()!).is_active;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return route.fulfill({
        json: { data: { ...users[2], is_active: !locked } },
      });
    }
    const data = path.endsWith("auth/me")
      ? account
      : path.endsWith("admin/accounts")
        ? users
        : path.endsWith("admin/summary")
          ? {
              accounts: 3,
              active_accounts: 3,
              stores: 2,
              products: 0,
              saved_results: 0,
              analysis_requests: null,
              running_requests: null,
              recent: [],
              versions: [],
            }
          : [];
    await route.fulfill({
      json: {
        data,
        pagination: { total: Array.isArray(data) ? data.length : 0 },
      },
    });
  });
  await page.goto("/admin/accounts");
  const user1 = page.getByRole("row").filter({ hasText: "User1" });
  const user2 = page.getByRole("row").filter({ hasText: "User2" });
  await user2.getByRole("button", { name: "Tạm khóa" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Xác nhận", exact: true })
    .click();
  await expect(user2.getByText("Tạm khóa", { exact: true })).toBeVisible();
  await expect(user2.getByRole("button", { name: "Đang lưu…" })).toBeDisabled();
  await expect(user1.getByRole("button", { name: "Tạm khóa" })).toBeEnabled();
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Đã hiểu" })
    .click();
  await expect(user2.getByRole("button", { name: "Kích hoạt" })).toBeEnabled();
  await user2.getByRole("button", { name: "Kích hoạt" }).click();
  release = undefined;
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Xác nhận", exact: true })
    .click();
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Đã hiểu" })
    .click();
  await expect(user2.getByRole("button", { name: "Tạm khóa" })).toBeEnabled();
});

test("product page size and status choices match the current ML statuses", async ({
  page,
}) => {
  const account = {
    id: "91",
    full_name: "User1",
    role: "user",
    is_active: true,
  };
  const products = Array.from({ length: 25 }, (_, index) => ({
    id: String(index + 1),
    name: `Product ${index + 1}`,
    price: "1000",
    currency: "VND",
    category_id: null,
    quantity_sold: null,
    rating_average: null,
    review_count: null,
    latest_status: null,
    product_type: null,
    action_titles: [],
  }));
  await page.route("**/api/backend/**", async (route) => {
    const url = new URL(route.request().url());
    const limit = Number(url.searchParams.get("limit"));
    const data = url.pathname.endsWith("auth/me")
      ? account
      : url.pathname.endsWith("products")
        ? products.slice(
            (Number(url.searchParams.get("page")) - 1) * limit,
            Number(url.searchParams.get("page")) * limit,
          )
        : [];
    await route.fulfill({
      json: {
        data,
        pagination: { total: url.pathname.endsWith("products") ? 25 : 0 },
        undecided_count: 25,
      },
    });
  });
  await page.goto("/user/products");
  await expect(page.locator("tbody tr")).toHaveCount(20);
  const row = page.locator("tbody tr").first();
  const name = row.getByRole("link", { name: "Product 1", exact: true });
  const photo = row.getByRole("link", { name: "Xem chi tiết Product 1", exact: true });
  await expect(name).toHaveCSS("font-size", "14px");
  expect((await photo.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await photo.click();
  await expect(page).toHaveURL(/\/user\/analysis\?product=1$/);
  await page.goto("/user/products");
  await name.click();
  await expect(page).toHaveURL(/\/user\/analysis\?product=1$/);
  await page.goto("/user/products");
  await page
    .getByLabel("Số sản phẩm mỗi trang", { exact: true })
    .selectOption("10");
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await expect(
    page.getByLabel("Trạng thái phân tích").locator("option"),
  ).toHaveCount(8);
  const backToTop = page.getByRole("button", { name: "Lên đầu trang" });
  await expect(backToTop).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => window.scrollTo(0, 800));
  await expect(backToTop).toBeVisible();
  await backToTop.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(backToTop).toHaveCount(0);
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(name).toBeVisible();
    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport, `catalog fits at ${width}px`).toBe(true);
    const nameBox = (await name.boundingBox())!;
    const photoBox = (await photo.boundingBox())!;
    if (width <= 600) expect(nameBox.y).toBeGreaterThanOrEqual(photoBox.y + photoBox.height);
    else expect(nameBox.x).toBeGreaterThan(photoBox.x);
  }

});

test("a broken replacement file clears the valid import preview", async ({
  page,
}) => {
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("auth/me")
      ? { id: "91", full_name: "User1", role: "user", is_active: true }
      : path.endsWith("import/preview")
        ? {
            total: 1,
            create_count: 1,
            update_count: 0,
            invalid_count: 0,
            ignored_columns: [],
            rows: [
              {
                row: 1,
                name: "Test",
                price: 1000,
                operation: "create",
                errors: [],
                warnings: [],
              },
            ],
          }
        : [];
    await route.fulfill({ json: { data, pagination: { total: 0 } } });
  });
  await page.goto("/user/products");
  await page.getByRole("button", { name: "Import dữ liệu" }).click();
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({
    name: "good.json",
    mimeType: "application/json",
    buffer: Buffer.from('[{"name":"Test"}]'),
  });
  await expect(
    page.getByRole("button", { name: "Xác nhận nhập" }),
  ).toBeEnabled();
  await input.setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{bad"),
  });
  await page
    .getByRole("dialog")
    .filter({ hasText: "Kiểm tra file nhập" })
    .getByRole("button", { name: "Đã hiểu" })
    .click();
  await expect(
    page.getByRole("button", { name: "Xác nhận nhập" }),
  ).toBeDisabled();
});

test("suspended account login displays a popup with the account message", async ({
  page,
}) => {
  await page.route("**/api/backend/auth/login", (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "ACCOUNT_SUSPENDED",
          message:
            "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
        },
      },
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Địa chỉ email").fill("locked@example.test");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill("Example-password-12");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
  );
});

test("catalog archive confirms first and keeps a link to past analysis", async ({ page }) => {
  const account = { id: "9", full_name: "Store owner", role: "user", is_active: true };
  const product = {
    id: "42", name: "Vali demo", price: "300000", currency: "VND",
    category_id: null, quantity_sold: "4", rating_average: null, review_count: 0,
    latest_status: "performing_well", product_type: "vali", action_titles: [],
  };
  let archived = false;
  let deletes = 0;

  await page.route("**/api/backend/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "DELETE") {
      expect(url.pathname).toBe("/api/backend/products/42");
      deletes++;
      archived = true;
      await route.fulfill({ json: { data: { id: "42", deleted: true } } });
      return;
    }
    if (url.pathname.endsWith("auth/me")) {
      await route.fulfill({ json: { data: account } });
      return;
    }
    const data = url.pathname.endsWith("/products") &&
      archived === (url.searchParams.get("archived") === "true") ? [product] : [];
    await route.fulfill({ json: { data, pagination: { total: data.length }, undecided_count: 0 } });
  });

  await page.goto("/user/products");
  const row = page.getByRole("row").filter({ hasText: product.name });
  const remove = row.getByRole("button", { name: "Xóa Vali demo khỏi danh mục" });
  const popup = page.getByRole("dialog");
  await remove.click();
  await expect(popup).toContainText("lịch sử phân tích");
  await popup.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(row).toBeVisible();
  expect(deletes).toBe(0);

  await remove.click();
  await popup.getByRole("button", { name: "Xác nhận", exact: true }).click();
  await expect(popup).toContainText("Đã xóa khỏi danh mục");
  await popup.getByRole("button", { name: "Đã hiểu", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(deletes).toBe(1);

  await page.getByRole("checkbox", { name: "Đã lưu trữ", exact: true }).check();
  await expect(row.getByRole("link", { name: "Xem", exact: true }))
    .toHaveAttribute("href", "/user/analysis?product=42");
  await expect(remove).toHaveCount(0);
});

test("notification bell and dropdown adapt to user alerts and admin role", async ({
  page,
}) => {
  let role: "user" | "admin" = "user";
  let userFeed: Record<string, unknown> = {
    declined: [],
    pending_reanalysis: [],
    completed: [],
    ml_configured: true,
  };

  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("auth/me")) {
      return route.fulfill({
        json: {
          data: {
            id: "91",
            full_name: role === "admin" ? "Admin" : "Store owner",
            role,
            is_active: true,
          },
        },
      });
    }
    if (path.endsWith("workspace/notifications")) {
      return route.fulfill({ json: { data: userFeed } });
    }
    if (path.endsWith("admin/notifications")) {
      return route.fulfill({
        json: {
          data: {
            ml_configured: true,
            suspended_accounts: 1,
            recent_batches: [
              {
                store_id: "1",
                store_name: "J4F Store",
                product_count: 12,
                completed_at: "2026-11-29T07:00:00Z",
              },
            ],
          },
        },
      });
    }
    if (path.endsWith("workspace/overview")) {
      return route.fulfill({
        json: {
          data: {
            summary: {
              store_name: "Store",
              proposed_count: 0,
              latest_analyzed_at: null,
              legacy_statuses: [],
            },
            metrics: {
              product_count: 1,
              analyzed_product_count: 1,
              reference_product_count: 1,
              review_product_count: 0,
              ml_product_count: 1,
              in_progress_count: 0,
              pending_review_count: 0,
              open_suggestion_count: 0,
              status_counts: { performing_well: 1 },
            },
            categories: [],
            priority: [],
            suggestions: [],
          },
        },
      });
    }
    return route.fulfill({
      json: {
        data: {
          accounts: 1,
          active_accounts: 1,
          stores: 1,
          products: 1,
          saved_results: 0,
          analysis_requests: null,
          running_requests: null,
          recent: [],
          versions: [],
        },
      },
    });
  });

  await page.goto("/user/overview");
  const bell = page.getByRole("button", { name: "Thông báo" });
  await expect(bell.locator(".notification-badge")).toHaveCount(0);
  await bell.click();
  const center = page.getByRole("region", { name: "Trung tâm thông báo" });
  await expect(center).toContainText("Chưa có thông báo mới");
  await bell.click();

  userFeed = {
    declined: [
      {
        product_id: "10",
        product_name: "Balo Laptop",
        analysis_id: "50",
        analyzed_at: "2026-11-29T07:00:00Z",
        prev_sold: "25",
        latest_sold: "12",
        prev_status: "performing_well",
        latest_status: "positive_feedback_low_sales",
      },
    ],
    pending_reanalysis: [
      {
        product_id: "11",
        product_name: "Giày Nam",
        updated_at: "2026-11-29T08:00:00Z",
        has_analysis: true,
      },
    ],
    completed: [],
    ml_configured: true,
  };
  await page.getByRole("button", { name: "Tải lại" }).click();
  await expect(bell.locator(".notification-badge")).toHaveText("2");
  await bell.click();
  await expect(center).toContainText("Sụt giảm so với lần trước: Balo Laptop");
  await expect(center).toContainText(
    "Đã cập nhật nhưng chưa phân tích lại: Giày Nam",
  );
  await center.getByRole("tab", { name: "Chờ phân tích" }).click();
  await expect(center).not.toContainText("Sụt giảm so với lần trước");
  await center.getByRole("tab", { name: "Tất cả" }).click();
  await center.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
  await expect(bell.locator(".notification-badge")).toHaveCount(0);

  role = "admin";
  await page.goto("/admin/overview");
  await bell.click();
  await expect(bell.locator(".notification-badge")).toHaveText("2");
  await expect(center).toContainText("Thông báo hệ thống");
  await expect(center).toContainText("1 tài khoản đang tạm khóa");
  await expect(center).not.toContainText("0 đề xuất");
  await center.getByRole("link", { name: "Hoạt động" }).click();
  await expect(page).toHaveURL(/\/admin\/monitor$/);
});

test("suggestion cancel confirms first and reject modal shows inline errors without stacking", async ({
  page,
}) => {
  let patches = 0;
  const action = {
    id: "501",
    analysis_id: "301",
    type: "review_video",
    status: "proposed",
    origin: "ml_rule",
    title: "Quay video giới thiệu",
    description: "Thêm video ngắn",
    information_needed: "Peer có video",
    outcome_note: null,
    decision_reason: null,
    assigned_to: null,
    updated_at: "2026-11-28T10:00:00.000Z",
    original_suggestion_json: { evidence: "Peer có video" },
    product: { name: "Balo", thumbnail_url: null },
  };

  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "PATCH") {
      patches++;
      return route.fulfill({ json: { data: action } });
    }
    const data = path.endsWith("auth/me")
      ? { id: "91", full_name: "Store owner", role: "user", is_active: true }
      : path.endsWith("workspace/summary")
        ? { store_name: "Store", proposed_count: 1, latest_analyzed_at: null }
        : [action];
    return route.fulfill({
      json: {
        data,
        pagination: { page: 1, limit: 20, total: 1 },
        status_counts: { proposed: 1 },
        matched_status_counts: { proposed: 1 },
        types: ["review_video"],
        has_analyses: true,
      },
    });
  });

  await page.goto("/user/suggestions");
  await page.locator("details.audit-details > summary").click();
  await page.getByRole("button", { name: "Hủy công việc" }).click();
  await expect(page.getByRole("dialog")).toContainText("Xác nhận hủy công việc");
  await page.getByRole("dialog").getByRole("button", { name: "Hủy", exact: true }).click();
  expect(patches).toBe(0);

  await page.getByRole("button", { name: "Từ chối" }).click();
  const rejectDialog = page.getByRole("dialog", { name: "Từ chối đề xuất" });
  await expect(rejectDialog).toBeVisible();
  await rejectDialog.locator('textarea[name="decision_reason"]').fill("   ");
  await rejectDialog.getByRole("button", { name: "Lưu công việc" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(rejectDialog.getByRole("alert")).toContainText(
    "Vui lòng nhập lý do từ chối.",
  );
  await rejectDialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("admin create account modal validates inline without stacking dialogs", async ({
  page,
}) => {
  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("admin/accounts") && req.method() === "POST") {
      return route.fulfill({
        status: 409,
        json: { error: { code: "EMAIL_EXISTS", message: "Email đã tồn tại." } },
      });
    }
    const data = path.endsWith("auth/me")
      ? { id: "90", full_name: "Admin", role: "admin", is_active: true }
      : [];
    return route.fulfill({
      json: { data, pagination: { page: 1, limit: 50, total: 0 } },
    });
  });

  await page.goto("/admin/accounts");
  await page.getByRole("button", { name: "Thêm tài khoản" }).click();
  const dialog = page.getByRole("dialog", { name: "Tạo tài khoản" });
  await dialog.locator('input[name="full_name"]').fill("Test User");
  await dialog.locator('input[name="email"]').fill("dup@example.test");
  await dialog.locator('input[name="password"]').fill("ValidPassword123!");
  await dialog.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(dialog.getByRole("alert")).toContainText("Email đã tồn tại.");
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("catalog multi-select confirms before opening only the first product", async ({
  page,
}) => {
  const products = ["1", "2"].map((id) => ({
    id,
    name: `Sản phẩm ${id}`,
    price: "100000",
    currency: "VND",
    category_id: null,
    quantity_sold: 1,
    rating_average: "4.5",
    review_count: 1,
    latest_status: "performing_well",
    product_type: "giày",
    action_titles: [],
  }));
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("auth/me")
      ? { id: "91", full_name: "Store owner", role: "user", is_active: true }
      : path.endsWith("workspace/summary")
        ? { store_name: "Store", proposed_count: 0, latest_analyzed_at: null }
        : path.endsWith("products")
          ? products
          : [];
    return route.fulfill({
      json: {
        data,
        pagination: { page: 1, limit: 20, total: products.length },
        undecided_count: 0,
      },
    });
  });

  await page.goto("/user/products");
  await page.getByRole("checkbox", { name: "Chọn trang sản phẩm" }).check();
  await page.getByRole("button", { name: /Xem phân tích đã chọn \(2\)/ }).click();
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("hiển thị chi tiết từng sản phẩm");
  await popup.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page).toHaveURL(/\/user\/products$/);
});

test("catalog allows adding a product and sequential batch analysis tracked in order", async ({
  page,
}) => {
  const created: Record<string, unknown>[] = [];
  const analyzedOrder: string[] = [];
  const products = [
    {
      id: "1",
      name: "Balo A",
      price: "250000",
      currency: "VND",
      category_id: null,
      quantity_sold: 5,
      rating_average: "4.6",
      review_count: 10,
      latest_status: null,
      product_type: null,
      action_titles: [],
    },
    {
      id: "2",
      name: "Giày B",
      price: "350000",
      currency: "VND",
      category_id: null,
      quantity_sold: 3,
      rating_average: "4.2",
      review_count: 8,
      latest_status: null,
      product_type: null,
      action_titles: [],
    },
  ];

  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("auth/me")) {
      return route.fulfill({
        json: {
          data: { id: "91", full_name: "Store owner", role: "user", is_active: true },
        },
      });
    }
    if (path.endsWith("workspace/summary")) {
      return route.fulfill({
        json: {
          data: { store_name: "Store", proposed_count: 0, latest_analyzed_at: null },
        },
      });
    }
    if (path.endsWith("products") && req.method() === "POST") {
      const body = JSON.parse(req.postData()!);
      created.push(body);
      return route.fulfill({ status: 201, json: { data: { id: "3", ...body } } });
    }
    const match = path.match(/\/products\/(\d+)\/analyses$/);
    if (match && req.method() === "POST") {
      analyzedOrder.push(match[1]);
      return route.fulfill({
        status: 201,
        json: { data: { id: `90${match[1]}`, status: "performing_well", reused: false } },
      });
    }
    if (path.endsWith("products")) {
      return route.fulfill({
        json: {
          data: products,
          pagination: { page: 1, limit: 20, total: products.length },
          undecided_count: 2,
        },
      });
    }
    return route.fulfill({ json: { data: [], pagination: { total: 0 } } });
  });

  await page.goto("/user/products");
  await page.getByRole("button", { name: "Thêm sản phẩm" }).click();
  const addModal = page.getByRole("dialog", { name: "Thêm sản phẩm mới" });
  await addModal.locator('input[name="name"]').fill("Túi Đeo Chéo Mới");
  await addModal.locator('input[name="price"]').fill("180000");
  await addModal.getByRole("button", { name: "Thêm sản phẩm" }).click();
  await page.getByRole("dialog", { name: "Thêm sản phẩm thành công" }).getByRole("button", { name: "Đã hiểu" }).click();
  expect(created).toHaveLength(1);
  expect(created[0].name).toBe("Túi Đeo Chéo Mới");

  await page.getByRole("checkbox", { name: "Chọn trang sản phẩm" }).check();
  await page.getByRole("button", { name: "Phân tích hàng loạt (2)" }).click();
  await page
    .getByRole("dialog", { name: "Phân tích hàng loạt hoàn tất" })
    .getByRole("button", { name: "Đã hiểu" })
    .click();
  expect(analyzedOrder).toEqual(["1", "2"]);

  await page.getByRole("button", { name: "Thông báo" }).click();
  const center = page.getByRole("region", { name: "Trung tâm thông báo" });
  await expect(center).toContainText("#1 · Hoàn tất phân tích: Balo A");
  await expect(center).toContainText("#2 · Hoàn tất phân tích: Giày B");
});

test("admin can edit account name and reset password inline", async ({ page }) => {
  let patched: Record<string, unknown> | null = null;
  const admin = {
    id: "90",
    full_name: "Admin",
    email: "admin@example.test",
    role: "admin",
    is_active: true,
  };
  const user = {
    id: "91",
    full_name: "User1",
    email: "user1@example.test",
    role: "user",
    is_active: true,
    updated_at: "2026-11-28T00:00:00Z",
  };
  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "PATCH") {
      patched = JSON.parse(req.postData()!);
      return route.fulfill({
        json: { data: { ...user, full_name: String(patched?.full_name) } },
      });
    }
    const data = path.endsWith("auth/me")
      ? admin
      : path.endsWith("admin/accounts")
        ? [admin, user]
        : [];
    return route.fulfill({
      json: { data, pagination: { page: 1, limit: 50, total: 2 } },
    });
  });

  await page.goto("/admin/accounts");
  const row = page.getByRole("row").filter({ hasText: "User1" });
  await row.getByRole("button", { name: "Sửa / Đổi MK" }).click();
  const dialog = page.getByRole("dialog", { name: "Sửa thông tin & mật khẩu" });
  await dialog.locator('input[name="full_name"]').fill("User1 Updated");
  await dialog.locator('input[name="password"]').fill("NewValidPass123!");
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Đã hiểu" }).click();
  expect(patched).toEqual({
    full_name: "User1 Updated",
    role: "user",
    password: "NewValidPass123!",
  });
});

test("redesigned user pages render 3-KPI overview, catalog quick pills and bulk bar, timeline + root causes, and 3-column kanban", async ({
  page,
}) => {
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("auth/me")) {
      return route.fulfill({
        json: {
          data: { id: "91", full_name: "Owner", role: "user", is_active: true },
        },
      });
    }
    if (path.endsWith("workspace/summary")) {
      return route.fulfill({
        json: {
          data: {
            store_name: "Shop Demo",
            proposed_count: 2,
            latest_analyzed_at: "2026-11-28T00:00:00Z",
            legacy_statuses: ["performing_well"],
          },
        },
      });
    }
    if (path.endsWith("workspace/notifications")) {
      return route.fulfill({
        json: {
          data: { declined: [], pending_reanalysis: [], completed: [], ml_configured: true },
        },
      });
    }
    if (path.endsWith("workspace/overview")) {
      return route.fulfill({
        json: {
          data: {
            summary: {
              store_name: "Shop Demo",
              latest_analyzed_at: "2026-11-28T00:00:00Z",
              proposed_count: 2,
              legacy_statuses: [],
            },
            metrics: {
              product_count: 10,
              analyzed_product_count: 8,
              reference_product_count: 7,
              review_product_count: 3,
              ml_product_count: 8,
              pending_review_count: 2,
              in_progress_count: 1,
              status_counts: {
                performing_well: 4,
                positive_feedback_low_sales: 3,
              },
            },
            categories: [],
            priority: [{
              id: "1",
              analysis_id: "101",
              name: "Áo khoác kaki",
              status: "positive_feedback_low_sales",
              thumbnail_url: null,
              observed_sold: 4,
              reference_sold: 8,
              sales_gap: -4,
            }],
            suggestions: [],
          },
        },
      });
    }
    if (path.endsWith("products")) {
      return route.fulfill({
        json: {
          data: [
            {
              id: "1",
              store_id: "1",
              name: "Áo khoác kaki",
              category_id: null,
              price: "320000",
              currency: "VND",
              source_product_id: "SKU-1",
              thumbnail_url: null,
              quantity_sold: 4,
              rating_average: "4.8",
              review_count: 22,
              latest_status: "positive_feedback_low_sales",
              product_type: "Áo khoác",
              action_titles: ["Bổ sung video sản phẩm"],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1 },
          undecided_count: 0,
        },
      });
    }
    if (path.endsWith("analysis-workspace")) {
      return route.fulfill({
        json: {
          data: {
            has_analysis: true,
            product: {
              id: "1",
              name: "Áo khoác kaki",
              category_name: "Áo khoác",
              price: "320000",
              currency: "VND",
              rating_average: "4.8",
              review_count: 22,
            },
            timeline: [
              { id: "101", analyzed_at: "2026-11-28T00:00:00Z", quantity_sold: 4 },
            ],
            latest: {
              analysis: {
                id: "101",
                status: "positive_feedback_low_sales",
                status_schema_version: "ml_v2",
                analyzed_at: "2026-11-28T00:00:00Z",
                scored_at: "2026-11-28T00:00:00Z",
                observed_sales: 4,
                reference_sold: 28,
                sales_gap: -24,
                prediction_lower: 18,
                prediction_upper: 36,
                product_type: "Áo khoác",
                pipeline_version: "ml_v2",
                input_snapshot_json: { quantity_sold: 4, price: 320000 },
                comparison_json: { peer_count: 18, peer_median_price: 290000 },
                config_json: { quality_acceptance: true },
                evidence_json: {
                  explanation: "Sản phẩm đánh giá tốt nhưng thiếu video.",
                  items: [
                    { metric: "has_video", observed: false, good_peer_share: 0.72, difference: "Thiếu video" },
                  ],
                },
              },
              actions: [
                {
                  id: "501",
                  analysis_id: "101",
                  type: "review_video",
                  title: "Quay video 15-30s mặc thử thực tế",
                  status: "proposed",
                  updated_at: "2026-11-28T00:00:00Z",
                  original_suggestion_json: {
                    priority: "high",
                    evidence: "72% sản phẩm bán tốt cùng loại có video",
                    hypothesis: "Thêm video quay chất vải và form dáng",
                  },
                },
              ],
            },
          },
        },
      });
    }
    if (path.endsWith("actions")) {
      return route.fulfill({
        json: {
          data: [
            {
              id: "501",
              analysis_id: "101",
              product: { name: "Áo khoác kaki", thumbnail_url: null },
              type: "review_video",
              title: "Quay video 15s",
              status: "proposed",
              updated_at: "2026-11-28T00:00:00Z",
              original_suggestion_json: {},
            },
            {
              id: "502",
              analysis_id: "101",
              product: { name: "Áo khoác kaki", thumbnail_url: null },
              type: "review_images",
              title: "Chụp thêm 3 ảnh cận vải",
              status: "in_progress",
              updated_at: "2026-11-28T00:00:00Z",
              original_suggestion_json: {},
            },
            {
              id: "503",
              analysis_id: "101",
              product: { name: "Áo khoác kaki", thumbnail_url: null },
              type: "complete_description",
              title: "Cập nhật bảng size",
              status: "completed",
              updated_at: "2026-11-28T00:00:00Z",
              original_suggestion_json: {},
            },
          ],
          pagination: { page: 1, limit: 20, total: 3 },
          status_counts: {
            proposed: 1,
            accepted: 0,
            in_progress: 1,
            completed: 1,
            rejected: 0,
          },
          matched_status_counts: { proposed: 1, in_progress: 1, completed: 1 },
          has_analyses: true,
          types: ["review_video"],
        },
      });
    }
    return route.fulfill({ json: { data: [], pagination: { page: 1, limit: 20, total: 0 } } });
  });

  await page.goto("/user/overview");
  await expect(page.locator(".stats-grid.three .stat")).toHaveCount(3);
  await expect(page.getByText("Sản phẩm đang bán tốt")).toBeVisible();
  await page.getByRole("link", { name: "Áo khoác kaki", exact: true }).click();
  await expect(page).toHaveURL(/\/user\/analysis\?product=1&analysis=101$/);

  await page.goto("/user/products");
  await expect(page.getByRole("tab", { name: "Tiềm năng chưa khai thác" })).toBeVisible();
  await expect(page.locator(".bulk-action-bar")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Chọn 1", exact: true }).check();
  await expect(page.locator(".bulk-action-bar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sửa Áo khoác kaki" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Xóa Áo khoác kaki khỏi danh mục" }),
  ).toBeVisible();

  await page.goto("/user/analysis?product=1");
  await expect(page.locator(".benchmark-box")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Số lượng bán ra theo thời gian" })).toBeVisible();
  await expect(page.locator(".root-cause-card")).toHaveCount(1);

  await page.goto("/user/suggestions");
  await page.getByRole("button", { name: "Kanban", exact: true }).click();
  await expect(page.locator(".kanban.kanban-three .kanban-column")).toHaveCount(3);
  await page.getByRole("link", { name: "Áo khoác kaki", exact: true }).first().click();
  await expect(page).toHaveURL(/\/user\/analysis\?analysis=101$/);
});

test("login supports Google quick sign-in, Google prefill registration with 6-digit OTP, and forgot password OTP reset", async ({
  page,
}) => {
  const requests: Array<{ path: string; body: unknown }> = [];
  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const rawBody = req.postData();
    const body = rawBody ? JSON.parse(rawBody) : null;
    requests.push({ path, body });

    if (path.endsWith("auth/google/prefill")) {
      return route.fulfill({
        json: {
          data: {
            email: "minhanh.shop@gmail.com",
            full_name: "Nguyễn Minh Anh",
            prefill_token: url.searchParams.get("token"),
          },
        },
      });
    }
    if (path.endsWith("auth/register/request-otp")) {
      return route.fulfill({
        json: {
          data: {
            sent: true,
            email: "minhanh.shop@gmail.com",
            cooldown_seconds: 45,
            expires_in_seconds: 600,
          },
        },
      });
    }
    if (path.endsWith("auth/register/verify-otp")) {
      return route.fulfill({
        json: {
          data: {
            activated: true,
            account: {
              id: "105",
              full_name: "Nguyễn Minh Anh",
              email: "minhanh.shop@gmail.com",
              role: "user",
              is_active: true,
            },
          },
        },
      });
    }
    if (path.endsWith("auth/login")) {
      return route.fulfill({
        json: {
          data: {
            access_token: "logged-in-after-activation",
            token_type: "Bearer",
            account: {
              id: "105",
              full_name: "Nguyễn Minh Anh",
              email: "minhanh.shop@gmail.com",
              role: "user",
              is_active: true,
            },
          },
        },
      });
    }
    if (path.endsWith("auth/password/forgot")) {
      return route.fulfill({
        json: { data: { sent: true, cooldown_seconds: 45, expires_in_seconds: 600 } },
      });
    }
    if (path.endsWith("auth/password/verify-otp")) {
      return route.fulfill({ json: { data: { valid: true } } });
    }
    if (path.endsWith("auth/password/reset")) {
      return route.fulfill({ json: { data: { reset: true } } });
    }
    if (path.endsWith("auth/me")) {
      return route.fulfill({
        json: {
          data: {
            id: "105",
            full_name: "Nguyễn Minh Anh",
            email: "minhanh.shop@gmail.com",
            role: "user",
            is_active: true,
          },
        },
      });
    }
    if (path.endsWith("workspace/summary")) {
      return route.fulfill({
        json: {
          data: {
            store_name: "Minh Anh Fashion",
            proposed_count: 0,
            latest_analyzed_at: null,
            legacy_statuses: [],
          },
        },
      });
    }
    if (path.endsWith("workspace/overview")) {
      return route.fulfill({
        json: {
          data: {
            summary: { store_name: "Minh Anh Fashion", proposed_count: 0, latest_analyzed_at: null, legacy_statuses: [] },
            metrics: { product_count: 0, analyzed_product_count: 0, reference_product_count: 0, review_product_count: 0, ml_product_count: 0, pending_review_count: 0, in_progress_count: 0, status_counts: {} },
            categories: [],
            priority: [],
            suggestions: [],
          },
        },
      });
    }
    return route.fulfill({ json: { data: [], pagination: { page: 1, limit: 20, total: 0 } } });
  });

  // 1. Login view puts Google quick login BELOW email/password submit and supports Forgot Password
  await page.goto("/login");
  const submitBox = await page
    .getByRole("button", { name: "Đăng nhập", exact: true })
    .boundingBox();
  const googleLoginBtn = page.getByRole("button", {
    name: "Đăng nhập nhanh với Google",
  });
  await expect(googleLoginBtn).toBeVisible();
  const googleBox = await googleLoginBtn.boundingBox();
  expect(submitBox && googleBox && googleBox.y > submitBox.y).toBe(true);

  await page.getByRole("button", { name: "Quên mật khẩu?" }).click();
  await page.getByLabel("Địa chỉ email đã đăng ký").fill("owner@shop.test");
  await page.getByRole("button", { name: "Gửi mã OTP qua Email" }).click();

  await page.getByLabel("Chữ số OTP thứ 1").fill("615390");
  await page.getByRole("button", { name: "Xác nhận mã OTP" }).click();
  await expect(page.getByText(/OTP hợp lệ/i)).toBeVisible();
  await page.getByLabel(/^Mật khẩu mới/i).fill("NewPass123!");
  await page.getByLabel("Xác nhận mật khẩu mới").fill("NewPass123!");
  await page.getByRole("button", { name: /Đổi mật khẩu/i }).click();
  await expect(page.getByText(/Đổi mật khẩu thành công/i)).toBeVisible();

  // 2. Google prefill register + 6-digit OTP verification
  const prefillHex = "a".repeat(64);
  await page.goto(`/login?tab=register&google_prefill=${prefillHex}`);
  await expect(page.getByLabel(/Họ và tên/i)).toHaveValue("Nguyễn Minh Anh");
  await expect(page.getByLabel("Email nhận OTP")).toHaveValue("minhanh.shop@gmail.com");
  await page.getByLabel("Tên cửa hàng của bạn").fill("Minh Anh Fashion");
  await page.getByLabel(/Mật khẩu \(tối thiểu/i).fill("short");
  const shortErr = page.getByText(/Mật khẩu cần tối thiểu 8 ký tự/i);
  await expect(shortErr).toBeVisible();
  await expect(shortErr).toHaveCSS("color", "rgb(220, 38, 38)");
  await page.getByLabel("Nhập lại mật khẩu").fill("mismatch");
  const mismatchErr = page.getByText("Mật khẩu nhập lại không khớp.");
  await expect(mismatchErr).toBeVisible();
  await expect(mismatchErr).toHaveCSS("color", "rgb(220, 38, 38)");
  await page.getByLabel(/Mật khẩu \(tối thiểu/i).fill("StrongPass123!");
  await page.getByLabel("Nhập lại mật khẩu").fill("StrongPass123!");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Đăng ký & Nhận mã OTP/i }).click();

  await expect(page.getByRole("heading", { name: "Xác nhận kích hoạt tài khoản" })).toBeVisible();
  await page.getByLabel("Chữ số OTP thứ 1").fill("482910");
  await page.getByRole("button", { name: "Xác nhận kích hoạt tài khoản" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(/Kích hoạt tài khoản thành công/i)).toBeVisible();
  await expect(page.getByLabel("Địa chỉ email")).toHaveValue("minhanh.shop@gmail.com");

  await page.getByLabel("Mật khẩu", { exact: true }).fill("StrongPass123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/user\/overview$/);

  const bell = page.getByRole("button", { name: "Thông báo" });
  await expect(bell.locator(".notification-badge")).toHaveText("1");
  await bell.click();
  await expect(page.getByRole("region", { name: "Trung tâm thông báo" })).toContainText(
    "Bạn đã tạo tài khoản thành công!",
  );

  expect(requests.some((r) => r.path.endsWith("auth/password/reset"))).toBe(true);
  expect(requests.some((r) => r.path.endsWith("auth/register/verify-otp"))).toBe(true);
  expect(requests.some((r) => r.path.endsWith("auth/login"))).toBe(true);
});
