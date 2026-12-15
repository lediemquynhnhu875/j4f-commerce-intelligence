import { expect, test, type Page } from "@playwright/test";

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

async function mockWorkspace(page: Page, role: "user" | "admin" = "user") {
  const state = {
    checks: 0, expired: false, denyProducts: false,
    checkGate: undefined as ReturnType<typeof gate> | undefined,
    productsGate: undefined as ReturnType<typeof gate> | undefined,
    account: { id: "71", full_name: "Demo A", role, is_active: true, is_guest: false },
  };
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/api/backend/")[1];
    const denied = () => route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED" } } });
    if (path === "auth/me") {
      state.checks++;
      const account = { ...state.account };
      await state.checkGate?.wait;
      return state.expired ? denied() : route.fulfill({ json: { data: account } });
    }
    if (path === "products") {
      await state.productsGate?.wait;
      if (state.denyProducts) return denied();
    }
    const summary = { store_name: "Shop demo", proposed_count: 3, latest_analyzed_at: null };
    const data = path === "workspace/overview"
      ? { summary, metrics: null, categories: [], priority: [], suggestions: [] }
      : path === "workspace/summary" ? summary
      : path === "analysis-workspace" ? { product: null, timeline: [], latest: null, has_analysis: false }
      : path === "admin/summary" ? { recent: [], versions: [] } : [];
    return route.fulfill({ json: {
      data, pagination: { total: 0, page: 1, limit: 20 },
      status_counts: {}, matched_status_counts: {}, types: [], has_analyses: false,
    } });
  });
  return state;
}

for (const role of ["user", "admin"] as const) {
  test(role + " keeps one session, header and sidebar during navigation", async ({ page }) => {
    const state = await mockWorkspace(page, role);
    await page.goto("/" + role + "/overview");
    const nav = page.getByRole("navigation");
    await expect(nav).toBeVisible();
    const header = await page.locator("header.topbar").elementHandle();
    const sidebar = await page.locator("aside.sidebar").elementHandle();
    const pages = role === "user"
      ? ["products", "analysis", "suggestions", "overview"]
      : ["accounts", "stores", "monitor", "configuration", "overview"];
    if (role === "user") {
      await expect(page.locator(".store-pill")).toContainText("Shop demo");
      state.productsGate = gate();
    }
    for (const slug of pages) {
      const link = nav.locator('a[href="/' + role + '/' + slug + '"]');
      await link.click();
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(page.locator('[data-workspace-page="' + slug + '"]:visible')).toBeVisible();
      await expect(page.getByText("Đang kiểm tra phiên đăng nhập…")).toHaveCount(0);
      if (slug === "products") {
        await expect(page.locator(".workspace-skeleton:visible")).toBeVisible();
        await expect(page.locator(".store-pill")).toContainText("Shop demo");
        await expect(page.locator(".nav-count")).toHaveText("3");
        state.productsGate!.release();
        await expect(page.locator(".workspace-skeleton:visible")).toHaveCount(0);
      }
      expect(await header!.evaluate((node) => node.isConnected)).toBe(true);
      expect(await sidebar!.evaluate((node) => node.isConnected)).toBe(true);
      expect(state.checks).toBe(1);
    }
    await page.reload();
    await expect(nav).toBeVisible();
    expect(state.checks).toBe(2);
  });
}

test("a background check leaves the screen visible and discards revoked access", async ({ page }) => {
  const state = await mockWorkspace(page);
  await page.goto("/user/overview");
  await expect(page.getByText("Xin chào Demo A")).toBeVisible();
  state.checkGate = gate();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect.poll(() => state.checks).toBe(2);
  await expect(page.getByText("Xin chào Demo A")).toBeVisible();
  await expect(page.locator(".access-screen")).toHaveCount(0);
  state.expired = true;
  state.checkGate.release();
  await expect(page.getByRole("heading", { name: "Mời bạn đăng nhập" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(state.checks).toBe(2);
});

test("a protected 401 immediately clears the shell even during a focus check", async ({ page }) => {
  const state = await mockWorkspace(page);
  await page.goto("/user/overview");
  await expect(page.getByRole("navigation")).toBeVisible();
  state.checkGate = gate();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => state.checks).toBe(2);
  state.denyProducts = true;
  await page.locator('nav a[href="/user/products"]').click();
  await expect(page.getByRole("heading", { name: "Mời bạn đăng nhập" })).toBeVisible();
  state.checkGate.release();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(state.checks).toBe(2);
});

test("a change of identity resets the workspace and preserves seller controls", async ({ page }) => {
  const state = await mockWorkspace(page);
  await page.goto("/user/products");
  await expect(page.getByRole("button", { name: "Thêm sản phẩm" })).toBeVisible();
  await page.getByLabel("Tìm sản phẩm").fill("Balo");
  await page.getByRole("button", { name: "Hỏi trợ lý Sellens" }).click();
  await expect(page.getByRole("dialog", { name: "Trợ lý Sellens" })).toBeVisible();
  state.account.is_guest = true;
  await page.evaluate(() => window.dispatchEvent(new Event("sellens-session-changed")));
  await expect(page.getByText("Khách · Demo chung")).toBeVisible();
  await expect(page.getByRole("button", { name: "Thêm sản phẩm" })).toBeVisible();
  await expect(page.getByLabel("Tìm sản phẩm")).toHaveValue("");
  await expect(page.getByRole("dialog", { name: "Trợ lý Sellens" })).toHaveCount(0);
});

test("mobile menu closes on links and the logo while data is loading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  const state = await mockWorkspace(page);
  state.productsGate = gate();
  await page.goto("/user/overview");
  const menu = page.getByRole("button", { name: "Mở menu" });
  await menu.click();
  await page.locator('nav a[href="/user/products"]').click();
  await expect(page.locator(".sidebar.open")).toHaveCount(0);
  // Wait for the catalog, since the preceding route has its own skeleton.
  await expect(page.locator('[data-workspace-page="products"]:visible')).toBeVisible();
  const rows = page.getByRole("status").filter({ hasText: "Đang tải sản phẩm…" }).locator(".skeleton-rows > div");
  await expect(rows).toHaveCount(4);
  await expect.poll(() => rows.evaluateAll((nodes) =>
    new Set(nodes.map((node) => node.getBoundingClientRect().top)).size,
  )).toBe(4);
  await menu.click();
  await page.locator(".sidebar.open .logo-link").click();
  state.productsGate.release();
  await expect(page.locator(".sidebar.open")).toHaveCount(0);
  await expect(page.getByText("Xin chào Demo A")).toBeVisible();
  expect(state.checks).toBe(1);
});

test("an empty denial on session refresh closes the workspace", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/user/overview");
  await expect(page.getByRole("navigation")).toBeVisible();
  await page.route("**/api/backend/auth/me", (route) => route.fulfill({ status: 403, body: "" }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Mời bạn đăng nhập" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});
