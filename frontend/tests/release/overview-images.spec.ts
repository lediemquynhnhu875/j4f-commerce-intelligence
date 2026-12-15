import { expect, test } from "@playwright/test";

const row = (id: number, image = true) => ({
  id: String(id), analysis_id: String(100 + id), name: "Balo " + id,
  status: "performing_well", observed_sold: id, reference_sold: "1", sales_gap: String(id - 1),
  thumbnail_url: image ? "https://photos.example.test/" + id + ".svg" : null,
});

for (const demo of [true, false]) {
  test(demo ? "demo replaces broken thumbnails from the same overview response"
    : "regular store keeps score order even when images fail", async ({ page }) => {
    let reads = 0;
    const images: string[] = [];
    await page.route("https://photos.example.test/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      images.push(path);
      if (["/1.svg", "/9.svg"].includes(path)) return route.fulfill({ status: 404 });
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32"/></svg>',
      });
    });
    await page.route("**/api/backend/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/me")) return route.fulfill({ json: { data: {
        id: "42", role: "user", full_name: "Demo", is_guest: demo, is_active: true,
      } } });
      if (path.endsWith("/workspace/overview")) {
        reads++;
        return route.fulfill({ json: { data: {
          summary: null, metrics: null, categories: [], suggestions: [],
          priority: Array.from({ length: 8 }, (_, i) => row(i + 1, demo || i !== 1)),
          ...(demo ? { priority_alternates: [row(9), row(10), row(11)] } : {}),
        } } });
      }
      return route.fulfill({ json: { data: [] } });
    });
    await page.goto("/user/overview");
    const table = page.locator(".live-overview tbody");
    await table.scrollIntoViewIfNeeded();
    await expect(table.locator("tr")).toHaveCount(8);
    if (demo) {
      await expect(table.locator(".product-name-link").last()).toHaveText("Balo 10");
      await expect(table.locator(".product-name-link").last()).toHaveAttribute("href", "/user/analysis?product=10&analysis=110");
      await expect(table.locator("img")).toHaveCount(8);
      await expect(table.locator(".product-image-placeholder")).toHaveCount(0);
      expect(images).not.toContain("/11.svg");
    } else {
      await expect(table.locator(".product-image-placeholder")).toHaveCount(2);
      await expect(table.locator(".product-name-link").first()).toHaveText("Balo 1");
    }
    expect(reads).toBe(1);
  });
}
