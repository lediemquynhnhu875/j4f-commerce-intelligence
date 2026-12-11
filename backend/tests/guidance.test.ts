import { test } from "node:test";
import assert from "node:assert/strict";
import { byPriority, guidanceFor, type GuidanceContext } from "../src/server/services/guidance";

const rule = (rule_id: string) => ({ origin: "ml_rule", rule_id });
const context = (overrides: Partial<GuidanceContext> = {}, values: Record<string, unknown> = {}): GuidanceContext => ({
  status: "untapped_potential", product_type: "balo", name: "Balo laptop 15.6 inch",
  items: [
    { metric: "price", observed: values.price ?? 150000, peer_median: 100000 },
    { metric: "image_count", observed: values.images ?? 3, peer_median: 5 },
    { metric: "description_length", observed: values.description ?? 60, peer_median: 200 },
    { metric: "rating_average", observed: 3.4, peer_median: 4.5 },
    { metric: "review_count", observed: values.reviews ?? 0, peer_median: 2 },
    { metric: "quantity_sold", observed: values.sold ?? 0 },
  ],
  comparison: { peer_median_quantity_sold: 10 },
  ...overrides,
});

test("price advice names both prices and a trial price below the current one", () => {
  const task = guidanceFor(rule("review_price_positioning"), context())!;
  assert.match(task.headline, /cao hơn hàng tương tự 50%/);
  assert.match(task.why, /150\.000đ.*100\.000đ/);
  assert.ok(task.steps.some((step) => step.includes("135.000đ") && step.includes("còn lãi")));
  assert.equal(task.priority, "next");
});
test("a product that outsells its peers is not told to cut its price", () => {
  const task = guidanceFor(rule("review_price_positioning"), context({ status: "performing_well" }, { sold: 40 }))!;
  assert.equal(task.priority, "reference");
  assert.equal(task.steps[0], "Giữ nguyên giá.");
});
test("performing_well with sales below its peers is not treated as selling well", () => {
  assert.equal(guidanceFor(rule("review_price_positioning"), context({ status: "performing_well" }, { sold: 1 }))!.priority, "next");
});
test("a price far outside the group is checked before any discount", () => {
  const task = guidanceFor(rule("review_price_positioning"), context({}, { price: 400000 }))!;
  assert.match(task.headline, /Kiểm tra lại giá/);
  assert.ok(!task.steps.some((step) => step.includes("thử bán")));
});
test("image advice lists exactly the missing shots for the product type", () => {
  const bag = guidanceFor(rule("add_product_images"), context())!;
  assert.match(bag.headline, /Thêm 2 ảnh/);
  assert.equal(bag.steps.length, 2);
  const shoe = guidanceFor(rule("add_product_images"), context({ product_type: "giày lười nam" }))!;
  assert.match(shoe.steps[0], /trên chân/);
  const cleaner = guidanceFor(rule("add_product_images"), context({ product_type: "phụ kiện vệ sinh giày" }))!;
  assert.doesNotMatch(cleaner.steps[0], /trên chân/);
});
test("an empty description ranks above a short one and gives a template", () => {
  const empty = guidanceFor(rule("improve_product_description"), context({}, { description: 3 }))!;
  assert.equal(empty.priority, "next");
  assert.match(empty.template!, /Balo laptop 15\.6 inch\n• Kích thước/);
  assert.equal(guidanceFor(rule("improve_product_description"), context())!.priority, "later");
});
test("visibility advice reads the listing's own name and sales data", () => {
  const missing = guidanceFor(rule("review_visibility_and_stock"), context({ product_type: "túi tote", name: "Hàng mới về cực đẹp" }, { reviews: 9 }))!;
  assert.match(missing.steps[0], /9 đánh giá/);
  assert.match(missing.steps[1], /“túi tote”/);
  assert.equal(missing.priority, "now");
});
test("manual work, unknown rules and missing figures get no invented advice", () => {
  assert.equal(guidanceFor({ origin: "manual", rule_id: null }, context()), null);
  assert.equal(guidanceFor(rule("made_up"), context()), null);
  assert.equal(guidanceFor(rule("review_price_positioning"), { items: null }), null);
  assert.equal(guidanceFor(rule("add_product_images"), { items: [] }), null);
});
test("tasks sort by priority", () => {
  const tasks = ["add_product_images", "review_price_positioning", "review_visibility_and_stock"]
    .map((id) => ({ id, guidance: guidanceFor(rule(id), context()) })).sort(byPriority);
  assert.deepEqual(tasks.map((task) => task.id), ["review_visibility_and_stock", "review_price_positioning", "add_product_images"]);
});
