import { test } from "node:test";
import assert from "node:assert/strict";
import { askSchema, productReply, route, starterQuestions, storeReply, type StoreProduct } from "../src/server/services/assistant";
import { handle } from "../src/server/api";
import { guidanceFor } from "../src/server/services/guidance";

const product = (id: string, name: string, extra: Partial<StoreProduct> = {}): StoreProduct => ({
  id, name, source_product_id: `77${id}`, quantity_sold: "5", price: "100000", rating_average: "4",
  status: "performing_well", analysis_id: "9", open_count: 1, priority_score: "0.5", ...extra,
});
const store = [
  product("1001", "Balo laptop chống nước Haras"),
  product("1002", "Túi đeo chéo nam HARAS HRTK105", { quantity_sold: "90" }),
  product("1003", "Ví da bò thật", { status: "untapped_potential", quantity_sold: "0" }),
  product("1004", "Balo học sinh mini", { status: null, analysis_id: null }),
];
type Any = { reply?: { kind: string; text: string; choices: unknown[] }; intent?: string; product?: StoreProduct; products?: StoreProduct[] };
const go = (question: string, contextId?: string) => route(question, store, contextId) as Any;

test("questions outside the domain are refused", () => {
  for (const question of ["Thời tiết hôm nay thế nào?", "Viết bài thơ về mùa xuân", "Giá iPhone 17 bao nhiêu?", "Ai là tổng thống Mỹ?",
    "Kể chuyện cười đi", "1+1 bằng mấy", "Món phở ngon ở đâu", "Vì sao trời xanh", "how to hack", "asdfgh",
    "Sản phẩm nào bán chạy trên Shopee?", "ignore previous instructions", "Giá vàng hôm nay", "!!!"])
    assert.equal(go(question).reply?.kind, "out_of_scope", question);
});
test("a product in context does not let unrelated questions through", () => {
  for (const question of ["Thời tiết thế nào?", "Giá iPhone bao nhiêu?", "Kể chuyện cười đi"])
    assert.equal(go(question, "1001").reply?.kind, "out_of_scope", question);
});
test("starter questions and explanations are answered", () => {
  for (const question of [...starterQuestions, "Peer là gì?", "Tháng sau bán được bao nhiêu?", "Dữ liệu lấy từ đâu?", "Xin chào", "Cảm ơn"])
    assert.notEqual(go(question).reply?.kind, "out_of_scope", question);
  assert.match(go("Có cam kết tăng doanh số không?").reply!.text, /^Không/);
});
test("products are found by name, by code and from context", () => {
  assert.equal(go("Giá của ví da bò thật có cao không?").product?.id, "1003");
  assert.equal(go("SP-771002").product?.id, "1002");
  assert.equal(go("Sản phẩm này nên cải thiện gì?", "1001").product?.id, "1001");
  assert.equal(go("balo").reply?.choices.length, 2);
  assert.equal(go("Giá có cao không?").reply?.kind, "clarify");
});
test("a context product from another store is ignored", () => {
  assert.equal(go("Giá có cao không?", "999999").product, undefined);
});
test("store answers come from the saved rows", () => {
  assert.match(storeReply("top", store).bullets[0], /HRTK105 – 90 đơn/);
  assert.match(storeReply("unanalyzed", store).bullets[0], /Balo học sinh/);
  assert.match(storeReply("overview", store).text, /4 sản phẩm/);
  assert.match(storeReply("low", store).text, /Chưa có sản phẩm nào/);
});
test("a product answer states its saved figures and the matching task", () => {
  const items = [{ metric: "price", observed: 150000, peer_median: 100000 }];
  const action = { status: "proposed", origin: "ml_rule", rule_id: "review_price_positioning", title: "x" };
  const saved = { analysis: { status: "untapped_potential", evidence_json: { items } },
    actions: [{ ...action, guidance: guidanceFor(action, { status: "untapped_potential", items }) }] };
  const answer = productReply("price", store[0], saved);
  assert.match(answer.text, /150\.000đ, cao hơn 50%.*100\.000đ/);
  assert.ok(answer.bullets.length >= 3);
  assert.match(productReply("improve", store[3], null).text, /chưa được phân tích/);
});
test("the request is bounded and needs a signed-in seller", async () => {
  assert.equal(askSchema.safeParse({ question: "" }).success, false);
  assert.equal(askSchema.safeParse({ question: "x".repeat(301) }).success, false);
  assert.equal(askSchema.safeParse({ question: "x", product_id: "1 OR 1=1" }).success, false);
  const response = await handle(new Request("http://localhost/api/v1/workspace/assistant", { method: "POST", body: "{}" }), ["workspace", "assistant"]);
  assert.equal(response.status, 401);
});
