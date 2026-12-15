import { expect, test, type Page } from "@playwright/test";

const userAccount = {
  id: "91",
  full_name: "Nguyễn Hữu Huy",
  email: "huy@sellens.vn",
  role: "user",
  is_active: true,
};

async function mockSellerApis(page: Page) {
  await page.route("**/api/backend/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith("auth/me")) {
      return route.fulfill({ json: { data: userAccount } });
    }
    if (p.endsWith("workspace/overview")) {
      return route.fulfill({
        json: {
          data: {
            summary: {
              store_name: "Cửa hàng Thời Trang Demo",
              proposed_count: 5,
              latest_analyzed_at: "2026-12-10T10:00:00.000Z",
              legacy_statuses: [],
            },
            metrics: {
              product_count: 40,
              analyzed_product_count: 30,
              reference_product_count: 25,
              review_product_count: 10,
              ml_product_count: 30,
              pending_review_count: 5,
              in_progress_count: 2,
              open_suggestion_count: 7,
              status_counts: { below_peer_sales: 10, performing_well: 20 },
            },
            categories: [{ id: "1", name: "Giày", count: 40 }],
            priority: [
              {
                id: "100",
                analysis_id: "200",
                name: "Giày thể thao nam chạy bộ thoáng khí",
                classification: "Giày thể thao",
                status: "below_peer_sales",
                observed_sold: 0,
                reference_sold: 25.92,
                sales_gap: -25.92,
              },
            ],
            suggestions: [],
          },
        },
      });
    }
    if (p.endsWith("workspace/summary")) {
      return route.fulfill({
        json: {
          data: {
            store_name: "Cửa hàng Thời Trang Demo",
            proposed_count: 5,
            latest_analyzed_at: "2026-12-10T10:00:00.000Z",
          },
        },
      });
    }
    if (p.endsWith("workspace/notifications")) {
      return route.fulfill({
        json: {
          data: {
            declined: [],
            pending_reanalysis: [],
            completed: [],
            welcome: null,
            ml_configured: true,
          },
        },
      });
    }
    if (p.endsWith("analysis-workspace")) {
      return route.fulfill({
        json: {
          data: {
            product: {
              id: "100",
              name: "Giày thể thao nam chạy bộ thoáng khí",
              price: "289000",
              currency: "VND",
              quantity_sold: 0,
              rating_average: 4.6,
              review_count: 12,
              product_type: "Giày thể thao",
            },
            latest: {
              analysis: {
                id: "200",
                product_id: "100",
                status: "below_peer_sales",
                status_schema_version: "ml_v2",
                product_type: "Giày thể thao",
                analyzed_at: "2026-12-10T10:00:00.000Z",
                model_version: "model_a_v2",
                pipeline_version: "ml_v2",
                taxonomy_version: "v3",
                evidence_json: {
                  items: [
                    { metric: "price", observed: 289000, peer_median: 245000, difference: 44000 },
                    { metric: "quantity_sold", observed: 0, reference_sales: 3.01, difference: -3.01 },
                  ],
                },
                comparison_json: { peer_count: 25, peer_median_price: 245000 },
                config_json: { quality_acceptance: true },
              },
              suggestions: [
                {
                  id: "501",
                  analysis_id: "200",
                  type: "review_video",
                  status: "proposed",
                  title: "Kiểm tra video sản phẩm",
                  description: "Thêm video ngắn",
                  original_suggestion_json: { priority: "high", evidence: "Peer có video" },
                },
              ],
            },
            history: [
              { analysis_id: "200", analyzed_at: "2026-12-10T10:00:00.000Z", observed_sold: 0, status: "below_peer_sales" },
            ],
          },
        },
      });
    }
    if (p.endsWith("actions")) {
      return route.fulfill({
        json: {
          data: [
            {
              id: "501",
              analysis_id: "200",
              type: "review_video",
              status: "proposed",
              origin: "ml_rule",
              title: "Kiểm tra video giới thiệu sản phẩm",
              description: "Quay video thực tế",
              updated_at: "2026-12-10T10:00:00.000Z",
              original_suggestion_json: { evidence: "43% peer có video" },
              product: { name: "Giày thể thao nam", thumbnail_url: null },
            },
          ],
          pagination: { page: 1, limit: 20, total: 1 },
          status_counts: { proposed: 1 },
          matched_status_counts: { proposed: 1 },
          types: ["review_video"],
          has_analyses: true,
        },
      });
    }
    return route.fulfill({ json: { data: [] } });
  });
}

test("mobile and laptop viewports keep bell visible, buttons single-line, and tables/kanban within bounds", async ({
  page,
}) => {
  await mockSellerApis(page);

  // Mobile 427x952: notification bell visible, priority table & evidence table stack with 0 overflow
  await page.setViewportSize({ width: 427, height: 952 });
  await page.goto("/user/overview");
  await expect(page.getByRole("button", { name: "Thông báo" })).toBeVisible();
  const priorityBtn = page.getByRole("link", { name: /Xem phân tích Giày thể thao/ });
  await expect(priorityBtn).toBeVisible();
  expect((await priorityBtn.boundingBox())!.height).toBeLessThan(48);
  const overviewScroll = await page.locator(".overview-priority-card .table-scroll").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overviewScroll).toBeLessThanOrEqual(2);

  await page.goto("/user/analysis?product=100");
  const evidenceScroll = await page.locator(".responsive-kv-card .table-scroll").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(evidenceScroll).toBeLessThanOrEqual(2);

  await page.goto("/user/products");
  const searchBox = await page.locator(".catalog-filters .search-field").boundingBox();
  expect(searchBox!.height).toBeLessThan(64);
  const selectClipped = await page.locator(".catalog-filters select").evaluateAll((els) =>
    els.some((el) => {
      const panel = el.closest(".panel");
      return panel ? el.getBoundingClientRect().right > panel.getBoundingClientRect().right + 1 : false;
    }),
  );
  expect(selectClipped).toBe(false);

  // Laptop 1073x728: action banner CTA stays single-line and Kanban columns stay inside viewport
  await page.setViewportSize({ width: 1073, height: 728 });
  await page.goto("/user/analysis?product=100");
  const actionCta = page.getByRole("link", { name: "Xem đề xuất" });
  await expect(actionCta).toBeVisible();
  expect((await actionCta.boundingBox())!.height).toBeLessThan(48);

  await page.goto("/user/suggestions");
  await expect(page.locator(".kanban-column")).toHaveCount(3);
  const kanbanClipped = await page.locator(".kanban-column").evaluateAll((els) =>
    els.some((el) => el.getBoundingClientRect().right > window.innerWidth + 2),
  );
  expect(kanbanClipped).toBe(false);
});
