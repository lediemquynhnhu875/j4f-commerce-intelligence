# Script thuyết trình — lời thoại slide 7→12, Q&A toàn bài

Dự án: **Sellens — J4F**, AISC 2026.
Phạm vi: mục `03 / DỮ LIỆU & CÔNG NGHỆ` (slide 7–10), `04 / KẾT QUẢ & TÍNH KHẢ THI` (slide 11),
`05 / TIỀM NĂNG THƯƠNG MẠI` (slide 12).
Tổng thời lượng đề xuất: **8 phút 15 giây** (60+75+90+105+90+75 giây; co được xuống 6 phút, xem mục *Bản rút gọn*).

Bản xem khi trình bày: `SCRIPT_THUYET_TRINH.html` — mở bằng trình duyệt, có bấm giờ.
Mục Q&A gồm **23 câu chia 5 nhóm**, phủ toàn bộ bài thuyết trình chứ không chỉ slide 7–12.

Mọi con số trong script đã được đối chiếu với dữ liệu thật trong repo. Nguồn gốc từng
con số ghi ở mục *Nguồn số liệu* cuối tài liệu, để trả lời khi giám khảo truy vấn.

---

## Mạch kể xuyên suốt

Sáu slide trả lời sáu câu hỏi nối tiếp nhau. Giữ đúng thứ tự này thì phần trình bày có mạch:

| Slide | Câu hỏi người nghe đang có trong đầu | Câu trả lời cần đọng lại |
| --- | --- | --- |
| 7 | Các bạn có dữ liệu gì, và nó khó ở chỗ nào? | 41.576 sản phẩm, và **hơn một nửa bán bằng 0** |
| 8 | Dữ liệu đó có đáng tin không? | Làm sạch có kiểm chứng, và **chủ động loại bỏ trường gây rò rỉ** |
| 9 | Dựa vào đâu để nói hai sản phẩm là "cùng loại"? | Danh mục gốc không dùng được → **tự chuẩn hóa 155 → 67 nhãn** |
| 10 | Vậy mỗi sản phẩm được so với ai? | TF-IDF trong cùng loại, và **đủ cơ sở mới kết luận** |
| 11 | Mô hình của các bạn tốt đến đâu? | **Cố tình chọn mô hình yếu hơn** vì nó mới dùng được |
| 12 | Rồi sao nữa? | Có sản phẩm chạy thật, **và một kế hoạch đo được** |

Câu chốt của mục kỹ thuật, nói ở cuối slide 10:
> *"Hệ thống của chúng em biết khi nào nó không đủ cơ sở để kết luận — và nó nói ra điều đó."*

---

## SLIDE 7 — Tổng quan dữ liệu & pipeline
**Thời lượng: 60 giây.** Slide mở mục, nói nhanh, không sa đà.

### Lời thoại

> Phần vừa rồi là ý tưởng. Bây giờ em nói về thứ đứng sau ý tưởng đó: dữ liệu và công nghệ.
>
> Chúng em làm việc trên bộ dữ liệu thời trang và phụ kiện của Tiki — **6 tệp CSV, 41.603 bản ghi gốc**.
> Sau khi làm sạch còn **41.576 sản phẩm**, của **3.807 nhà bán khác nhau**.
>
> *(chỉ vào dải 5 bước)* Dữ liệu đi qua năm bước: làm sạch, chuẩn hóa loại sản phẩm,
> dựng nhóm sản phẩm tương đồng bằng TF-IDF, đưa vào mô hình, rồi mới ra trạng thái và đề xuất.
>
> Nhưng trước hết, xin nói về **con số quyết định toàn bộ thiết kế kỹ thuật của chúng em**.
> *(chỉ vào dòng dưới cùng)*
>
> **51,8% sản phẩm trong bộ dữ liệu có lượng bán bằng 0.** Hơn một nửa.
>
> Con số này có hai hệ quả. Một là **không thể dùng một mô hình hồi quy thông thường** để
> dự đoán doanh số — vì phân phối dồn hết về 0. Nên chúng em tách làm hai phần: một phần
> trả lời *"sản phẩm này có khả năng bán được không"*, một phần trả lời *"nếu bán được thì
> khoảng bao nhiêu"*.
>
> Hai là — và đây mới là điều quan trọng với người bán — **bán bằng 0 không đồng nghĩa với
> sản phẩm kém.** Nó có thể là sản phẩm tốt chưa ai nhìn thấy. Phân biệt được hai trường hợp
> đó chính là bài toán chúng em giải.

### Nếu còn thời gian, thêm 1 câu
> Mức độ tập trung còn cực đoan hơn: **1% sản phẩm bán chạy nhất chiếm gần 48% tổng lượng bán**,
> 10% đầu chiếm 88%. Phần đuôi rất dài — và phần đuôi đó mới là nơi người bán cần được hỗ trợ.

### Câu chuyển sang slide 8
> Để con số nào cũng dùng được, bước đầu tiên phải chắc. Em nói về khâu làm sạch.

---

## SLIDE 8 — Từ dữ liệu thô đến dữ liệu sẵn sàng phân tích
**Thời lượng: 75 giây.** Thông điệp: *kỷ luật dữ liệu*, không phải *kỹ thuật phức tạp*.

### Lời thoại

> Sáu tệp CSV được hợp nhất về một bảng duy nhất. Nghe đơn giản nhưng có ba việc phải xử lý.
>
> **Thứ nhất, trùng lặp.** Chúng em phát hiện **22 dòng trùng hoàn toàn** và **27 mã sản phẩm
> bị lặp** giữa các tệp. Với các bản ghi lặp, chúng em không xóa bừa — quy tắc là **giữ bản
> ghi đầy đủ thông tin nhất**, và nếu vẫn bằng nhau thì ưu tiên theo tên tệp nguồn, để kết quả
> lặp lại được chứ không phụ thuộc thứ tự đọc file.
>
> **Thứ hai, chuẩn hóa.** Kiểu dữ liệu, đơn vị giá, và tỉ lệ giảm giá được tính lại từ giá gốc
> và giá bán thay vì tin vào trường có sẵn.
>
> **Thứ ba — và đây là điểm em muốn nhấn — lựa chọn đặc trưng.**
>
> Chúng em giữ lại những trường mà **người bán thực sự thay đổi được**: giá, mức giảm giá,
> số lượng ảnh, có video hay không, độ dài mô tả, tên sản phẩm, thương hiệu, loại sản phẩm.
>
> Và chúng em **chủ động loại bỏ** một số trường, dù chúng có sẵn trong dữ liệu.
> Ví dụ `favourite_count` — lượt yêu thích. Trường này **tăng lên sau khi sản phẩm đã bán tốt**.
> Nếu đưa vào mô hình, mô hình sẽ học được rằng "sản phẩm nhiều lượt thích thì bán chạy" —
> đúng về mặt thống kê, nhưng **vô dụng về mặt hành động**, vì người bán không thể tự tạo ra
> lượt thích. Tệ hơn, nó làm chỉ số của mô hình **đẹp lên một cách giả tạo**.
>
> Nguyên tắc của chúng em: **mô hình chính chỉ được dùng những gì người bán có thể tác động.**
> Ở slide sau nữa em sẽ cho thấy chúng em đã **đo được** cái giá của nguyên tắc này.

### Câu chuyển sang slide 9
> Dữ liệu sạch rồi, nhưng vẫn còn một vấn đề lớn hơn — và nó nằm ở chính cột danh mục.

---

## SLIDE 9 — Taxonomy: chuẩn hóa loại sản phẩm
**Thời lượng: 90 giây.** Đây là slide thể hiện **công sức thật** của nhóm. Nói chậm.

### Lời thoại

> Để nói sản phẩm A bán kém hơn kỳ vọng, phải so nó với sản phẩm cùng loại. Vậy "cùng loại"
> lấy từ đâu? Phản xạ đầu tiên là dùng cột danh mục có sẵn. Chúng em đã thử, và không dùng được.
>
> *(chỉ cột trái)* Danh mục gốc có **155 giá trị khác nhau**, với hai vấn đề.
>
> **Độ chi tiết không đồng nhất.** Có nhãn rất hẹp như "Vớ cổ cao nam", lại có nhãn rất rộng
> như "Thời Trang". Hai mức đó không so sánh với nhau được.
>
> **Và nghiêm trọng hơn:** *(chỉ vào con số)* **gần 40% sản phẩm có danh mục là "Root"** —
> tức là gốc cây danh mục, **không mang thông tin gì cả**. Gần 16.600 sản phẩm.
> Nếu dùng trực tiếp, bốn trên mười sản phẩm sẽ không có nhóm để so sánh.
>
> Nên chúng em **tự xây một bộ taxonomy riêng**. *(chỉ cột phải)* **67 nhãn loại sản phẩm chuẩn hóa**,
> như túi đeo chéo, sandal nữ, balo laptop, phụ kiện vệ sinh giày.
>
> Nhãn được gán bằng **hệ quy tắc có thứ tự ưu tiên**: ưu tiên cao nhất là quy tắc trên tên
> sản phẩm, rồi quy tắc giới tính trong tên, rồi danh mục gốc, rồi mô tả. Cuối cùng mới đến
> fallback theo tệp nguồn khi không còn căn cứ nào khác.
>
> Kết quả: **94,8% sản phẩm được gán nhãn bằng quy tắc có căn cứ rõ ràng**, chỉ **5,2% phải
> dùng fallback** — và chúng em **đánh dấu riêng nhóm fallback này** để không tin nó ngang
> với nhóm còn lại.
>
> Một điểm nữa: bộ nhãn này **không phải do nhóm tự chấm điểm cho mình**. Chúng em có một
> tập holdout **300 sản phẩm được gán nhãn thủ công độc lập**, không dùng để chỉnh quy tắc.

### Câu chuyển sang slide 10
> Có loại sản phẩm chuẩn rồi, câu hỏi tiếp theo là: trong cùng một loại, so sản phẩm này
> với chính xác những sản phẩm nào?

---

## SLIDE 10 — Mỗi sản phẩm được so sánh với ai?
**Thời lượng: 105 giây.** Slide quan trọng nhất của mục kỹ thuật. Dành 30 giây cuối cho phần "từ chối kết luận".

### Lời thoại

> Quy trình ghép nhóm đối chiếu đi qua ba bước. *(chỉ lần lượt)*
>
> **Bước một — lọc theo loại sản phẩm.** Chỉ so trong cùng một nhãn taxonomy vừa nói.
> Một chiếc balo không bao giờ bị đem so với một đôi sandal.
>
> **Bước hai — xếp hạng theo độ tương đồng.** Trong cùng loại, chúng em vector hóa
> **tên và mô tả sản phẩm bằng TF-IDF** — có dùng cả cụm hai từ, không chỉ từ đơn — rồi
> đo **cosine similarity** để tìm những sản phẩm giống nhau nhất về nội dung mô tả.
> Mỗi sản phẩm lấy **tối đa 25 sản phẩm đối chiếu**.
>
> Ở bước này có một chi tiết nhỏ nhưng quan trọng: chúng em **loại trừ các sản phẩm của
> cùng một nhà bán** ra khỏi nhóm đối chiếu. Nếu không, một shop đăng 30 biến thể gần giống
> nhau sẽ tự so với chính mình, và kết quả sẽ vô nghĩa.
>
> **Bước ba — kiểm tra chất lượng nhóm.** Và đây là phần em muốn nhấn mạnh nhất.
>
> Một nhóm đối chiếu chỉ được chấp nhận khi thỏa **hai điều kiện**: có **ít nhất 15 sản phẩm**,
> và **độ tương đồng trung bình đạt tối thiểu 0,10**.
>
> Nếu không đạt — *(chỉ vào dòng cuối)* — **hệ thống không đưa ra cảnh báo.**
>
> Nó không đoán bừa. Nó trả về trạng thái "chưa đủ dữ liệu", **nói rõ lý do** là thiếu sản phẩm
> cùng loại hay nhóm không đủ giống, và **chỉ ra cần gì để phân tích được**.
>
> Trong toàn bộ 41.576 sản phẩm, **khoảng 12% rơi vào trạng thái này** và hệ thống **từ chối
> kết luận về chúng**.
>
> Chúng em xem đây là **điểm mạnh, không phải điểm yếu**. Một hệ thống hỗ trợ quyết định mà
> lúc nào cũng đưa ra lời khuyên — kể cả khi không có cơ sở — thì người bán sẽ mất lòng tin
> ngay lần đầu làm theo mà không hiệu quả.
>
> **Hệ thống của chúng em biết khi nào nó không đủ cơ sở để kết luận, và nó nói ra điều đó.**

### Câu chuyển sang slide 11
> Khi nhóm đối chiếu đã đạt chuẩn, dữ liệu mới được đưa vào mô hình. Và ở đây chúng em có
> một lựa chọn mà em nghĩ đáng để nói kỹ.

---

## SLIDE 11 — Ba phương pháp, ba vai trò khác nhau
**Thời lượng: 90 giây.** Đây **không phải** slide khoe độ chính xác. Đây là slide bảo vệ một lựa chọn thiết kế.

> ⚠️ **Cạm bẫy cần tránh:** đừng mở đầu bằng "mô hình của chúng em đạt ROC-AUC 0,700".
> Con số đó không ấn tượng, và nói kiểu đó là tự đặt mình vào thế yếu. Hãy kể câu chuyện
> *vì sao* chúng em chấp nhận con số đó.

### Lời thoại

> Chúng em xây **ba thứ**, và chúng có **ba vai trò hoàn toàn khác nhau**. *(chỉ lần lượt)*
>
> **Thứ nhất — Peer baseline.** Mốc so sánh đơn giản nhất: lấy trung vị của nhóm sản phẩm
> cùng loại, cùng khoảng giá. Không có học máy gì cả. **ROC-AUC 0,655.** Đây là mức sàn —
> bất cứ mô hình nào không vượt được con số này thì không đáng tồn tại.
>
> **Thứ hai — Model A, mô hình chính.** Gồm hai phần như em đã nói: một phần phân loại
> *"có bán được không"*, một phần ước lượng *"nếu bán thì khoảng bao nhiêu"*.
> Nó chỉ dùng các biến **người bán tác động được**: giá, giảm giá, số ảnh, video, độ dài
> mô tả, loại sản phẩm. **ROC-AUC 0,700.**
>
> Vâng — hơn baseline **0,045 điểm**. Khiêm tốn. Em nói thẳng con số đó.
>
> **Thứ ba — Model B, và đây là phần thú vị.** Model B giống hệt Model A, chỉ **thêm hai biến**:
> điểm đánh giá và số lượt đánh giá. **ROC-AUC 0,868.**
>
> *(dừng một nhịp)*
>
> **Cao hơn Model A tới 0,168 điểm.** Nếu chúng em muốn một con số đẹp để đưa lên slide này,
> chúng em đã dùng Model B rồi.
>
> **Nhưng chúng em không dùng.** Vì điểm đánh giá và số lượt đánh giá **chỉ có sau khi sản
> phẩm đã bán được**. Một sản phẩm chưa bán được đơn nào thì không có đánh giá nào cả —
> đúng nhóm sản phẩm mà người bán cần giúp đỡ nhất lại là nhóm mô hình đó bất lực.
>
> Model B tồn tại trong hệ thống **với đúng một vai trò: làm đối chứng** — để **đo** xem các
> biến phản hồi thổi chỉ số lên bao nhiêu. Khoảng cách 0,168 đó chính là **cái giá chúng em
> trả để có một mô hình dùng được**, và chúng em đo được nó.
>
> Thêm một điểm cuối về độ tin cậy. Model A **không trả về một con số duy nhất, mà trả về
> một khoảng.**
>
> Lấy một ví dụ thật trong dữ liệu của chúng em: một đôi dép nữ, mức tham chiếu là **7,8**,
> nhưng khoảng tham chiếu là **từ 0,06 đến 71,5**. Sản phẩm này bán được **2 đôi**.
>
> Nếu chỉ so với con số 7,8, hệ thống sẽ kêu *"bán kém hơn kỳ vọng"*. Nhưng 2 **vẫn nằm trong
> khoảng** — nghĩa là trong nhóm dép nữ tương đồng, bán 2 đôi là chuyện bình thường. Chưa đủ
> bất thường để làm phiền người bán. Nên **hệ thống im lặng.**
>
> Chúng em **chỉ cảnh báo khi lượng bán rơi xuống dưới cận dưới của khoảng.**
>
> Và khoảng này **không phải chúng em tự chọn cho đẹp**. Nó được hiệu chuẩn trên một tập dữ
> liệu riêng, sao cho chứa được giá trị thật khoảng **90%** số trường hợp — đo lại trên dữ
> liệu thì đạt **89,8%**.
>
> *(chỉ sang dải quy trình bên phải)* Có mức tham chiếu rồi, hệ thống mới đối chiếu với số bán
> quan sát, gán trạng thái, sinh bằng chứng và đề xuất việc cần kiểm tra.

### Số liệu dự phòng (nếu bị hỏi sâu)
| | Peer baseline | Model A | Model B |
| --- | --- | --- | --- |
| ROC-AUC | 0,655 | **0,700** | 0,868 |
| PR-AUC | 0,626 | 0,688 | 0,900 |
| Brier score *(thấp hơn = tốt hơn)* | 0,231 | 0,219 | 0,125 |
| Spearman | 0,271 | 0,384 | 0,733 |

Huấn luyện trên **41.575 dòng**, **5-fold**, chia nhóm **theo nhà bán** (3.806 nhóm) để một
nhà bán không xuất hiện ở cả tập huấn luyện lẫn tập kiểm tra.

### Câu chuyển sang slide 12
> Đó là phần mô hình. Còn đưa nó đến tay người bán thì sao?

---

## SLIDE 12 — Từ prototype đến thử nghiệm thực tế
**Thời lượng: 75 giây.** Thông điệp: **đã có thứ chạy thật**, và kế hoạch tiếp theo **đo được**.

### Lời thoại

> Hệ thống này không dừng ở notebook. *(chỉ phần "ai sẽ dùng")*
>
> Người dùng mà chúng em nhắm tới là **người bán trực tuyến**, **nhân sự vận hành gian hàng**,
> và **doanh nghiệp thương mại điện tử vừa và nhỏ** — những người có danh mục đủ lớn để không
> rà tay được, nhưng chưa đủ nguồn lực cho một đội phân tích riêng.
>
> **Hiện tại chúng em đã có một ứng dụng web chạy thật**: Next.js cho giao diện và API,
> **PostgreSQL trên Neon** cho dữ liệu, với đăng nhập phân quyền người dùng và quản trị.
> Kết quả phân tích được **lưu đóng băng** — nghĩa là xem lại sau vẫn thấy đúng dữ liệu đầu vào
> tại thời điểm chấm, không bị thay đổi về sau.
>
> *(chỉ phần hướng thương mại hóa)* Về hướng thương mại, chúng em thấy hai dạng:
> **báo cáo phân tích định kỳ** cho người bán chưa muốn đổi quy trình, và **ứng dụng theo gói**
> cho người bán muốn theo dõi liên tục.
>
> *(chỉ ba bước)* Và đây là ba bước tiếp theo, theo đúng thứ tự.
>
> **Một — hoàn thiện tích hợp.** Hiện hệ thống đọc kết quả đã lưu; bước còn lại là đưa mô hình
> thành một dịch vụ chạy trực tiếp để chấm dữ liệu mới. Em nói rõ: **phần này chúng em chưa làm xong.**
>
> **Hai — thử nghiệm với gian hàng thật.**
>
> **Ba — đo.** Và em muốn nói cụ thể là đo gì, vì "hữu ích" nói suông thì không kiểm chứng được.
> Chúng em sẽ đo **thời gian từ lúc mở hệ thống đến lúc chọn được sản phẩm cần xử lý**, và
> **tỉ lệ đề xuất được người bán chấp nhận so với bị từ chối**.
>
> Điểm thuận lợi: **hệ thống đã ghi sẵn dữ liệu này rồi**. Mỗi đề xuất đều có nút chấp nhận
> hoặc từ chối, **từ chối thì bắt buộc nhập lý do**, và toàn bộ được lưu vào lịch sử.
> Nghĩa là **vòng đánh giá đã nằm sẵn trong sản phẩm**, không phải thứ phải dựng thêm khi đi thử nghiệm.

### Câu chuyển sang slide 13
> Và bây giờ, mời thầy cô xem hệ thống chạy thật.

---

## Bản rút gọn 6 phút

Bỏ theo thứ tự sau — bỏ từ trên xuống, dừng khi đủ:

1. Bỏ đoạn "1% sản phẩm chiếm 48% lượng bán" ở slide 7
2. Bỏ chi tiết quy tắc trùng lặp ở slide 8, chỉ nói *"22 dòng trùng, 27 mã lặp, có quy tắc xử lý lặp lại được"*
3. Bỏ liệt kê thứ tự ưu tiên quy tắc ở slide 9, giữ lại 94,8% / 5,2%
4. Bỏ ví dụ đôi dép ở slide 11, chỉ giữ câu “chỉ cảnh báo khi rơi dưới cận dưới của khoảng”
5. Bỏ chi tiết loại trừ cùng nhà bán ở slide 10
6. Gộp hai dạng thương mại hóa ở slide 12 thành một câu

**Tuyệt đối không bỏ:** 51,8% bán bằng 0 (7) · loại bỏ trường rò rỉ (8) · Root 40% (9) ·
hai ngưỡng chất lượng và cơ chế từ chối kết luận (10) · khoảng cách Model A và B (11) ·
"phần tích hợp chưa làm xong" (12).

---

## Giám khảo có thể hỏi gì

23 câu, chia 5 nhóm theo chủ đề để tra nhanh khi đang đứng trên sân khấu.
Mỗi câu trả lời được viết để nói trong **30–60 giây**.

### A · Bài toán và giá trị (slide 1–6)

**A1. Sàn đã có công cụ phân tích sẵn rồi, sao người bán cần thêm hệ thống này?**
> Công cụ của sàn trả lời *"sản phẩm của bạn bán được bao nhiêu"*. Nó không trả lời
> *"bao nhiêu là đủ với sản phẩm như thế này"*. Một đôi dép bán 2 đôi là tốt hay kém,
> phụ thuộc hoàn toàn vào việc những đôi dép tương tự bán được bao nhiêu. Chúng em cung cấp
> đúng phần bối cảnh đó: **mức tham chiếu từ nhóm sản phẩm tương đồng**, kèm bằng chứng và
> việc cần kiểm tra.

**A2. "Bán ít không có nghĩa là không tiềm năng" — căn cứ ở đâu?**
> Ở phân phối thật của dữ liệu. **51,8% sản phẩm có lượng bán bằng 0**, và
> **1% sản phẩm bán chạy nhất chiếm gần 48% tổng lượng bán**. Nghĩa là tuyệt đại đa số sản
> phẩm nằm ở phần đuôi rất dài. Nếu xếp hạng theo doanh số rồi bỏ phần đuôi, người bán sẽ bỏ
> qua gần như toàn bộ danh mục. Hệ thống của chúng em tách trong phần đuôi đó ra hai nhóm
> khác hẳn nhau: **bán 0 nhưng nhóm tương đồng bán được** (tiềm năng chưa khai thác) và
> **bán 0 mà nhóm tương đồng cũng không bán được** (khó bán).

**A3. Khác gì một dashboard BI thông thường?**
> Ba điểm. Dashboard **hiển thị số**; chúng em **so số đó với một mốc tham chiếu có cơ sở**.
> Dashboard để người dùng tự diễn giải; chúng em **gắn mỗi kết luận với bằng chứng cụ thể**
> — giá cao hơn trung vị nhóm bao nhiêu phần trăm, ít hơn bao nhiêu ảnh. Và dashboard luôn
> hiển thị mọi thứ; chúng em **im lặng khi không đủ cơ sở**, với 12% sản phẩm.

**A4. Ở một cuộc thi AI, sao không dùng LLM để sinh đề xuất?**
> Vì đề xuất của chúng em phải **truy được về một con số cụ thể trong dữ liệu**. Khi hệ thống
> nói "bổ sung ảnh", nó kèm bằng chứng "sản phẩm có 3 ảnh, trung vị nhóm đối chiếu là 8".
> Một LLM sinh câu khuyên nghe hay hơn, nhưng **không kiểm chứng được** và có thể bịa.
> Trong một sản phẩm mà người bán phải bỏ tiền và công ra làm theo, **khả năng truy vết quan
> trọng hơn khả năng diễn đạt**. Chỗ LLM hợp lý là ở bước sau: diễn giải lại bằng chứng đã
> có cho dễ đọc — không phải tự nghĩ ra bằng chứng.

### B · Dữ liệu và taxonomy (slide 7–9)

**B1. Độ chính xác của taxonomy là bao nhiêu?**
> Trên tập holdout 300 sản phẩm gán nhãn độc lập, nhãn phiên bản cũ đạt **63%**. Ngưỡng chấp
> nhận nội bộ của nhóm là 85% và **chưa đạt**, nên toàn bộ kết quả hiện tại chúng em công bố
> ở dạng **giả thuyết cần rà soát**. Lý do đã xác định được: phiên bản v2 thêm 8 nhãn unisex
> trong khi nhãn holdout giữ chuẩn cũ, nên một phần sai lệch là do lệch bộ nhãn. Trên tập
> phát triển 200 mẫu, độ chính xác là **81%**.

**B2. Tại sao lại là 67 nhãn mà không phải con số khác?**
> 67 không phải con số chúng em chọn, mà là kết quả của **hai ràng buộc ngược chiều**.
> Một là phải đủ chi tiết để so sánh có nghĩa — không thể gộp sandal với boots. Hai là mỗi
> nhãn phải **đủ lớn để dựng được nhóm đối chiếu 15 sản phẩm**.
> Chúng em đo được ranh giới đó: nhãn `boots unisex` có 8 sản phẩm thì **cả 8 đều thiếu peer**;
> `đồng hồ` có 11 sản phẩm thì **cả 11 đều thiếu**. Còn `giày unisex` 19 sản phẩm thì không
> con nào thiếu. Với 67 nhãn, trung vị là **447 sản phẩm mỗi nhãn** và chỉ **1,4% sản phẩm**
> bị loại vì thiếu peer. Tách mịn hơn thì con số đó tăng nhanh.

**B3. Tại sao bỏ lượt yêu thích? Nó là tín hiệu tốt mà.**
> Vì nó là tín hiệu **đến sau kết quả**, không phải trước. Mục tiêu của chúng em không phải
> dự đoán chính xác nhất, mà là **đưa ra việc người bán làm được**. Model B chính là phép đo
> cho quyết định đó: chênh lệch **0,168 ROC-AUC** là cái giá chúng em chấp nhận trả.

**B4. 41.576 sản phẩm có đủ lớn không?**
> Đây là snapshot của ngành hàng thời trang, không phải toàn sàn. Chúng em không khẳng định
> kết quả tổng quát cho mọi ngành hàng. Điều chúng em khẳng định là **quy trình** — làm sạch,
> taxonomy, nhóm đối chiếu, ngưỡng chất lượng — **áp dụng lại được** cho tập dữ liệu khác.

### C · Mô hình và phương pháp (slide 10–11)

**C1. Model A và B cụ thể dùng mô hình gì, mỗi phần đóng vai trò gì?**
> Cả hai đều là **gradient boosting trên cây quyết định** — LightGBM nếu có, mặc định là
> `HistGradientBoosting` của scikit-learn. **Khác biệt duy nhất là tập biến đầu vào**, không
> phải thuật toán.
>
> Model A là **mô hình hai phần**. Phần một là **bộ phân loại**, trả lời *"có bán được không"*,
> học trên toàn bộ sản phẩm. Phần hai là **bộ hồi quy trên log(số bán)**, trả lời *"nếu bán
> thì bao nhiêu"*, và **chỉ học trên những sản phẩm đã bán được ít nhất 1 đơn**. Nhân hai
> phần lại ra mức tham chiếu. Phải tách vì 51,8% sản phẩm bán bằng 0 — để chung thì khối 0
> kéo mô hình về gần 0 hết.
>
> Biến của Model A: giá, mức giảm giá, độ dài mô tả, độ dài tên, số ảnh, có video, hình thức
> giao hàng, loại sản phẩm. Model B là **đúng Model A cộng thêm 2 biến**: điểm đánh giá và số
> lượt đánh giá — và nó **không trả lời câu hỏi nào cho người dùng**, nó chỉ là thước đo rò rỉ.
>
> Huấn luyện **5-fold, chia nhóm theo nhà bán** (3.806 nhóm), dùng dự đoán out-of-fold — một
> nhà bán không bao giờ nằm ở cả tập huấn luyện lẫn tập kiểm tra.

**C2. ROC-AUC 0,700 là thấp mà?**
> Đúng, và chúng em không giấu. Ba điều. **Một**, baseline là 0,655 — bài toán khó vì hơn một
> nửa sản phẩm bán bằng 0 và dữ liệu chỉ là **snapshot tĩnh**: không lượt xem, không tồn kho,
> không lịch sử giá. **Hai**, chúng em **cố ý bỏ** các biến mạnh nhất vì chúng không hành động
> được — Model B cho thấy nếu dùng thì lên 0,868. **Ba**, và quan trọng nhất: sản phẩm này
> **không bán độ chính xác dự đoán**. Nó không nói "sẽ bán được 50 cái", nó nói "bán thấp hơn
> nhóm tương đồng, đây là bằng chứng, đây là việc nên kiểm tra".

**C3. Làm sao các bạn tránh cảnh báo sai?**
> Bằng cách **không so với một con số, mà so với một khoảng**. Ví dụ thật: một đôi dép nữ có
> mức tham chiếu 7,8 nhưng khoảng tham chiếu là **0,06 đến 71,5**; sản phẩm bán được 2 đôi.
> Nếu so với 7,8 thì hệ thống sẽ kêu "bán kém", nhưng 2 vẫn **nằm trong khoảng** — trong nhóm
> dép nữ tương đồng, bán 2 đôi là bình thường, nên **hệ thống im lặng**.
> Chúng em chỉ cảnh báo khi lượng bán **rơi xuống dưới cận dưới**. Khoảng này được
> **hiệu chuẩn bằng conformal prediction** trên một nửa dữ liệu dành riêng, mục tiêu chứa giá
> trị thật 90% số trường hợp, đo lại đạt **89,8%**.

**C4. Sao không dùng embedding hay BERT thay cho TF-IDF?**
> Ba lý do. TF-IDF cho **kết quả giải thích được** — chỉ ra chính xác từ khóa nào làm hai sản
> phẩm giống nhau, phù hợp với hệ thống mà mọi kết luận phải kèm bằng chứng. Nó **chạy được
> trên toàn bộ 41.576 sản phẩm mà không cần GPU**. Và dữ liệu ở đây là tên, mô tả sản phẩm
> thương mại điện tử, vốn giàu từ khóa đặc trưng. Embedding là hướng mở rộng rõ ràng ở bước sau.

**C5. Ngưỡng 15 peer và 0,10 lấy từ đâu?**
> Đây là **ngưỡng do nhóm đặt**, không phải tối ưu từ dữ liệu — và chúng em ghi rõ trong tài
> liệu. 15 là số tối thiểu để trung vị không bị vài sản phẩm cá biệt kéo lệch. 0,10 là mức mà
> khi rà soát thủ công, các cặp sản phẩm bắt đầu thực sự giống nhau. Toàn bộ ngưỡng nằm trong
> **một file cấu hình duy nhất** và hiệu chỉnh được khi có dữ liệu đánh giá của người dùng thật.

### D · Sản phẩm, vận hành và demo (slide 12–13)

**D1. Hệ thống đã chạy thật chưa, hay mới là mô phỏng?**
> Giao diện, API, cơ sở dữ liệu và phân quyền **chạy thật** trên PostgreSQL. Dữ liệu hiển thị
> là **kết quả ML thật đã chấm**, nhập vào cơ sở dữ liệu. Phần **chưa có là mô hình chạy trực
> tiếp** — hiện hệ thống đọc kết quả đã lưu chứ chưa chấm dữ liệu mới theo yêu cầu. Đó đúng là
> bước một trong lộ trình.

**D2. Hệ thống có xử lý dữ liệu real-time không? Trên sàn, lượt mua cập nhật liên tục.**
> Hiện tại **không**, và đây là lựa chọn có chủ đích chứ không phải thiếu sót.
>
> Thứ nhất, **đại lượng chúng em so sánh là đại lượng chậm**: mức tham chiếu tính từ trung vị
> của 25 sản phẩm tương đồng, một đơn hàng mới gần như không làm dịch chuyển nó.
> Thứ hai, **hành động được đề xuất cũng chậm** — bổ sung ảnh, sửa mô tả, rà giá cần vài ngày
> để làm và vài tuần để thấy kết quả; cảnh báo theo giây cho việc đó là nhiễu.
> Thứ ba, và đây là lý do thiết kế: **kết quả phải đóng băng để kiểm chứng được**. Mỗi lần
> chấm lưu kèm toàn bộ dữ liệu đầu vào tại thời điểm đó, và bảng lịch sử có **trigger ở tầng
> database chặn mọi thao tác sửa**. Nếu số chảy liên tục, người bán xem lại đề xuất tuần trước
> sẽ thấy con số đã khác và không kiểm chứng được nữa.
>
> Mô hình phù hợp là **chấm theo mẻ định kỳ** — mỗi đêm hoặc mỗi tuần. Kiến trúc hiện tại đã
> sẵn: mỗi lần chấm là một bản ghi `analysis_runs` riêng, có phiên bản mô hình, phiên bản quy
> tắc và checksum dữ liệu nguồn; chấm lại là **thêm lần chạy mới, không ghi đè**, nên so sánh
> được giữa các kỳ. Khi nào mới thực sự cần gần real-time? Khi có **dữ liệu lượt xem và tồn
> kho** — lúc đó mới phân biệt được "không ai thấy" với "thấy mà không mua".

**D3. Đo thời gian và tính hữu ích của đề xuất có tác dụng gì?**
> Hai nhóm người dùng, hai mục đích.
>
> **Với người bán, đo thời gian là để kiểm chứng lời hứa cốt lõi của sản phẩm.** Hệ thống hứa
> giúp *ưu tiên* — thay vì rà tay hàng nghìn sản phẩm thì biết ngay nên xử lý cái nào trước.
> Nếu dùng hệ thống mà vẫn mất 20 phút như rà tay thì nó thất bại, dù mô hình chính xác đến đâu.
>
> **Với người vận hành, tỉ lệ chấp nhận là cách duy nhất biết quy tắc nào đang nói bậy.**
> Hệ thống có 6 quy tắc sinh đề xuất, và ngưỡng của chúng do nhóm **đặt bằng phán đoán**.
> Vì mỗi đề xuất đều ghi chấp nhận hay từ chối kèm lý do bắt buộc, nên tính được tỉ lệ chấp
> nhận **theo từng quy tắc**: quy tắc nào bị từ chối 80% thì ngưỡng sai, phải chỉnh hoặc tắt;
> gom nhóm lý do từ chối lại thì biết **sai ở đâu**. Đây là **cơ chế duy nhất để hệ thống học
> từ người thật**, vì dữ liệu snapshot không chứa phán đoán của người bán.

**D4. Dữ liệu trong bản demo là thật hay dựng lên?**
> Thật. Demo chạy trên **225 sản phẩm có kết quả phân tích**, lấy từ chính snapshot 41.576 sản
> phẩm, kèm phân tích và đề xuất do pipeline sinh ra. Chúng em chọn mẫu sao cho **tỉ lệ bốn
> trạng thái khớp với toàn bộ corpus trong vòng 0,16 điểm phần trăm** — để bản demo phản ánh
> đúng thực tế chứ không phải phiên bản được tô hồng. Ảnh sản phẩm là ảnh thật lấy từ tin đăng.

**D5. Chi phí vận hành thế nào?**
> Rất thấp, và đó là chủ ý. Toàn bộ pipeline **chạy trên CPU, không cần GPU** — TF-IDF và
> gradient boosting trên cây đều không đòi phần cứng đặc biệt. Cơ sở dữ liệu dùng gói miễn phí
> của Neon cho giai đoạn này. Vì chấm theo mẻ định kỳ chứ không real-time, chi phí tính toán
> chỉ phát sinh mỗi kỳ chấm. Giới hạn thật là **dung lượng lưu trữ** khi mở rộng lên toàn bộ
> corpus, và đó là thứ cần nâng gói khi đi thử nghiệm.

### E · Đạo đức, rủi ro và mở rộng (slide 14–15)

**E1. Ghi lại lịch sử thao tác và lý do của người dùng có vi phạm quyền riêng tư không?**
> Theo đánh giá của chúng em là không, vì ba lý do — nhưng em xin nói cả phần chưa làm.
>
> **Một, hệ thống không chứa dữ liệu người mua.** Không một dòng nào. Dữ liệu sản phẩm là
> **tin đăng công khai**. Không tên khách, không đơn hàng, không địa chỉ. Số đánh giá và điểm
> đánh giá chỉ là **số đếm tổng hợp**, không phải nội dung hay danh tính người đánh giá.
>
> **Hai, thứ được ghi là nhật ký công việc, không phải hành vi cá nhân.** Bảng lịch sử lưu:
> ai thao tác, loại sự kiện, trạng thái trước và sau, lý do, thời điểm — giống lịch sử chỉnh
> sửa của một tài liệu dùng chung. Mục đích là **truy vết được quyết định**, không phải giám
> sát nhân viên.
>
> **Ba, dữ liệu cá nhân thu ở mức tối thiểu.** Bảng người dùng có đúng **4 trường**: họ tên,
> email, mật khẩu đã băm, vai trò. Không số điện thoại, không địa chỉ, không giấy tờ tùy thân.
> Mật khẩu băm bằng **scrypt có salt**, phiên đăng nhập **lưu dạng băm** chứ không lưu token thô.
>
> **Phần chúng em chưa làm:** chưa có chính sách thời hạn lưu trữ, và **chưa có đường xóa dữ
> liệu cá nhân**. Đây là mâu thuẫn thiết kế thật — bảng lịch sử cố ý làm **chỉ-thêm, có trigger
> chặn sửa xóa** để bảo đảm toàn vẹn kiểm toán, nhưng điều đó **xung đột với quyền được xóa**
> theo Nghị định 13/2023. Hướng xử lý là **tách danh tính khỏi nhật ký**: lịch sử chỉ giữ mã
> ẩn danh, xóa thì xóa bản ghi danh tính. Việc này thuộc bước hoàn thiện trước khi thử nghiệm thật.

**E2. Làm sao biết đề xuất của hệ thống thực sự làm tăng doanh số?**
> **Hiện tại chúng em không biết, và chúng em không tuyên bố điều đó.** Toàn bộ tài liệu dự án
> ghi rõ: đây là **giả thuyết từ dữ liệu snapshot, không xác định nhân quả**.
> Hệ thống quan sát được rằng sản phẩm bán tốt trong nhóm thường có nhiều ảnh hơn. Nó **không
> chứng minh** rằng thêm ảnh sẽ làm tăng doanh số — có thể cùng một người bán chuyên nghiệp vừa
> chụp nhiều ảnh vừa làm tốt mọi thứ khác.
> Ngay cả so sánh trước–sau cũng không chứng minh được, vì còn mùa vụ, giá đối thủ, thay đổi
> thuật toán sàn. Muốn kết luận nhân quả thì cần **thử nghiệm có đối chứng** — chọn ngẫu nhiên
> một nửa số sản phẩm để áp dụng đề xuất, giữ nửa còn lại làm nhóm đối chứng. Đó là việc của
> bước thử nghiệm với gian hàng thật, không phải của một snapshot.

**E3. Nếu người bán làm theo đề xuất mà không hiệu quả thì sao?**
> Đây là rủi ro chúng em xử lý ngay trong thiết kế, bằng ba lớp.
> **Một**, mỗi đề xuất đều kèm **bằng chứng quan sát được** và một **việc cần xác minh** —
> hệ thống nói "hãy kiểm tra", không nói "hãy làm". **Hai**, ngôn ngữ trong toàn bộ sản phẩm
> dùng từ *mức bán tham chiếu*, không bao giờ dùng *dự báo doanh số*. **Ba**, người bán có thể
> **từ chối kèm lý do**, và dữ liệu đó quay lại chỉnh quy tắc.
> Rủi ro lớn nhất không phải một đề xuất sai, mà là **người bán mất lòng tin vì bị cảnh báo
> tràn lan**. Đó chính là lý do hệ thống **im lặng với 12% sản phẩm không đủ cơ sở**.

**E4. Mở rộng sang ngành hàng khác, hoặc nhiều cửa hàng, thì sao?**
> Phần **quy trình giữ nguyên**: làm sạch, taxonomy, nhóm đối chiếu bằng TF-IDF, mô hình hai
> phần, ngưỡng chất lượng. Phần **phải làm lại là taxonomy** — 67 nhãn này là của ngành hàng
> thời trang, sang điện tử hay thực phẩm thì bộ nhãn khác hẳn. Mô hình cũng phải huấn luyện
> lại vì tương quan giữa giá, ảnh và doanh số mỗi ngành mỗi khác.
> Với đa cửa hàng, điểm cần lưu ý là **nhóm đối chiếu nên cắt ngang nhiều cửa hàng** mới có ý
> nghĩa — một cửa hàng tự so với chính mình thì không học được gì. Việc đó đặt ra bài toán
> phân quyền dữ liệu, và nhóm đã có một đề xuất lược đồ cho hướng này nhưng **chưa áp dụng**.

**E5. Nhóm 4 người chia việc thế nào?**
> **Nhung** phụ trách khoa học dữ liệu và mô hình. **Mai** phụ trách đường ống dữ liệu, cơ sở
> dữ liệu và backend. **Huy** phụ trách giao diện và trải nghiệm. **Như** phụ trách sản phẩm,
> kiểm thử, đánh giá của người thật và phần trình bày. Toàn bộ quyết định ảnh hưởng nhiều thành
> phần đều được ghi lại dạng văn bản trong repo, nên ai vào sau vẫn đọc được lý do.

## Nguồn số liệu

| Con số | Nguồn trong repo |
| --- | --- |
| 41.603 bản ghi gốc · 41.576 sản phẩm sạch · 6 tệp CSV | `ml/reports/metrics/data_quality_report.json` |
| 22 dòng trùng hoàn toàn · 27 mã sản phẩm lặp | `ml/reports/metrics/data_quality_report.json` |
| Quy tắc xử lý lặp `keep_most_complete_then_source_filename` | `ml/reports/metrics/data_quality_report.json` |
| Loại bỏ `favourite_count`, `date_created_raw` | `data_quality_report.json` → `excluded_from_logic` |
| 51,8% lượng bán bằng 0 (0,51828) | `ml/notebooks/AISC26_Tiki_Current_EDA_Taxonomy_Audit.ipynb` |
| 3.807 nhà bán | cùng notebook, `seller_count` |
| Top 1% chiếm 47,8% lượng bán; top 10% chiếm 87,6% | cùng notebook, `top_1pct_sales_share` |
| 155 danh mục gốc · 67 nhãn taxonomy v2 | notebook EDA · `ml/reports/metrics/taxonomy_v2_run.json` |
| "Root" chiếm 39,9% (16.595 sản phẩm) | tính trực tiếp từ `data/processed/products_full.json` |
| 94,8% gán bằng quy tắc · 5,2% fallback | `taxonomy_v2_run.json` → `rule_coverage`, `fallback_rate` |
| TF-IDF 1–2 gram, cosine, loại trừ cùng nhà bán | `ml/src/peers/build.py` |
| 25 peer · tối thiểu 15 · tương đồng ≥ 0,10 | `ml/config/pipeline.yml` |
| ~12% "chưa đủ dữ liệu" (5.128/41.576) | `ml/reports/metrics/scoring_mvp_v2.json` |
| ROC-AUC 0,655 / 0,700 / 0,868 và toàn bộ bảng chỉ số | `ml/reports/metrics/model_metrics_v2.json` |
| 41.575 dòng huấn luyện · 5 fold · 3.806 nhóm nhà bán | `model_metrics_v2.json` |
| Khoảng tham chiếu: mục tiêu 90%, đạt 89,8% | `model_metrics_v2.json` → `prediction_coverage_all` |
| Holdout 63% · phát triển 81% · ngưỡng 85% chưa đạt | `taxonomy_v2_run.json` · `ml/README.md` |
| Trạng thái triển khai: web/API/DB thật, inference chưa có | `docs/CURRENT_STATE.md` → *Observed State* |
| Chấp nhận/từ chối kèm lý do bắt buộc, có lịch sử | `docs/rules/data-contracts.md` · `backend/README.md` |

---

## Hai chỗ lệch nhỏ trên slide

Không ảnh hưởng nội dung, sửa nếu còn kịp:

- **Slide 7:** ghi `51,82%`, giá trị tính được là `0,51828` → làm tròn đúng là **51,83%**.
  Nói "gần 52%" hoặc "hơn một nửa" là an toàn nhất.
- **Slide 9:** ghi `Root chiếm 39,89%`, tính lại trên snapshot hiện tại được **39,91%**
  (16.595 / 41.576). Nói **"gần 40%"** là chuẩn và dễ nhớ hơn.

---

## Lưu ý khi trình bày

- **Hai cao trào: slide 10 và slide 11.** Slide 10 là "hệ thống biết khi nào nó không biết".
  Slide 11 là "chúng em cố tình chọn mô hình yếu hơn". Giữ năng lượng cho hai slide này.
- Bốn con số cần nói **chậm và rõ**: **51,8%** — **gần 40% danh mục là Root** —
  **12% hệ thống từ chối kết luận** — **0,700 so với 0,868**.
- Khi nói về giới hạn (holdout 63%, ROC-AUC 0,700, inference chưa xong), **không xin lỗi và
  không hạ giọng**. Trình bày như lựa chọn phương pháp có đo đạc. Ở một cuộc thi dữ liệu,
  nhóm biết rõ điểm yếu của mình được đánh giá cao hơn nhóm giấu nó.
- Tránh từ **"dự đoán doanh số"**. Dùng **"mức bán tham chiếu"**. Hệ thống **không dự báo
  tương lai**, nó **đối chiếu hiện trạng** — đây là ranh giới toàn bộ tài liệu dự án giữ nhất quán.
- Slide 11 **đừng mở đầu bằng con số 0,700**. Mở bằng "ba thứ, ba vai trò".
