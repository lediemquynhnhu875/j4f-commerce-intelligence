<div align="center">

<img src="docs/assets/readme/banner.svg" alt="Sellens - J4F Commerce Intelligence" width="100%">

<br><br>

<a href="https://j4f-commerce-intelligence.vercel.app/"><img src="https://img.shields.io/badge/LIVE_DEMO-SELLENS_WEB_APP-734eb1?style=for-the-badge&logo=vercel&logoColor=white&labelColor=2e234d" alt="Sellens Web App trên Vercel"></a>

<p>🌐 <b>Ứng dụng trực tuyến:</b> <a href="https://j4f-commerce-intelligence.vercel.app/">https://j4f-commerce-intelligence.vercel.app/</a></p>

<br>

<img src="https://img.shields.io/badge/NEXT.JS-16-2e234d?style=for-the-badge&logo=nextdotjs&logoColor=white&labelColor=2e234d" alt="Next.js 16">
<img src="https://img.shields.io/badge/FRONTEND-REACT_19-a33f84?style=for-the-badge&logo=react&logoColor=white&labelColor=2e234d" alt="React 19">
<img src="https://img.shields.io/badge/BACKEND-TYPESCRIPT-734eb1?style=for-the-badge&logo=typescript&logoColor=white&labelColor=2e234d" alt="TypeScript backend">
<img src="https://img.shields.io/badge/POSTGRESQL-NEON-5367bd?style=for-the-badge&logo=postgresql&logoColor=white&labelColor=2e234d" alt="PostgreSQL on Neon">

<img src="https://img.shields.io/badge/PYTHON-3.11+-2e234d?style=for-the-badge&logo=python&logoColor=white&labelColor=2e234d" alt="Python 3.11+">
<img src="https://img.shields.io/badge/FASTAPI-MODEL_SERVING-a33f84?style=for-the-badge&logo=fastapi&logoColor=white&labelColor=2e234d" alt="FastAPI model serving">
<img src="https://img.shields.io/badge/SCIKIT--LEARN-GRADIENT_BOOSTING-604681?style=for-the-badge&logo=scikitlearn&logoColor=white&labelColor=2e234d" alt="scikit-learn">

<img src="https://img.shields.io/badge/INTERVAL-MONDRIAN_CONFORMAL-734eb1?style=for-the-badge&labelColor=2e234d" alt="Mondrian conformal lower bound">
<img src="https://img.shields.io/badge/DATASET-TIKI_FASHION_SNAPSHOT-5367bd?style=for-the-badge&labelColor=2e234d" alt="Tiki fashion snapshot">

</div>

---

## ✦ Nhóm thực hiện

| Vai trò | Thành viên | Phụ trách |
| --- | --- | --- |
| **Product · QA · Demo** | Trần Thị Hoàng Nhung | Sản phẩm, kiểm thử, đánh giá thủ công, báo cáo và demo |
| **Data Science · ML** | Lê Diễm Quỳnh Như | Taxonomy, nhóm đối chiếu, mô hình mức bán tham chiếu, trạng thái |
| **Data · Backend** | Từ Lý Mai | Làm sạch dữ liệu, PostgreSQL/Neon, web API, tích hợp FastAPI |
| **Frontend · UX** | Nguyễn Hữu Huy | Giao diện Next.js, trải nghiệm User và Admin |

> Mỗi phần có một người phụ trách và một người review. Bảng phân công chi tiết nằm ở [AGENTS.md](AGENTS.md) và [docs/decisions/0002](docs/decisions/0002-planning-scope-and-ownership.md).

---

## ✦ Sellens là gì?

**Sellens** giúp nhà bán thời trang trên sàn thương mại điện tử trả lời một câu hỏi cụ thể:

> *"So với những sản phẩm thật sự tương đồng, sản phẩm của tôi đang bán thấp hơn mức nên đạt hay không — và nên rà soát điều gì trước?"*

Hệ thống đọc một snapshot dữ liệu sàn, gom mỗi sản phẩm vào **nhóm đối chiếu** cùng loại, ước lượng **mức bán tham chiếu** kèm cận dưới hiệu chỉnh, gán **trạng thái**, rồi đưa ra **đề xuất cải thiện** có trích dẫn số liệu quan sát được. Nhà bán nhận đề xuất thành thẻ công việc, chấp nhận hoặc từ chối, và theo dõi lịch sử ngay trên web.

<table>
<tr>
<td width="25%" valign="top">

**🏷️ Taxonomy**

Chuẩn hoá 155 nhãn category thô thành loại sản phẩm từ tên và mô tả: luật từ khoá kết hợp bộ phân loại văn bản.

</td>
<td width="25%" valign="top">

**👥 Nhóm đối chiếu**

Lọc cứng theo loại sản phẩm, rồi lấy *k* = 25 láng giềng gần nhất. Nhóm dưới 15 sản phẩm được gắn *Chưa đủ dữ liệu*.

</td>
<td width="25%" valign="top">

**📈 Mức bán tham chiếu**

Mô hình hai phần: xác suất bán được và mức bán khi đã bán. Cận dưới conformal Mondrian theo từng nhóm.

</td>
<td width="25%" valign="top">

**🧭 Đề xuất**

Xếp hạng theo mức độ bằng chứng. Mỗi đề xuất kèm số liệu của chính sản phẩm và của nhóm đối chiếu.

</td>
</tr>
</table>

> [!IMPORTANT]
> Sellens đưa ra **giả thuyết hỗ trợ quyết định** từ một snapshot. Hệ thống **không** khẳng định quan hệ nhân quả và **không** dự báo doanh số tương lai.

---

## ✦ Kết quả trên snapshot

Chạy toàn bộ pipeline trên snapshot sáu tệp ngày 2026-11-19 ([chi tiết và giới hạn](docs/CURRENT_STATE.md)):

| Chỉ số | Kết quả | Ngưỡng nghiệm thu |
| --- | :---: | :---: |
| Sản phẩm sau làm sạch | **41.576** | — |
| Độ chính xác taxonomy (199 mẫu kiểm tra tay) | **87,9%** | ≥ 85% |
| Model A · ROC-AUC (bán được / chưa bán) | **0,698** | — |
| Độ bao phủ cận dưới mức bán tham chiếu | **0,901** | 0,90 |

> Số liệu đo trên **một** snapshot. Độ chính xác trên sản phẩm thu thập về sau chưa được kiểm chứng.

---

## ✦ Pipeline

```text
6 tệp CSV ─▶ Kiểm định & hợp nhất ─▶ Làm sạch ─▶ Taxonomy ─▶ Trích đặc trưng
         ─▶ Nhóm đối chiếu ─▶ Mức bán tham chiếu + cận dưới ─▶ Trạng thái ─▶ Đề xuất
         ─▶ PostgreSQL ─▶ Dashboard · Thẻ sản phẩm · Danh sách việc
```

<details>
<summary><b>Xem sơ đồ pipeline chi tiết</b></summary>
<br>
<img src="docs/assets/diagrams/pipeline_j4f_v3.png" alt="Pipeline xử lý dữ liệu và phân loại hiệu quả sản phẩm" width="100%">
</details>

**Hai mô hình, hai vai trò.** *Model A* chỉ dùng giá, điều kiện bán và mức đầy đủ trình bày, và là mô hình dùng để gắn cờ. *Model B* thêm `review_count` và `rating_average`, chỉ để đo mức rò rỉ ngược, vì hai cột này tích luỹ *sau* khi bán.

### Sáu trạng thái

| Giá trị API | Nhãn hiển thị | Ý nghĩa |
| --- | --- | --- |
| `performing_well` | 🟢 Đang tốt | Đã bán, đạt hoặc vượt cận dưới mức bán tham chiếu |
| `positive_feedback_low_sales` | 🟡 Phản hồi tốt, bán thấp | Bán dưới cận dưới; ≥ 10 review, rating ≥ 4,0 |
| `low_rating_low_sales` | 🔴 Đánh giá thấp, bán thấp | Bán dưới cận dưới; ≥ 10 review, rating < 4,0 |
| `untapped_potential` | 🟣 Tiềm năng chưa khai thác | Chưa bán, xác suất bán được ≥ 0,50 |
| `difficult_to_sell` | ⚪ Khó bán theo dữ liệu | Chưa bán, xác suất bán được < 0,50 |
| `insufficient_data` | ⚫ Chưa đủ dữ liệu | Dưới 15 sản phẩm đối chiếu, độ tương đồng thấp, ngoài phạm vi thời trang, hoặc bán thấp nhưng chưa đủ review để kết luận |

Giá trị API là định danh cố định trong [data contract](docs/rules/data-contracts.md). Thứ tự xét và ngưỡng (cấu hình trong `ml/config/pipeline.yml`) có trong [interpretation guide](docs/ml/interpretation-guide.md).

<details>
<summary><b>Xem minh hoạ đầu ra: dashboard danh mục và thẻ sản phẩm</b></summary>
<br>
<img src="docs/assets/diagrams/output_screens_j4f_revised.png" alt="Minh hoạ dashboard danh mục và thẻ sản phẩm" width="100%">
<br><sub>Thiết kế minh hoạ. Số liệu trong hình là ví dụ, không phải kết quả phân tích.</sub>
</details>

---

## ✦ Kiến trúc

```mermaid
flowchart LR
    U([Nhà bán / Admin]) --> FE["frontend/<br/>Next.js 16 · React 19"]
    FE -- "same-origin proxy<br/>HttpOnly session" --> BE["backend/<br/>Next.js REST API"]
    BE --> DB[("PostgreSQL<br/>Neon")]
    BE -. "suy luận theo yêu cầu" .-> MS["ml/src/serving<br/>FastAPI"]
    PIPE["ml/ pipeline<br/>offline"] -- "import snapshot" --> DB
    PIPE -- "model bundle" --> MS
```

- **Web backend** giữ logic ứng dụng, kiểm tra quyền sở hữu cửa hàng ở phía server cho mọi ID sản phẩm, phân tích, đề xuất và lịch sử.
- **Pipeline ML** chạy offline và nạp kết quả vào PostgreSQL. Xem kết quả đã lưu không cần gọi mô hình.
- **Model serving** (FastAPI) chấm một sản phẩm theo yêu cầu bằng phiên bản mô hình đã đóng băng và không huấn luyện gì lúc nhận request.

Ranh giới giữa các thành phần: [ADR 0001](docs/decisions/0001-web-database-model-stack.md) · [ADR 0004](docs/decisions/0004-shared-catalog-backend.md).

---

## ✦ Cấu trúc thư mục

```text
.
├── frontend/              # Next.js: giao diện User / Admin
├── backend/               # Next.js: REST API, phiên đăng nhập, PostgreSQL (Neon)
│   ├── db/                #   migration và proposal SQL
│   └── scripts/           #   import ML, kiểm tra DB, seed
├── ml/                    # Python: pipeline dữ liệu và mô hình
│   ├── src/               #   data · taxonomy · peers · models · scoring · serving · retrain
│   ├── tests/             #   unit test (python -m unittest)
│   ├── config/            #   cấu hình pipeline và từ điển taxonomy
│   ├── experiments/       #   script thí nghiệm, kèm README ghi kết quả đo
│   ├── notebooks/         #   EDA
│   └── reports/           #   số liệu tổng hợp (metrics JSON)
├── data/                  # dữ liệu cục bộ, không commit (raw / interim / processed)
├── specs/                 # đặc tả tính năng theo Spec Kit (spec · plan · tasks)
├── docs/
│   ├── CURRENT_STATE.md   #   trạng thái dự án và bàn giao: đọc trước khi làm
│   ├── guides/            #   hướng dẫn sử dụng cho User và Admin
│   ├── rules/             #   cấu trúc repo và data contract
│   ├── decisions/         #   ADR: các quyết định ảnh hưởng nhiều thành phần
│   ├── architecture/      #   sơ đồ cơ sở dữ liệu (DBML)
│   ├── ml/                #   tài liệu mô hình, taxonomy, triển khai
│   ├── verification/      #   bằng chứng kiểm thử
│   ├── release-notes/     #   ghi chú từng đợt cập nhật và gói patch
│   ├── competition/       #   slide, thuyết minh, kịch bản thuyết trình AISC 2026
│   └── assets/            #   sơ đồ và hình ảnh dùng trong tài liệu
├── scripts/  tests/       # lệnh dùng chung và test liên thành phần
├── AGENTS.md              # quy tắc làm việc chung cho người và AI agent
└── Makefile               # lối tắt cho pipeline ML
```

Quy tắc đặt file và quyền sở hữu từng thư mục có trong [docs/rules/repository-structure.md](docs/rules/repository-structure.md).

---

## ✦ Bắt đầu nhanh

> Cần Node.js LTS, Python ≥ 3.11 và một cơ sở dữ liệu PostgreSQL trên Neon. Sao chép `.env.example` thành `.env` (tệp này không commit) rồi điền chuỗi kết nối.

<details open>
<summary><b>1 · Backend</b> · <code>http://127.0.0.1:3001</code></summary>

```bash
cd backend
npm ci
npm run db:migrate      # áp dụng migration lên Neon
npm run dev
```
Chi tiết cấu hình, seed và danh sách endpoint: [backend/README.md](backend/README.md).
</details>

<details open>
<summary><b>2 · Frontend</b> · <code>http://localhost:3000</code></summary>

```bash
cd frontend
npm ci                  # đặt BACKEND_API_URL trỏ tới backend
npm run dev -- --port 3000
```
Xem [frontend/README.md](frontend/README.md).
</details>

<details>
<summary><b>3 · Pipeline ML</b> · chạy offline</summary>

```bash
python3 -m pip install -e .
python3 -m ml.src.cli run-all          # prepare → peers → train → score → serving bundle
python3 -m unittest discover -s ml/tests -v
```
Từng bước, cấu hình và checkpoint: [ml/README.md](ml/README.md).
</details>

<details>
<summary><b>4 · Model serving</b> · FastAPI</summary>

```bash
python3 -m pip install -r ml/requirements-serve.txt
python3 -m uvicorn ml.src.serving.app:app --port 8000
```
Triển khai trên Render và kiểm tra import: [docs/ml/trien-khai-ml-render.md](docs/ml/trien-khai-ml-render.md).
</details>

---

## ✦ Tài liệu

| Bạn muốn… | Đọc |
| --- | --- |
| Dùng web với vai trò User hoặc Admin | [Hướng dẫn sử dụng](docs/guides/huong-dan-su-dung.md) |
| Biết dự án đang ở đâu, ai đang làm gì | [CURRENT_STATE.md](docs/CURRENT_STATE.md) |
| Bắt đầu một task | [AGENTS.md](AGENTS.md) → [PROJECT_BACKLOG.md](docs/PROJECT_BACKLOG.md) → [specs/](specs/) |
| Đổi cột dữ liệu, trường API hoặc trạng thái | [data-contracts.md](docs/rules/data-contracts.md) |
| Hiểu cách đọc trạng thái và đề xuất | [interpretation-guide.md](docs/ml/interpretation-guide.md) |
| Xem slide và tài liệu dự thi | [docs/competition/](docs/competition/) |
| Xem toàn bộ mục lục tài liệu | [docs/README.md](docs/README.md) |

---

## ✦ Quy ước làm việc

- Tạo nhánh từ `main` theo mẫu `feature/<area>-<task>`. Mỗi PR chỉ chứa một phần việc.
- Mỗi PR cần ít nhất một review theo bảng phân công ở trên.
- **Không commit** `.env`, secret, dữ liệu thô, file model, cơ sở dữ liệu cục bộ hoặc output build.
- Khi đổi giao diện dùng chung (cột dữ liệu, trường API, trạng thái), cập nhật data contract hoặc ADR tương ứng.
- Sau mỗi phiên làm việc có thay đổi file, cập nhật [CURRENT_STATE.md](docs/CURRENT_STATE.md).

<div align="center">
<br>
<sub><b>Sellens</b> · J4F Commerce Intelligence · AISC 2026</sub>
</div>
