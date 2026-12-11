/**
 * Turns a saved ML suggestion into a plain-language task for the seller.
 *
 * Saved suggestions are immutable and their wording comes from the scoring run,
 * so the readable version is derived on read. It applies to every stored
 * analysis without re-scoring, and it only restates figures saved with that
 * analysis: nothing here predicts sales or claims a cause.
 */

type Row = Record<string, unknown>;

/** The part of an analysis a task is written from. */
export type GuidanceContext = {
  status?: string | null;
  product_type?: string | null;
  name?: string | null;
  items?: unknown;
  comparison?: unknown;
};

export type GuidancePriority = "now" | "next" | "later" | "reference";
export type Guidance = {
  headline: string;
  why: string;
  priority: GuidancePriority;
  priority_label: string;
  priority_reason: string;
  effort: string;
  steps: string[];
  template: string | null;
  done_when: string;
  note: string;
};

export const priorityLabels: Record<GuidancePriority, string> = {
  now: "Làm trước",
  next: "Nên làm",
  later: "Làm thêm",
  reference: "Tham khảo",
};
const priorityOrder: GuidancePriority[] = ["now", "next", "later", "reference"];

type Family = { shots: string[]; fields: string[]; scenes: string[]; proof: string };
const families: Record<string, Family> = {
  shoes: {
    shots: [
      "Ảnh mang trên chân, chụp ngang để thấy dáng giày",
      "Ảnh đế giày, thấy rõ rãnh chống trượt",
      "Ảnh gót và mũi giày, ghi chiều cao đế (cm)",
      "Ảnh cận chất liệu và mặt lót bên trong",
      "Ảnh bảng size kèm chiều dài bàn chân (cm)",
    ],
    fields: ["Chất liệu thân giày", "Chất liệu đế và chiều cao đế (cm)", "Bảng size (size – chiều dài chân)", "Form giày: ôm hay rộng, có nên tăng size", "Đổi size: thời hạn và điều kiện"],
    scenes: ["Đi vài bước để thấy dáng giày", "Bẻ cong đế để thấy độ mềm", "Quay cận chất liệu và mặt trong"],
    proof: "chất liệu, độ êm của đế, chính sách đổi size",
  },
  bag: {
    shots: [
      "Ảnh đeo trên người để thấy kích thước thật",
      "Ảnh mở túi, thấy rõ các ngăn bên trong",
      "Ảnh cận khóa kéo, quai và đường may",
      "Ảnh ghi kích thước dài – rộng – cao (cm)",
      "Ảnh xếp đồ thật vào túi (điện thoại, ví, sách…)",
    ],
    fields: ["Kích thước dài – rộng – cao (cm)", "Chất liệu và khả năng chống nước", "Số ngăn và đựng vừa món gì", "Chiều dài quai, có chỉnh được không", "Bảo hành khóa và đường may"],
    scenes: ["Đeo túi lên người và xoay một vòng", "Mở túi, lần lượt bỏ đồ vào các ngăn", "Kéo khóa và quay cận đường may"],
    proof: "chất liệu, số ngăn, thời gian bảo hành",
  },
  suitcase: {
    shots: ["Ảnh vali cạnh người để thấy kích cỡ", "Ảnh mở vali, thấy các ngăn bên trong", "Ảnh cận bánh xe và tay kéo", "Ảnh cận khóa số", "Ảnh ghi kích thước (cm) và cân nặng (kg)"],
    fields: ["Kích thước (cm) và số inch", "Cân nặng và sức chứa", "Chất liệu vỏ", "Loại khóa và bánh xe", "Thời gian bảo hành"],
    scenes: ["Kéo vali đi và xoay bánh xe", "Mở vali và xếp đồ vào", "Khóa vali và quay cận vỏ"],
    proof: "chất liệu vỏ, bánh xe, thời gian bảo hành",
  },
  wallet: {
    shots: ["Ảnh ví cầm trên tay để thấy kích thước", "Ảnh mở ví, thấy các ngăn thẻ và tiền", "Ảnh bỏ thẻ, tiền thật vào ví", "Ảnh cận chất da và đường may", "Ảnh ghi kích thước (cm)"],
    fields: ["Kích thước khi gập và khi mở (cm)", "Chất liệu (da thật, da PU…)", "Số ngăn thẻ, ngăn tiền", "Có hộp quà hay khắc tên không", "Bảo hành và đổi trả"],
    scenes: ["Mở ví và chỉ từng ngăn", "Bỏ thẻ và tiền vào ví", "Quay cận bề mặt da và đường may"],
    proof: "chất liệu da, số ngăn, hộp quà kèm theo",
  },
  headwear: {
    shots: ["Ảnh đội trên đầu, chụp thẳng", "Ảnh đội trên đầu, chụp nghiêng", "Ảnh mặt trong và khóa chỉnh cỡ", "Ảnh cận chất vải và hình thêu", "Ảnh tất cả màu đang bán"],
    fields: ["Chất liệu", "Vòng đầu phù hợp (cm), có chỉnh được không", "Các màu đang bán", "Cách giặt và bảo quản", "Đổi trả"],
    scenes: ["Đội mũ và xoay đầu hai bên", "Chỉnh khóa phía sau", "Quay cận chất vải"],
    proof: "chất vải, khả năng chỉnh cỡ, số màu",
  },
  eyewear: {
    shots: ["Ảnh đeo trên mặt, chụp thẳng", "Ảnh đeo trên mặt, chụp nghiêng", "Ảnh cận tròng kính", "Ảnh bản lề và càng kính", "Ảnh ghi kích thước gọng (mm) và phụ kiện kèm"],
    fields: ["Chất liệu gọng và tròng", "Kích thước gọng (mm), hợp khuôn mặt nào", "Tính năng tròng (chống tia UV, phân cực…) nếu có", "Phụ kiện kèm theo", "Bảo hành"],
    scenes: ["Đeo kính và xoay mặt hai bên", "Gập, mở càng kính", "Quay cận tròng kính"],
    proof: "chất liệu tròng, tính năng chống tia UV, bảo hành",
  },
  belt: {
    shots: ["Ảnh đeo cùng trang phục", "Ảnh cận đầu khóa hoặc nút thắt", "Ảnh cận chất liệu", "Ảnh ghi chiều dài và bản rộng (cm)", "Ảnh hộp đựng nếu bán làm quà"],
    fields: ["Chất liệu", "Chiều dài và bản rộng (cm)", "Cách chỉnh hoặc cắt cho vừa", "Có hộp quà không", "Bảo hành và đổi trả"],
    scenes: ["Đeo thử và cài khóa", "Quay cận chất liệu", "Mở hộp sản phẩm"],
    proof: "chất liệu, đầu khóa, hộp quà kèm theo",
  },
  textile: {
    shots: ["Ảnh đang dùng trên người", "Ảnh cận chất vải", "Ảnh trải phẳng, ghi kích thước", "Ảnh tất cả màu đang bán", "Ảnh số lượng trong một gói"],
    fields: ["Chất liệu và độ dày", "Kích thước hoặc size", "Số lượng trong một gói", "Các màu đang bán", "Cách giặt và bảo quản"],
    scenes: ["Dùng thử trên người", "Kéo giãn để thấy độ co giãn", "Quay cận chất vải"],
    proof: "chất vải, độ co giãn, số lượng mỗi gói",
  },
  jewelry: {
    shots: ["Ảnh đeo trên người", "Ảnh cận mặt trước", "Ảnh cận khóa cài và mặt sau", "Ảnh ghi kích thước", "Ảnh hộp đựng"],
    fields: ["Chất liệu, có dễ gây dị ứng không", "Kích thước, có chỉnh được không", "Cách giữ không bị xỉn màu", "Hộp quà kèm theo", "Bảo hành và đổi trả"],
    scenes: ["Đeo thử và xoay dưới ánh sáng", "Đóng, mở khóa cài", "Quay cận chi tiết"],
    proof: "chất liệu, độ bền màu, bảo hành",
  },
  other: {
    shots: ["Ảnh chính nền sáng, thấy trọn sản phẩm", "Ảnh sản phẩm đang được dùng", "Ảnh cận chất liệu", "Ảnh ghi kích thước", "Ảnh trọn bộ khi giao đến tay khách"],
    fields: ["Chất liệu", "Kích thước", "Dùng cho việc gì, hợp với ai", "Một gói gồm những gì", "Đổi trả và bảo hành"],
    scenes: ["Cho thấy sản phẩm đang được dùng", "Quay cận chất liệu", "Mở gói, cho thấy đủ món bên trong"],
    proof: "chất liệu, công dụng, chính sách đổi trả",
  },
};

function family(productType: string): Family {
  const type = productType.toLowerCase();
  const has = (...words: string[]) => words.some((word) => type.includes(word));
  // Accessories first: "phụ kiện vệ sinh giày" is not a shoe.
  if (has("phụ kiện", "áp tròng", "hình xăm")) return families.other;
  if (has("giày", "dép", "sandal", "boots")) return families.shoes;
  if (has("túi", "balo")) return families.bag;
  if (has("vali")) return families.suitcase;
  if (has("ví")) return families.wallet;
  if (has("mũ", "nón")) return families.headwear;
  if (has("kính")) return families.eyewear;
  if (has("thắt lưng", "cà vạt")) return families.belt;
  if (has("tất", "vớ", "găng", "khăn", "khẩu trang")) return families.textile;
  if (has("trang sức", "đồng hồ")) return families.jewelry;
  return families.other;
}

/** Words a shopper would type for this type; empty when the type is too broad to say. */
export function searchTerms(productType: string): string[] {
  const type = productType.toLowerCase();
  if (!type || /phụ kiện|khác|out_of_scope|ambiguous|unknown/.test(type)) return [];
  const alternatives: Record<string, string[]> = {
    "mũ nón": ["mũ", "nón"], "tất vớ": ["tất", "vớ"], "gọng kính": ["gọng kính", "kính"],
    "kính mắt": ["kính"], "túi laptop công sở": ["laptop", "túi công sở"],
    "túi ví nữ": ["túi", "ví"], "khăn thời trang": ["khăn"], "túi bao tử": ["bao tử", "đeo bụng"],
    "thắt lưng": ["thắt lưng", "dây nịt"],
  };
  if (alternatives[type]) return alternatives[type];
  if (type.startsWith("boots")) return ["boot", "bốt"];
  return [type.replace(/ (nam|nữ|unisex)$/, "")];
}

const record = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
const count = (value: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value);
export const money = (value: number) => `${count(value)}đ`;
const percent = (value: number) => `${Math.round(value * 100)}%`;

function finding(context: GuidanceContext, metric: string): Row {
  const items = Array.isArray(context.items) ? context.items : [];
  return record(items.find((item) => record(item).metric === metric));
}

/**
 * Selling at least as much as its peers. The stored "performing_well" status
 * alone is not enough: the earlier rule gave it to any product with one sale.
 */
function sellsWell(context: GuidanceContext, sold: number | null): boolean {
  if (context.status !== "performing_well" || !sold) return false;
  const peers = num(record(context.comparison).peer_median_quantity_sold);
  return peers === null || sold >= peers;
}

const HYPOTHESIS = "Đây là gợi ý để bạn kiểm tra, không bảo đảm lượt bán sẽ tăng.";
const WEAK_LINK = "Trong dữ liệu hiện có, yếu tố này chưa cho thấy liên hệ rõ với lượt bán. Hãy xem đây là việc hoàn thiện tin đăng.";

type Draft = Omit<Guidance, "priority_label">;

function priceTask(context: GuidanceContext, well: boolean, zero: boolean, kind: Family): Draft | null {
  const item = finding(context, "price");
  const price = num(item.observed), peer = num(item.peer_median);
  if (price === null || !peer || price <= peer) return null;
  const premium = price / peer - 1;
  const gap = percent(premium);
  const why = `Bạn đang bán ${money(price)}. Giá ở mức giữa của nhóm hàng tương tự là ${money(peer)}, tức bạn cao hơn ${gap}.`;
  if (well)
    return {
      headline: `Giá cao hơn hàng tương tự ${gap}, nhưng vẫn bán được: chưa cần giảm`,
      why: `${why} Dù vậy, lượt bán của bạn không thua nhóm này.`,
      priority: "reference",
      priority_reason: "Sản phẩm đang bán ổn, giảm giá lúc này có thể chỉ làm mất lãi.",
      effort: "Khoảng 5 phút",
      steps: [
        "Giữ nguyên giá.",
        `Ghi rõ lý do đáng tiền ngay đầu mô tả: ${kind.proof}.`,
        "Chỉ xem lại giá nếu lượt bán chậm dần trong vài tuần tới.",
      ],
      template: null,
      done_when: "Đầu mô tả có ít nhất 2 lý do khiến sản phẩm đáng giá hơn.",
      note: HYPOTHESIS,
    };
  if (price > peer * 3)
    return {
      headline: `Kiểm tra lại giá: đang gấp ${(price / peer).toFixed(1).replace(".", ",")} lần hàng tương tự`,
      why: `${why} Chênh nhiều như vậy thường do nhập nhầm giá, bán theo bộ, hoặc khác phân khúc.`,
      priority: "next",
      priority_reason: "Cần chắc giá đúng trước khi sửa những thứ khác.",
      effort: "Khoảng 5 phút",
      steps: [
        "Kiểm tra giá có bị thừa số 0, hoặc là giá của cả bộ không.",
        "Nếu bán theo bộ: ghi rõ số lượng trong tên, ví dụ “Combo 3”.",
        "Nếu là hàng cao cấp: giữ giá, và ghi rõ " + kind.proof + " ngay đầu mô tả.",
      ],
      template: null,
      done_when: "Giá đã được xác nhận là đúng, và tên sản phẩm ghi rõ số lượng nếu bán theo bộ.",
      note: "Nhóm so sánh có thể khác phân khúc với bạn, nên đừng giảm giá chỉ vì con số này.",
    };
  const unit = price >= 20000 ? 1000 : 100;
  const trial = Math.floor(Math.max(price * 0.9, peer * 1.15) / unit) * unit;
  const step = trial < price && trial > 0
    ? `Nếu vẫn còn lãi: thử bán ${money(trial)} (giảm ${money(price - trial)}) trong 2 tuần, rồi so số đơn với 2 tuần trước.`
    : "Nếu vẫn còn lãi: thử giảm nhẹ trong 2 tuần, rồi so số đơn với 2 tuần trước.";
  return {
    headline: `Xem lại giá: đang cao hơn hàng tương tự ${gap}`,
    why,
    priority: "next",
    priority_reason: zero
      ? "Sản phẩm chưa có đơn và giá đang cao hơn nhóm tương tự."
      : "Giá là yếu tố có liên hệ rõ nhất với lượt bán trong dữ liệu hiện có.",
    effort: "Khoảng 10 phút",
    steps: [
      `Tính giá thấp nhất mà bạn vẫn có lãi (giá vốn + phí sàn + đóng gói).`,
      step,
      `Nếu không muốn giảm: ghi rõ vì sao đáng tiền ngay đầu mô tả (${kind.proof}).`,
    ],
    template: null,
    done_when: "Bạn đã chọn một trong hai: thử giá mới, hoặc giữ giá và nêu rõ điểm khác biệt.",
    note: `Nên kiểm tra chất liệu và thương hiệu có thật sự tương đương không. ${HYPOTHESIS}`,
  };
}

function imageTask(context: GuidanceContext, well: boolean, kind: Family): Draft | null {
  const item = finding(context, "image_count");
  const images = num(item.observed), peer = num(item.peer_median);
  if (images === null || peer === null || images >= peer) return null;
  const target = Math.ceil(peer);
  const missing = Math.min(target - images, kind.shots.length);
  const basic = images <= 1 && !well;
  return {
    headline: `Thêm ${missing} ảnh để khách xem rõ sản phẩm hơn`,
    why: `Bạn có ${count(images)} ảnh, còn hàng tương tự thường có khoảng ${count(target)} ảnh.`,
    priority: basic ? "next" : "later",
    priority_reason: basic
      ? "Tin đăng gần như chưa có ảnh để khách xem."
      : "Nên làm sau khi đã xử lý giá và khả năng tìm thấy sản phẩm.",
    effort: "Khoảng 30 phút",
    steps: kind.shots.slice(0, missing),
    template: null,
    done_when: `Tin đăng có ít nhất ${count(images + missing)} ảnh, không trùng góc chụp.`,
    note: `Ảnh nào đã có thì bỏ qua. ${WEAK_LINK}`,
  };
}

function descriptionTask(context: GuidanceContext, well: boolean, kind: Family): Draft {
  const length = num(finding(context, "description_length").observed);
  const empty = length !== null && length <= 5;
  return {
    headline: empty ? "Viết mô tả: tin đăng đang để trống" : "Viết thêm mô tả: khách còn thiếu thông tin",
    why: empty
      ? "Sellens chưa thấy mô tả nào cho sản phẩm này."
      : length !== null
        ? `Phần mô tả Sellens đọc được chỉ khoảng ${count(length)} ký tự, ngắn hơn hàng tương tự.`
        : "Mô tả của bạn ngắn hơn hàng tương tự.",
    priority: empty && !well ? "next" : "later",
    priority_reason: empty
      ? "Khách không có thông tin để quyết định mua."
      : "Nên làm sau khi đã xử lý giá và khả năng tìm thấy sản phẩm.",
    effort: "Khoảng 15 phút",
    steps: [
      "Sao chép mẫu bên dưới và điền thông tin của bạn.",
      "Thêm 2–3 câu trả lời cho câu hỏi khách hay nhắn.",
      "Dán vào phần mô tả trên sàn.",
    ],
    template: [context.name || "Tên sản phẩm", ...kind.fields.map((field) => `• ${field}: …`)].join("\n"),
    done_when: `Mô tả trả lời đủ ${kind.fields.length} ý trong mẫu.`,
    note: `Nếu trên sàn đã có mô tả đầy đủ, hãy bỏ qua: Sellens có thể chỉ đọc được phần đầu. ${WEAK_LINK}`,
  };
}

function videoTask(context: GuidanceContext, kind: Family): Draft {
  const item = finding(context, "has_video");
  const share = num(item.good_peer_share), known = num(item.good_peer_video_known_count);
  const evidence = share !== null && known
    ? `Trong ${count(known)} sản phẩm tương tự bán chạy, ${count(Math.round(share * known))} sản phẩm có video. Sản phẩm của bạn chưa có.`
    : "Nhiều sản phẩm tương tự bán chạy có video, sản phẩm của bạn chưa có.";
  return {
    headline: "Quay một video ngắn 15–30 giây",
    why: evidence,
    priority: "later",
    priority_reason: "Tốn công hơn các việc khác, nên làm khi có thời gian.",
    effort: "Khoảng 1 giờ",
    steps: kind.scenes.map((scene, index) => `Cảnh ${index + 1}: ${scene.charAt(0).toLowerCase()}${scene.slice(1)}.`),
    template: null,
    done_when: "Tin đăng có một video, 3 giây đầu thấy rõ sản phẩm.",
    note: `Quay bằng điện thoại, gần cửa sổ là đủ. ${HYPOTHESIS}`,
  };
}

function reviewTask(context: GuidanceContext): Draft {
  const rating = num(finding(context, "rating_average").observed);
  const reviews = num(finding(context, "review_count").observed);
  const score = rating === null ? "thấp" : `${rating.toFixed(1).replace(".", ",")}/5`;
  return {
    headline: `Tìm điều khách hay chê: điểm đánh giá đang là ${score}`,
    why: `Sản phẩm được ${score}${reviews === null ? "" : ` từ ${count(reviews)} đánh giá`}.`,
    priority: "now",
    priority_reason: "Nên biết khách chê gì trước khi sửa giá hay ảnh.",
    effort: "Khoảng 20 phút",
    steps: [
      "Đọc các đánh giá 1–3 sao gần nhất.",
      "Đếm xem lỗi nào lặp lại nhiều nhất: sai size, khác ảnh, chất liệu, hay giao hàng.",
      "Khác ảnh hoặc sai size: sửa ảnh và bảng size. Lỗi chất lượng: làm việc với nơi cung cấp trước khi bán tiếp.",
      "Trả lời lịch sự các đánh giá thấp gần đây.",
    ],
    template: "Cảm ơn bạn đã góp ý. Shop xin lỗi vì … chưa như mong đợi. Shop đã … và sẵn sàng hỗ trợ bạn …",
    done_when: "Bạn gọi được tên một lỗi lặp lại nhiều nhất và đã xử lý nó.",
    note: HYPOTHESIS,
  };
}

function visibilityTask(context: GuidanceContext): Draft {
  const name = (context.name ?? "").trim();
  const terms = searchTerms(context.product_type ?? "");
  const lower = name.toLowerCase().normalize("NFC");
  const reviews = num(finding(context, "review_count").observed) ?? 0;
  const steps: string[] = [];
  if (reviews > 0)
    steps.push(`Kiểm tra số đã bán: Sellens ghi 0 đơn nhưng có ${count(reviews)} đánh giá, có thể số bán bị nhập thiếu.`);
  if (name && terms.length && !terms.some((term) => lower.includes(term)))
    steps.push(`Tên chưa có từ “${terms[0]}”. Nếu đúng loại này, hãy thêm vào đầu tên vì khách thường tìm bằng từ đó.`);
  else if (name && Array.from(name).length < 40)
    steps.push(`Tên chỉ có ${Array.from(name).length} ký tự. Thêm chất liệu, đối tượng hoặc công dụng để khách dễ tìm.`);
  else if (Array.from(name).length > 120)
    steps.push("Tên khá dài. Đưa loại sản phẩm và điểm nổi bật lên đầu, bỏ từ lặp.");
  steps.push(
    terms.length
      ? `Tìm “${terms[0]}” kèm đặc điểm chính trên sàn, xem sản phẩm của bạn có hiện ra không.`
      : "Tìm tên sản phẩm trên sàn, xem sản phẩm của bạn có hiện ra không.",
    "Kiểm tra sản phẩm còn hàng, không bị ẩn, và chọn được màu/size.",
  );
  return {
    headline: "Chưa có đơn: kiểm tra xem khách có tìm thấy sản phẩm không",
    why: "Sản phẩm có đặc điểm giống những hàng thường bán được, nhưng chưa ghi nhận đơn nào.",
    priority: "now",
    priority_reason: "Nếu khách không tìm thấy hoặc đã hết hàng thì sửa giá hay ảnh cũng chưa có tác dụng.",
    effort: "Khoảng 10 phút",
    steps,
    template: null,
    done_when: "Bạn tìm thấy sản phẩm trên sàn và đặt thử được đến bước chọn màu/size.",
    note: HYPOTHESIS,
  };
}

/** Null for manual work and for any rule without a readable version. */
export function guidanceFor(
  action: { origin?: unknown; rule_id?: unknown }, context: GuidanceContext,
): Guidance | null {
  if (action.origin !== "ml_rule") return null;
  const kind = family(context.product_type ?? "");
  const sold = num(finding(context, "quantity_sold").observed);
  const well = sellsWell(context, sold);
  let draft: Draft | null = null;
  switch (action.rule_id) {
    case "review_price_positioning": draft = priceTask(context, well, sold === 0, kind); break;
    case "add_product_images": draft = imageTask(context, well, kind); break;
    case "improve_product_description": draft = descriptionTask(context, well, kind); break;
    case "consider_product_video": draft = videoTask(context, kind); break;
    case "review_quality_feedback": draft = reviewTask(context); break;
    case "review_visibility_and_stock": draft = visibilityTask(context); break;
  }
  if (!draft) return null;
  return {
    ...draft,
    priority_label: priorityLabels[draft.priority],
  };
}

export function byPriority(a: { guidance: Guidance | null }, b: { guidance: Guidance | null }) {
  // Manual work has no guidance; it sits beside "next".
  const rank = (row: { guidance: Guidance | null }) =>
    row.guidance ? priorityOrder.indexOf(row.guidance.priority) : 1;
  return rank(a) - rank(b);
}

export function analysisContext(analysis: Row): GuidanceContext {
  const input = record(analysis.input_snapshot_json);
  const name = [input.product_name, input.name, record(analysis.product).name]
    .find((value) => typeof value === "string");
  return {
    status: analysis.status as string,
    product_type: analysis.product_type as string | null,
    name: name as string | undefined,
    items: record(analysis.evidence_json).items,
    comparison: analysis.comparison_json,
  };
}

/** The same context read in SQL, for lists. Expects aliases a (analysis) and p (product). */
export const guidanceContextSql = `jsonb_build_object('status',a.status,'product_type',a.product_type,
  'name',coalesce(a.input_snapshot_json->>'product_name',a.input_snapshot_json->>'name',p.name),
  'items',a.evidence_json->'items',
  'comparison',jsonb_build_object('peer_median_quantity_sold',a.comparison_json->'peer_median_quantity_sold'))`;

/** Replaces the raw context a list query selected with the readable task. */
export function withGuidance<T extends Row>(row: T) {
  const { guidance_context, ...rest } = row;
  return { ...rest, guidance: guidanceFor(row, record(guidance_context) as GuidanceContext) };
}
