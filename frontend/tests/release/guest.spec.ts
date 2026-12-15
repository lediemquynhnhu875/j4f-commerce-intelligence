import { expect, test } from "@playwright/test";

test("guest entry opens the demo store without submitting form credentials", async ({ page }) => {
  const account = {
    id: "42", full_name: "Demo", role: "user", email: "", is_active: true, is_guest: true,
  };
  let signedIn = false;
  await page.route("**/api/backend/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/providers")) {
      return route.fulfill({ json: { data: { guest_enabled: true } } });
    }
    if (path.endsWith("/auth/guest")) {
      expect(request.method()).toBe("POST");
      expect(request.postData()).toBeFalsy();
      signedIn = true;
      return route.fulfill({ json: { data: { account } } });
    }
    if (path.endsWith("/auth/me")) {
      if (!signedIn) return route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED" } } });
      return route.fulfill({ json: { data: account } });
    }
    if (path.endsWith("/auth/logout")) {
      signedIn = false;
      return route.fulfill({ json: { data: { logged_out: true } } });
    }
    if (path.endsWith("/analysis-workspace")) {
      return route.fulfill({ json: { data: {
        product: { id: "14", name: "Balo", currency: "VND" },
        has_analysis: false, latest: null, timeline: [],
      } } });
    }
    if (path.endsWith("/products/14/analyses")) {
      expect(request.method()).toBe("POST");
      expect(request.headers()["idempotency-key"]).toBeTruthy();
      return route.fulfill({ status: 201, json: { data: { id: "34", status: "performing_well" } } });
    }
    if (path.endsWith("/workspace/overview")) {
      return route.fulfill({ json: { data: {
        summary: null, metrics: null, categories: [], priority: [], suggestions: [],
      } } });
    }
    return route.fulfill({ json: { data: [], pagination: { total: 0 } } });
  });
  await page.goto("/login");
  await expect(page.getByText(/Mọi khách đều có thể xem và sửa/)).toBeVisible();
  await page.getByLabel("Địa chỉ email").fill("example@test.invalid");
  await page.locator("#password").fill("dummy");
  await page.getByRole("button", { name: "Đăng nhập với tư cách khách" }).click();
  await expect(page).toHaveURL(/\/user\/overview$/);
  await expect(page.getByText("Khách · Demo chung")).toBeVisible();
  await page.goto("/user/products");
  await expect(page.getByLabel("Tìm sản phẩm")).toBeVisible();
  await expect(page.getByRole("button", { name: "Thêm sản phẩm" })).toBeVisible();
  await page.goto("/user/analysis?product=14");
  await page.getByRole("button", { name: "Chạy phân tích" }).click();
  await expect(page.getByRole("dialog")).toContainText("Phân tích hoàn tất");
  await page.getByRole("button", { name: "Đã hiểu" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(signedIn).toBe(false);
});

test("guest sync updates the catalog after an edit dialog closes", async ({ page }) => {
  await page.clock.install();
  let revision = "0";
  let listLoads = 0;
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({ json: { data: {
        id: "42", full_name: "Demo", role: "user", is_active: true,
        is_guest: true, guest_revision: "0",
      } } });
    }
    if (path.endsWith("/auth/guest-revision")) {
      return route.fulfill({ json: { data: { revision } } });
    }
    if (path.endsWith("/products")) {
      listLoads++;
      const product = { id: "14", name: "Balo " + revision, currency: "VND", latest_status: null, product_type: null, action_titles: [] };
      return route.fulfill({ json: { data: [product], pagination: { total: 1, page: 1, limit: 20 } } });
    }
    return route.fulfill({ json: { data: [], pagination: { total: 0 } } });
  });
  await page.goto("/user/products");
  await expect(page.getByText("Balo 0", { exact: true }).first()).toBeVisible();
  await page.clock.fastForward(10500);
  await page.getByRole("button", { name: "Thêm sản phẩm" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const name = page.getByRole("dialog").locator("input").first();
  await name.fill("Balo đang nhập");
  revision = "1";
  await page.clock.fastForward(10500);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(name).toHaveValue("Balo đang nhập");
  expect(listLoads).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.fastForward(10500);
  await expect(page.getByText("Balo 1", { exact: true }).first()).toBeVisible();
  expect(listLoads).toBe(2);
});
