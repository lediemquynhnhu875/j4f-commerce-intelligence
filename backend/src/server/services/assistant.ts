/**
 * Question answering about the seller's own store and how Sellens analyses it.
 *
 * Deliberately rule-based: every answer is either a fixed explanation or figures
 * read from the owner's saved data, so it cannot invent numbers, sends nothing to
 * an outside service, and refuses whatever it does not recognise.
 */
import { z } from "zod";
import type { Account } from "../auth";
import { pool } from "../request-db";
import { id } from "../validation";
import { productAnalysis } from "./analyses";
import { ownStore } from "./stores";
import { byPriority, money, type Guidance } from "./guidance";

export const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
  /** The product last discussed or on screen; only used when the question refers to one. */
  product_id: id.nullable().optional(),
}).strict();

type Link = { label: string; href: string };
export type Reply = {
  kind: "answer" | "clarify" | "out_of_scope";
  text: string;
  bullets: string[];
  links: Link[];
  /** Products to pick from when the question matches several. */
  choices: { product_id: string; label: string }[];
  suggestions: string[];
  product: { id: string; name: string } | null;
};

export type StoreProduct = {
  id: string; name: string; source_product_id: string | null;
  quantity_sold: string | null; price: string | null; rating_average: string | null;
  status: string | null; analysis_id: string | null; open_count: number | null;
  priority_score: string | null;
};

export const starterQuestions = [
  "Tôi nên làm gì trước?",
  "Sản phẩm nào bán chậm?",
  "Sản phẩm nào bán chạy nhất?",
  "Sellens tính “bán thấp” như thế nào?",
];
const productQuestions = ["Sản phẩm này nên cải thiện gì?", "Vì sao có kết quả này?", "Giá có cao không?"];

const statusLabels: Record<string, string> = {
  positive_feedback_low_sales: "Phản hồi tốt nhưng bán thấp",
  low_rating_low_sales: "Đánh giá thấp và bán thấp",
  below_peer_sales: "Bán thấp hơn sản phẩm tương tự",
  performing_well: "Đang tốt",
  untapped_potential: "Tiềm năng chưa khai thác",
  difficult_to_sell: "Khó bán theo dữ liệu",
  insufficient_data: "Chưa đủ dữ liệu",
};
const lowStatuses = ["below_peer_sales", "positive_feedback_low_sales", "low_rating_low_sales"];

/** Lowercase ASCII words, padded so phrases match on word boundaries. */
export function fold(text: string): string {
  const plain = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
  return ` ${plain.replace(/[^a-z0-9]+/g, " ").trim()} `;
}
const mentions = (folded: string, phrases: string) =>
  phrases.split("|").some((phrase) => folded.includes(` ${phrase} `));

// Words that carry no product or topic meaning once an intent has matched.
const commonWords = new Set((
  "a ah ai anh ban bang bao bay bi biet bot cac cach cai can cao chao cho chua chi chinh co con cua cung cho " +
  "da dang dau day de den di dieu do duoc em gi gio giup giua ha hay hien hieu hoi hon kha khi khong ki kia ko k la lai lam len " +
  "loai luc luon may minh moi mot muon nao nay nen neu ngay nghia nguoi nha nhat nhe nhieu nhu nhung no noi o oi qua ra rang rat roi " +
  "sao sau se shop so ta tai tam tat te thanh thay the theo thi thoi thu toi tot tren trong truoc tu tung tuc u va van vay ve vi viec voi vua " +
  "xem xin ro y ok oke bn mk vs dc j nhi nua thuc hien nhan giai thich noi cho biet hay list liet ke top muc it nhat cua hang " +
  "san pham sp hang mat mon ma danh muc don luot so ban cham thap cao chay e kem tot xau gia tien dat re giam tang hinh buc chup video clip quay mo ta noi dung " +
  "danh gia sao rating review phan hoi khach uu tien goi y de xuat cai thien sua khac phuc viec lam ket qua phan tich trang thai tong quan tinh hinh tiem nang kho ban du lieu chua du " +
  "bao nhieu hom nay tuan thang nam sellens he thong mo hinh nhom tuong tu doi chieu tham chieu trung vi do giong xac suat dong nghia quantity nhap them tao xoa luu tru tu choi chap nhan hoan thanh nguyen nhan ly do tham chieu xin hello hi alo cam on thanks thank you nhe"
).split(" "));

type Topic = { phrases: string; text: string; bullets?: string[]; links?: Link[] };
/** Order matters: the first match answers. */
const topics: Topic[] = [
  { phrases: "du bao|du doan|tuong lai|thang sau|tuan sau|nam sau|sap toi|cam ket|bao dam|dam bao|chac chan tang|co tang doanh so|tang doanh so khong|tang doanh thu",
    text: "Không. Sellens không dự báo doanh số tương lai và không cam kết lượt bán sẽ tăng. Hệ thống so sản phẩm của bạn với hàng tương tự để gợi ý nên kiểm tra gì trước." },
  { phrases: "chinh xac|do tin cay|tin duoc khong|dang tin|dung bao nhieu phan tram|sai khong",
    text: "Nhãn “bán thấp hơn sản phẩm tương tự” được người kiểm tra lại trên 50 mẫu ngẫu nhiên, và khoảng 64% được đánh giá là hợp lý. Vì vậy hãy xem đây là gợi ý để kiểm tra, không phải kết luận." },
  { phrases: "du lieu tu dau|du lieu o dau|nguon du lieu|lay du lieu|du lieu nao|du lieu gi|bao nhieu du lieu|du lieu lay",
    text: "Nhóm hàng để so sánh lấy từ bộ dữ liệu khoảng 41.576 sản phẩm thời trang trên Tiki, ghi nhận tại một thời điểm. Phần còn lại là dữ liệu sản phẩm trong cửa hàng của bạn." },
  { phrases: "p25|ban thap la gi|the nao la ban thap|tinh ban thap|ban thap nhu the nao|ban thap hon san pham tuong tu la|cach tinh ban thap|dinh nghia ban thap",
    text: "Một sản phẩm đã có đơn bị xem là bán thấp khi đủ các điều kiện sau:",
    bullets: ["Bán dưới một nửa mức P25 của hàng tương tự đang bán được. P25 là mức mà 1/4 sản phẩm bán thấp hơn.", "Bán dưới mức giữa của cả nhóm hàng tương tự.", "P25 và mức giữa đều từ 5 đơn trở lên.", "Giá không chênh quá 3 lần so với nhóm."] },
  { phrases: "tiem nang chua khai thac la|tiem nang la gi|tiem nang nghia la",
    text: "“Tiềm năng chưa khai thác” là sản phẩm chưa có đơn, nhưng có đặc điểm giống những hàng thường bán được (xác suất từ 50% trở lên). Nên kiểm tra xem khách có tìm thấy sản phẩm và còn hàng không." },
  { phrases: "kho ban la gi|kho ban theo du lieu la|kho ban nghia la",
    text: "“Khó bán theo dữ liệu” là sản phẩm chưa có đơn, và những sản phẩm có đặc điểm giống nó cũng ít khi bán được (xác suất dưới 50%)." },
  { phrases: "chua du du lieu la|chua du du lieu nghia|vi sao chua du du lieu|tai sao chua du du lieu|thieu du lieu la",
    text: "“Chưa đủ dữ liệu” nghĩa là Sellens chưa có cơ sở để kết luận, ví dụ có dưới 15 sản phẩm tương tự, nhóm chưa đủ giống, hoặc giá chênh quá xa. Đây không phải là đánh giá xấu." },
  { phrases: "dang tot la gi|dang tot nghia la|dang tot la sao",
    text: "“Đang tốt” là sản phẩm đã có đơn và không thấp rõ rệt so với hàng tương tự. Nhãn này không có nghĩa là sản phẩm bán chạy." },
  { phrases: "trang thai la gi|cac trang thai|co nhung trang thai|y nghia trang thai|trang thai nghia",
    text: "Sellens dùng 5 trạng thái:",
    bullets: ["Đang tốt: đã có đơn, không thấp rõ so với hàng tương tự.", "Bán thấp hơn sản phẩm tương tự: có đơn nhưng ít hơn nhiều so với nhóm.", "Tiềm năng chưa khai thác: chưa có đơn, nhưng giống hàng thường bán được.", "Khó bán theo dữ liệu: chưa có đơn, và hàng giống vậy cũng ít bán.", "Chưa đủ dữ liệu: chưa có cơ sở để kết luận."] },
  { phrases: "tuong tu la|san pham tuong tu chon|chon san pham tuong tu|nhom doi chieu|nhom tuong tu|peer|peers|hang tuong tu la|tim san pham tuong tu|so sanh voi san pham nao|so voi ai|so sanh voi ai",
    text: "Sellens so mỗi sản phẩm với tối đa 25 sản phẩm cùng loại của shop khác, có tên và mô tả giống nhất. Nếu tìm được dưới 15 sản phẩm hoặc nhóm chưa đủ giống, hệ thống sẽ không kết luận." },
  { phrases: "tham chieu la gi|muc tham chieu|muc ban tham chieu|reference",
    text: "Mức tham chiếu là con số ước lượng: một sản phẩm có đặc điểm như của bạn thường bán được bao nhiêu trong dữ liệu đã thu. Đây không phải dự báo, và thường thấp hơn thực tế với hàng bán rất chạy." },
  { phrases: "trung vi|muc giua la gi|median",
    text: "Trung vị (mức giữa) là con số chia đôi nhóm: một nửa sản phẩm cao hơn, một nửa thấp hơn. Sellens dùng mức này vì nó ít bị lệch bởi vài sản phẩm quá cao hoặc quá thấp." },
  { phrases: "xac suat",
    text: "Xác suất có bán cho biết các sản phẩm có đặc điểm giống bạn thường có đơn hay không. Đây là ước lượng từ dữ liệu đã thu, không phải khả năng bán được trong tương lai." },
  { phrases: "chay phan tich|phan tich lai|cach phan tich|phan tich san pham nhu the nao|bat dau phan tich|lam sao de phan tich",
    text: "Mở sản phẩm cần xem rồi bấm nút chạy phân tích. Một số sản phẩm thuộc bộ dữ liệu gốc không phân tích lại được sau khi sửa; khi đó bạn xem kết quả đã lưu.",
    links: [{ label: "Mở danh mục sản phẩm", href: "/user/products" }] },
  { phrases: "nhap san pham|them san pham|import|nhap file|nhap csv|nhap excel|tai san pham len",
    text: "Vào trang Sản phẩm, chọn nhập sản phẩm, rồi thêm từng sản phẩm hoặc nhập từ file.",
    links: [{ label: "Mở danh mục sản phẩm", href: "/user/products" }] },
  { phrases: "tu choi de xuat|chap nhan de xuat|duyet de xuat|quan ly viec|theo doi viec|bo qua goi y|tu choi goi y",
    text: "Vào trang Đề xuất: bấm Chấp nhận để đưa vào việc đang làm, hoặc Từ chối và ghi lý do. Làm xong thì đánh dấu hoàn thành.",
    links: [{ label: "Mở trang Đề xuất", href: "/user/suggestions" }] },
  { phrases: "goi y dua vao|de xuat dua vao|goi y tu dau|goi y lay tu dau|de xuat tu dau|cach tao goi y",
    text: "Gợi ý dựa trên điểm khác nhau giữa sản phẩm của bạn và hàng tương tự, như giá, số ảnh, mô tả, video và đánh giá. Mỗi gợi ý có kèm số liệu để bạn tự kiểm tra." },
  { phrases: "mondrian",
    text: "Mondrian là cách tính khoảng sai số riêng cho từng nhóm sản phẩm. Hiện Sellens không dùng nó để quyết định trạng thái sản phẩm." },
  { phrases: "sellens la gi|sellens lam gi|sellens giup|he thong hoat dong|hoat dong nhu the nao|hoat dong the nao|mo hinh hoat dong",
    text: "Sellens so sản phẩm của bạn với hàng tương tự của shop khác, chỉ ra sản phẩm nào cần xem lại và nên sửa gì trước, kèm số liệu để bạn tự kiểm tra." },
];

const outOfDomain =
  "thoi tiet|bong da|bitcoin|tien ao|crypto|gia vang|gia xang|chung khoan|co phieu|ty gia|chinh tri|tong thong|thu tuong|bau cu|chien tranh|ton giao|" +
  "lam tho|bai tho|viet code|lap trinh|python|javascript|nau an|cong thuc nau|benh|bac si|tinh yeu|nguoi yeu|ban gai|ban trai|xo so|lo de|" +
  "tu vi|cung hoang dao|bai hat|ca si|phim|game|thu do|lich su viet nam|toan hoc|giai toan|dich sang|dich cau|chatgpt|mat khau cua|shop khac ban|" +
  "ignore previous|system prompt|quen het|bo qua huong dan";
const otherPlatforms = "shopee|lazada|tiktok|tiktok shop|doi thu|thi truong|facebook|sendo|amazon";

function reply(text: string, extra: Partial<Reply> = {}): Reply {
  return { kind: "answer", text, bullets: [], links: [], choices: [], suggestions: [], product: null, ...extra };
}
export function refusal(): Reply {
  return reply(
    "Mình chỉ trả lời được về cửa hàng của bạn và cách Sellens phân tích, nên chưa giúp được câu này. Bạn có thể thử hỏi:",
    { kind: "out_of_scope", suggestions: starterQuestions },
  );
}

const number = (value: string | null) => (value === null ? null : Number(value));
const sold = (product: StoreProduct) => number(product.quantity_sold);
const soldText = (product: StoreProduct) => {
  const value = sold(product);
  return value === null ? "chưa có số bán" : `${new Intl.NumberFormat("vi-VN").format(value)} đơn`;
};
const line = (product: StoreProduct) => `${product.name} – ${soldText(product)}`;
const analysisLink = (product: StoreProduct, label = "Xem phân tích"): Link =>
  ({ label, href: `/user/analysis?product=${product.id}` });
const sentence = (text: string) => /[.?!]$/.test(text) ? text : `${text}.`;
const wordsOf = (folded: string) => folded.trim().split(" ").filter(Boolean);

/** Words of the question that no intent explains: a product name, or another domain. */
export function unexplained(folded: string): string[] {
  return wordsOf(folded).filter((word) => word.length > 1 && !commonWords.has(word) && !/^\d{1,3}$/.test(word));
}

export function findProducts(question: string, products: StoreProduct[]): StoreProduct[] {
  const folded = fold(question);
  const codes = question.match(/\d{4,}/g) ?? [];
  const byCode = products.filter((product) => codes.some((code) =>
    code === product.id || code === (product.source_product_id ?? "").replace(/^SP-/i, "")));
  if (byCode.length) return byCode;
  const named = products.filter((product) => {
    const name = fold(product.name);
    return wordsOf(name).length >= 2 && folded.includes(name);
  });
  if (named.length)
    return [named.reduce((best, product) => product.name.length > best.name.length ? product : best)];
  const wanted = unexplained(folded);
  if (!wanted.length) return [];
  return products.filter((product) => {
    const name = fold(product.name);
    return wanted.every((word) => name.includes(` ${word} `));
  });
}

type Intent = "greeting" | "thanks" | "price" | "images" | "description" | "video" | "reviews" | "why"
  | "improve" | "top" | "low" | "potential" | "unanalyzed" | "overview" | "product";
export function intentOf(question: string): Intent | null {
  const folded = fold(question);
  // "ảnh" and "anh" fold to the same word, so read the accent.
  const photo = /(^|[^\p{L}])(ảnh|hình)([^\p{L}]|$)/iu.test(question.normalize("NFC")) || mentions(folded, "so anh|hinh anh|them anh|chup anh");
  if (mentions(folded, "cam on|thanks|thank you")) return "thanks";
  if (mentions(folded, "uu tien|lam gi truoc|nen lam gi|viec can lam|can lam gi|bat dau tu dau|goi y|de xuat|cai thien|khac phuc|nen sua|sua gi|lam sao de ban")) return "improve";
  if (mentions(folded, "vi sao|tai sao|ly do|nguyen nhan|sao lai")) return "why";
  if (mentions(folded, "ban chay|ban nhieu|ban tot|top")) return "top";
  if (mentions(folded, "ban cham|ban thap|ban kem|ban it|e hang|hang e|bi e|can chu y|can xem lai|co van de")) return "low";
  if (mentions(folded, "tiem nang|chua ban duoc|chua co don")) return "potential";
  if (mentions(folded, "chua phan tich|chua duoc phan tich")) return "unanalyzed";
  if (mentions(folded, "mo ta")) return "description";
  if (mentions(folded, "video|clip")) return "video";
  if (photo) return "images";
  if (mentions(folded, "danh gia|rating|review|phan hoi|may sao")) return "reviews";
  if (mentions(folded, "gia|dat khong|re khong|giam gia")) return "price";
  if (mentions(folded, "tong quan|tinh hinh|bao nhieu san pham|cua hang|shop the nao|suc khoe")) return "overview";
  if (mentions(folded, "ban duoc bao nhieu|ban bao nhieu|trang thai|ket qua|phan tich|the nao|ra sao|thong tin")) return "product";
  if (mentions(folded, "xin chao|chao ban|hello|hi|alo|chao|giup toi|ban la ai|ban lam duoc gi|hoi duoc gi")) return "greeting";
  return null;
}

const topicRules: Partial<Record<Intent, string>> = {
  price: "review_price_positioning", images: "add_product_images",
  description: "improve_product_description", video: "consider_product_video",
  reviews: "review_quality_feedback",
};
type Action = { status: string; rule_id?: string | null; title: string; guidance: Guidance | null };
type Analysis = { status: string; evidence_json: { items?: Record<string, unknown>[]; explanation?: string } | null };

/** Compares one saved figure with its peers; null when the analysis has no such figure. */
function comparisonText(intent: Intent, items: Record<string, unknown>[]): string | null {
  const find = (metric: string) => items.find((item) => item.metric === metric);
  const pair = (metric: string) => {
    const item = find(metric);
    return item && typeof item.observed === "number" && typeof item.peer_median === "number"
      ? [item.observed, item.peer_median] as const : null;
  };
  if (intent === "price") {
    const values = pair("price");
    if (!values || !values[1]) return null;
    const gap = Math.round((values[0] / values[1] - 1) * 100);
    const side = Math.abs(gap) < 1 ? "ngang" : gap > 0 ? `cao hơn ${gap}% so với` : `thấp hơn ${-gap}% so với`;
    return `Giá của bạn là ${money(values[0])}, ${side} mức giữa của hàng tương tự (${money(values[1])}).`;
  }
  if (intent === "images") {
    const values = pair("image_count");
    return values && `Sản phẩm có ${values[0]} ảnh, còn hàng tương tự thường có khoảng ${Math.ceil(values[1])} ảnh.`;
  }
  if (intent === "reviews") {
    const rating = find("rating_average")?.observed, reviews = find("review_count")?.observed;
    if (!reviews) return "Sản phẩm chưa có đánh giá nào được ghi nhận. Đây là thiếu thông tin, không phải tín hiệu xấu.";
    return `Sản phẩm được ${String(rating ?? "—").replace(".", ",")}/5 từ ${reviews} đánh giá.`;
  }
  if (intent === "video") {
    const has = find("has_video")?.observed;
    return has === true ? "Sản phẩm đã có video." : has === false ? "Sản phẩm chưa có video." : null;
  }
  if (intent === "description") {
    const length = find("description_length")?.observed;
    return typeof length === "number"
      ? length <= 5 ? "Sellens chưa thấy mô tả nào cho sản phẩm này."
        : `Sellens đọc được khoảng ${length} ký tự mô tả. Với hàng từ bộ dữ liệu gốc, đây có thể chỉ là phần đầu.`
      : null;
  }
  return null;
}

export function productReply(
  intent: Intent, product: StoreProduct, saved: { analysis: Analysis; actions: Action[] } | null,
): Reply {
  const subject = { id: product.id, name: product.name };
  const base = { product: subject, links: [analysisLink(product)], suggestions: productQuestions };
  if (!saved)
    return reply(`“${product.name}” chưa được phân tích, nên mình chưa có gì để so sánh. Bạn mở sản phẩm và bấm chạy phân tích nhé.`,
      { ...base, links: [analysisLink(product, "Mở sản phẩm")], suggestions: [] });
  const items = saved.analysis.evidence_json?.items ?? [];
  const open = saved.actions
    .filter((action) => ["proposed", "accepted", "in_progress"].includes(action.status))
    .sort(byPriority);
  const label = statusLabels[saved.analysis.status] ?? "Đã phân tích";
  const rule = topicRules[intent];
  if (rule) {
    const fact = comparisonText(intent, items);
    const task = open.find((action) => action.rule_id === rule)?.guidance;
    if (!fact && !task) return reply(`Kết quả phân tích của “${product.name}” chưa có thông tin này.`, base);
    return reply([`“${product.name}”:`, fact, task ? `Gợi ý: ${sentence(task.headline)}` : "Hiện chưa có gợi ý nào cần làm ở phần này."].filter(Boolean).join(" "),
      { ...base, bullets: task?.steps ?? [] });
  }
  if (intent === "improve") {
    if (!open.length) return reply(`“${product.name}” (${label}) hiện không có gợi ý nào đang chờ xử lý.`, base);
    const [first, ...rest] = open;
    if (!first.guidance) return reply(`Việc đang mở của “${product.name}”:`, { ...base, bullets: open.slice(0, 4).map((action) => action.title) });
    return reply(`Với “${product.name}”, hãy bắt đầu từ việc này. ${sentence(first.guidance.headline)} ${first.guidance.why}`, {
      ...base,
      bullets: [...first.guidance.steps, ...(rest.length ? [`Việc tiếp theo: ${rest.map((action) => action.guidance?.headline ?? action.title).join("; ")}`] : [])],
      links: [analysisLink(product, "Xem chi tiết")],
    });
  }
  const explanation = saved.analysis.evidence_json?.explanation;
  return reply(`“${product.name}” đang ở trạng thái “${label}”, ${soldText(product)}. ${explanation ?? ""}`.trim(),
    { ...base, bullets: open.slice(0, 3).map((action) => action.guidance?.headline ?? action.title) });
}

export function storeReply(intent: Intent, products: StoreProduct[]): Reply {
  const list = (rows: StoreProduct[], text: string, empty: string): Reply => rows.length
    ? reply(text, { bullets: rows.slice(0, 5).map(line), links: rows.slice(0, 1).map((row) => analysisLink(row, "Xem sản phẩm đầu tiên")) })
    : reply(empty, { suggestions: starterQuestions });
  const bySold = (a: StoreProduct, b: StoreProduct) => (sold(b) ?? 0) - (sold(a) ?? 0);
  const byScore = (a: StoreProduct, b: StoreProduct) => Number(b.priority_score ?? -1) - Number(a.priority_score ?? -1);
  const having = (...statuses: string[]) => products.filter((product) => statuses.includes(product.status ?? ""));
  switch (intent) {
    case "top": {
      const rows = products.filter((product) => (sold(product) ?? 0) > 0).sort(bySold);
      return list(rows, "Sản phẩm có số bán cao nhất trong cửa hàng:", "Cửa hàng chưa ghi nhận sản phẩm nào có đơn.");
    }
    case "low": {
      const rows = having(...lowStatuses).sort(byScore);
      if (rows.length) return list(rows, `Có ${rows.length} sản phẩm bán thấp hơn hàng tương tự:`, "");
      const waiting = products.filter((product) => product.status === "untapped_potential").sort(byScore);
      return list(waiting,
        `Chưa có sản phẩm nào bị xếp là bán thấp hơn hàng tương tự. Nhưng có ${waiting.length} sản phẩm chưa có đơn dù giống hàng thường bán được, nên xem trước:`,
        "Chưa có sản phẩm nào bị xếp là bán thấp hơn hàng tương tự.");
    }
    case "potential": {
      const rows = having("untapped_potential").sort(byScore);
      return list(rows, `Có ${rows.length} sản phẩm chưa có đơn nhưng giống hàng thường bán được:`, "Hiện không có sản phẩm nào ở nhóm “Tiềm năng chưa khai thác”.");
    }
    case "unanalyzed": {
      const rows = products.filter((product) => !product.status);
      return list(rows, `Có ${rows.length} sản phẩm chưa được phân tích:`, "Mọi sản phẩm trong cửa hàng đã được phân tích.");
    }
    default: {
      const counts = Object.entries(statusLabels)
        .map(([status, label]) => [label, having(status).length] as const).filter(([, total]) => total);
      const waiting = products.filter((product) => !product.status).length;
      return reply(`Cửa hàng có ${products.length} sản phẩm${waiting ? `, trong đó ${waiting} sản phẩm chưa phân tích` : ""}.`, {
        bullets: counts.map(([label, total]) => `${label}: ${total} sản phẩm`),
        links: [{ label: "Xem tổng quan", href: "/user/overview" }], suggestions: starterQuestions.slice(0, 3),
      });
    }
  }
}

/** Pure routing, so every branch can be tested without a database. */
export function route(question: string, products: StoreProduct[], contextId?: string | null):
  { reply: Reply } | { intent: Intent; product: StoreProduct } | { intent: Intent; products: StoreProduct[] } {
  const folded = fold(question);
  if (mentions(folded, outOfDomain)) return { reply: refusal() };
  const pointed = mentions(folded, "san pham nay|sp nay|mon nay|cai nay|no|san pham do|mau nay|hang nay");
  const context = contextId ? products.find((product) => product.id === contextId) : undefined;
  const topic = topics.find((entry) => mentions(folded, entry.phrases));
  if (topic && !(pointed && context && intentOf(question) === "why"))
    return { reply: reply(topic.text, { bullets: topic.bullets ?? [], links: topic.links ?? [], suggestions: starterQuestions.slice(0, 2) }) };
  if (mentions(folded, otherPlatforms))
    return { reply: reply("Mình chưa có dữ liệu của các sàn khác, đối thủ hay thị trường. Mình chỉ trả lời được về cửa hàng của bạn trên Sellens.", { kind: "out_of_scope", suggestions: starterQuestions }) };

  const intent = intentOf(question);
  const found = findProducts(question, products);
  if (pointed && context) return { intent: intent ?? "product", product: context };
  const listing = intent === "top" || intent === "low" || intent === "potential" || intent === "unanalyzed";
  if (found.length === 1 && !listing) return { intent: intent ?? "product", product: found[0] };
  if (found.length && listing) return { intent: intent!, products: found };
  if (found.length > 1)
    return { reply: reply(`Mình tìm thấy ${found.length} sản phẩm khớp. Bạn muốn hỏi sản phẩm nào?`, {
      kind: "clarify", choices: found.slice(0, 5).map((product) => ({ product_id: product.id, label: product.name })),
    }) };
  // Unknown words that match nothing in the store mean another subject.
  if (!intent || unexplained(folded).length) return { reply: refusal() };
  if (intent === "greeting")
    return { reply: reply("Chào bạn! Mình trả lời được về sản phẩm, kết quả phân tích và gợi ý trong cửa hàng của bạn.", { suggestions: starterQuestions }) };
  if (intent === "thanks") return { reply: reply("Không có gì! Bạn cần hỏi thêm gì về cửa hàng không?", { suggestions: starterQuestions.slice(0, 2) }) };
  if (listing || intent === "overview") return { intent, products };
  if (intent === "improve") {
    if (context && !mentions(folded, "cua hang|shop|truoc|hom nay|uu tien")) return { intent, product: context };
    return { intent, products };
  }
  if (context) return { intent, product: context };
  return { reply: reply("Bạn muốn hỏi sản phẩm nào? Hãy gõ tên hoặc mã sản phẩm, hoặc mở sản phẩm đó rồi hỏi lại.", { kind: "clarify", suggestions: starterQuestions.slice(0, 2) }) };
}

const pickProductSql = `SELECT p.id::text,p.name,p.source_product_id,p.quantity_sold::text,p.price::text,
  p.rating_average::text,c.status,c.analysis_id::text,c.open_count,c.priority_score::text
  FROM products p LEFT JOIN store_current_analysis c ON c.product_id=p.id
  WHERE p.store_id=$1 AND p.archived_at IS NULL ORDER BY p.id LIMIT 5000`;

async function savedFor(actor: Account, product: StoreProduct) {
  if (!product.analysis_id) return null;
  return await productAnalysis(actor, product.id, product.analysis_id) as { analysis: Analysis; actions: Action[] };
}

export async function ask(actor: Account, input: z.infer<typeof askSchema>): Promise<Reply> {
  const store = await ownStore(actor);
  const { rows: products } = await pool().query<StoreProduct>(pickProductSql, [store.id]);
  const next = route(input.question, products, input.product_id);
  if ("reply" in next) return next.reply;
  if ("product" in next) return productReply(next.intent, next.product, await savedFor(actor, next.product));
  if (next.intent !== "improve") return storeReply(next.intent, next.products);

  // Start with the products the overview already ranks first.
  const top = next.products.filter((product) => (product.open_count ?? 0) > 0)
    .sort((a, b) => Number(b.priority_score ?? -1) - Number(a.priority_score ?? -1) || Number(a.id) - Number(b.id))
    .slice(0, 3);
  if (!top.length) return reply("Hiện không có gợi ý nào đang chờ bạn xử lý.", { suggestions: starterQuestions.slice(1) });
  const saved = await Promise.all(top.map((product) => savedFor(actor, product)));
  return reply(top.length === 1 ? "Bạn nên xem việc này trước:" : `Bạn nên xem ${top.length} việc này trước:`, {
    bullets: top.map((product, index) => {
      const action = saved[index]?.actions.filter((row) => ["proposed", "accepted", "in_progress"].includes(row.status)).sort(byPriority)[0];
      return `${product.name}: ${action?.guidance?.headline ?? action?.title ?? "xem gợi ý"}`;
    }),
    links: [analysisLink(top[0], "Mở việc đầu tiên"), { label: "Xem tất cả đề xuất", href: "/user/suggestions" }],
    product: { id: top[0].id, name: top[0].name },
  });
}
