# Thiết kế slide báo cáo NewTech cho TERAVA

Bản hướng dẫn để bạn tự dựng slide trong PowerPoint, Canva hoặc Google Slides. Tổng cộng 15 slide, gồm 12 slide chính và 3 slide dự phòng, đúng giới hạn tối đa 15 slide của đề. Mỗi slide có nội dung đưa lên màn hình, bố cục, ảnh hoặc sơ đồ cần chuẩn bị và ý nói khi trình bày.

Các chỗ [điền] phải thay bằng thông tin thật. Tên model, kết quả evaluation và số đo chi phí cần khớp bản chạy hoặc lần đánh giá được ghi rõ. Ảnh màn hình trong hướng dẫn là danh sách bạn cần tự chụp; không dùng ảnh dựng để làm bằng chứng sản phẩm đã hoạt động.

## 1 Phong cách chung

- Khổ ngang 16:9. Giữ lề an toàn khoảng 5% mỗi cạnh.
- Nền trắng #FFFFFF, tiêu đề xanh đậm #202B39, chữ #1E2632. Dùng #6372A1 để nhấn và #23735F cho kết quả đạt. Các màu này phù hợp theme hiện có của TERAVA.
- Dùng một font có đủ tiếng Việt như Aptos hoặc Arial. Tiêu đề 32–36 pt, thân bài 22–26 pt, chú thích 16–18 pt. Trang bìa dùng tiêu đề 38–44 pt; tách dòng thay vì nhét cả tên đề tài vào một dòng.
- Mỗi slide một ý chính. Nội dung chữ thường tối đa 3–4 ý ngắn. Đưa giải thích dài vào ghi chú người trình bày.
- Ưu tiên ảnh giao diện thật, sơ đồ có thể chỉnh sửa, bảng và biểu đồ. Logo giữ đúng tỉ lệ. Tránh hiệu ứng bay chữ, nền chuyển động và ảnh robot trang trí lấn át nội dung.
- Trang bìa và trang demo có thể dùng nền xanh đậm. Các slide có sơ đồ, số liệu và code nên dùng nền sáng.
- Dùng ảnh chụp khác nhau cho từng minh chứng. Logo có thể xuất hiện nhất quán như dấu hiệu nhận diện.

Logo nền sáng: frontend/public/brand/terava-horizontal.svg. Logo hoặc biểu tượng trên nền tối: frontend/public/brand/terava-wordmark.svg và terava-icon-white.svg. Kiểm tra độ tương phản khi đặt, không tự vẽ lại logo.

Ảnh BĐS trang trí có sẵn: frontend/public/images/home/hero.webp, apartment.webp, villa.webp và office.webp. Chỉ cần ảnh trang trí ở bìa nếu muốn; các slide chức năng ưu tiên screenshot của ứng dụng. Nếu công cụ không nhận WebP, có thể dùng ảnh chụp khu vực ảnh trên trang chủ hoặc xuất sang định dạng phù hợp bằng công cụ bạn dùng.

## 2 Sơ đồ toàn bộ bài trình bày

| Slide | Tiêu đề trên slide | Vai trò | Hình ảnh chính |
|---|---|---|---|
| 1 | TERAVA | Giới thiệu | Logo và ảnh trang chủ |
| 2 | Bài toán và người dùng | Nêu lý do làm | Ảnh danh sách BĐS và luồng nhu cầu |
| 3 | Kiến trúc hệ thống | Giải thích công nghệ và kết nối | Sơ đồ kiến trúc |
| 4 | AI trong TERAVA | Chỉ ra A B C và model | Bảng năng lực và bảng model |
| 5 | RAG trên dữ liệu bất động sản | Giải thích năng lực A | Sơ đồ hai giai đoạn và một crop nguồn |
| 6 | Agent và xác nhận hành động | Giải thích năng lực B | Ảnh đề nghị thao tác và kết quả sau xác nhận |
| 7 | Structured output | Giải thích năng lực C | Câu hỏi, JSON và bộ lọc tương ứng |
| 8 | Guardrails và fallback | Chứng minh kiểm soát rủi ro | Ba tình huống có kết quả thực tế |
| 9 | Đánh giá trước và sau cải tiến | Chứng minh chất lượng bằng dữ liệu | Biểu đồ trước sau |
| 10 | Theo dõi hoạt động AI | Trình bày log, cost, latency | Dashboard và một dòng log |
| 11 | Demo sản phẩm | Chuyển sang chạy thật | Ba bước demo và địa chỉ chạy |
| 12 | Hạn chế và hướng cải thiện | Kết thúc phần chính | Bảng hạn chế và hành động |
| 13 | Truy vết yêu cầu | Dự phòng khi hỏi code | Story, AC, API, file và test |
| 14 | Quyết định thiết kế | Dự phòng khi hỏi ADR | Ba ADR có phương án và đánh đổi |
| 15 | Phân công và sử dụng AI | Dự phòng khi hỏi đóng góp | Bảng module và ví dụ AI sinh code sai |

## 3 Nội dung và bố cục từng slide

### Slide 1 TERAVA

**Chữ đưa lên slide:**

TERAVA

Nền tảng tư vấn bất động sản và quản lý khách hàng ứng dụng AI

New Technologies in Software Engineering
[họ tên và MSSV các thành viên]
Lê Anh Đức
Chu Ngọc Việt Đức
Nguyễn Đỗ Minh Quân

Nếu nhóm đã đăng ký tên đề tài chính thức khác, dùng đúng tên đó. Tên ngắn TERAVA có thể giữ làm nhận diện.

**Bố cục:** nền trắng hoặc xanh đậm; chữ và thông tin nhóm chiếm khoảng 45% bên trái; ảnh trang chủ chiếm 55% bên phải. Chừa khoảng trống quanh logo. Không cần trang mục lục riêng.

**Ảnh cần thêm:** A01, ảnh trang chủ đang chạy, chụp ở desktop, không mở menu che nội dung. Logo lấy từ tài nguyên SVG trong repo. Có thể thay screenshot bằng ảnh hero trên bìa, nhưng không gọi ảnh trang trí là bằng chứng chức năng.

**Ý nói:** “Nhóm xây dựng TERAVA để hỗ trợ khách tìm hiểu bất động sản bằng dữ liệu có nguồn và giúp Sales tiếp nhận nhu cầu.”

### Slide 2 Bài toán và người dùng

**Chữ đưa lên slide:**

- Khách hàng cần tìm căn phù hợp và hỏi thông tin theo nhu cầu.
- Sales cần tiếp nhận và theo dõi khách hàng tiềm năng.
- Admin cần quản lý dữ liệu và quan sát hoạt động AI.

**Bố cục:** bên trái 40% là ba dòng theo vai trò. Bên phải 60% là một screenshot danh sách BĐS; chú thích ngắn vào ô tìm kiếm và bộ lọc. Bên dưới có một dòng kết nối “Tìm hiểu BĐS · Gửi nhu cầu · Sales tiếp nhận”, có thể viết thành ba bước đánh số.

**Ảnh cần thêm:** A02, trang /properties ở trạng thái có dữ liệu. Hiện bộ lọc hoặc kết quả phù hợp. Đây là tình huống sản phẩm phục vụ; nếu không có khảo sát thì không gắn số phần trăm hoặc tuyên bố đã chứng minh hiệu quả kinh doanh.

**Ý nói:** Giải thích vấn đề bằng tình huống một khách đang tìm nhà; không bắt đầu bằng định nghĩa AI hoặc lịch sử công nghệ.

### Slide 3 Kiến trúc hệ thống

**Chữ đưa lên slide:**

- Frontend: Next.js và React.
- Backend: NestJS trên Node.js.
- Dữ liệu: Supabase PostgreSQL, pgvector và Storage.
- Tích hợp: LLM API, Socket.IO, Redis và BullMQ.

**Bố cục:** sơ đồ chiếm khoảng 75% phần nội dung. Đặt browser/frontend bên trái, backend ở giữa, Supabase và LLM bên phải. Redis/worker ở phía dưới backend. Ghi tên công nghệ ngay trong từng nút để tránh một danh sách công nghệ dài.

**Sơ đồ cần tự dựng:**

1. Khách, Sales, Admin dùng Next.js.
2. Next.js/proxy gửi HTTP API tới NestJS; kết nối realtime dùng Socket.IO.
3. NestJS kết nối Supabase Auth, PostgreSQL/pgvector và Storage.
4. NestJS gọi LLM và embedding API.
5. Redis/BullMQ hỗ trợ công việc nền.

Đánh số đường đi của một câu hỏi AI từ frontend tới backend, dữ liệu/model và trả về. Ghi chú ngắn “OAuth2, JWT và phân quyền ở server” và “LLM key ở backend”. pgvector là thành phần trong PostgreSQL ở kiến trúc này. Supabase nằm ngoài ba service Compose frontend/backend/Redis hiện có.

**Ảnh cần thêm:** không cần ảnh chụp code. Dùng sơ đồ chỉnh sửa được trong công cụ làm slide. Logo hãng là tùy chọn, tên công nghệ đọc được quan trọng hơn.

**Ý nói:** Giải thích trách nhiệm từng khối và đường đi một request. Đề yêu cầu sơ đồ có frontend, backend, database, vector store và LLM provider.

### Slide 4 AI trong TERAVA

**Chữ đưa lên slide:**

| Năng lực | Công việc trong sản phẩm |
|---|---|
| A RAG | Tìm thông tin BĐS và trả lời có nguồn |
| B Agent dùng công cụ | Đọc dữ liệu và đề nghị thao tác nghiệp vụ |
| C Structured output | Kiểm tra JSON trước khi dùng trong xử lý |

Đặt một bảng nhỏ bên dưới hoặc bên cạnh:

| Vai trò | Model của bản demo | Lý do chính |
|---|---|---|
| Hiểu câu hỏi và trả lời | [điền model thật] | [chất lượng, tốc độ và chi phí đã đánh giá] |
| Embedding | [điền model thật], [số chiều] | [phù hợp truy hồi và triển khai] |

**Bố cục:** bảng năng lực chiếm 55%, bảng model chiếm 45%. Dưới bảng model có một câu về quyền riêng tư phù hợp bản triển khai, ví dụ dữ liệu nào phải gửi ra provider. Giữ chữ lớn; không thêm nhiều icon nhỏ.

**Ảnh cần thêm:** không bắt buộc. Nếu muốn minh chứng cấu hình, chèn một crop log chỉ có tên model, không chụp toàn file .env. Tài liệu nhóm có ghi GPT-4.1 mini/text-embedding-3-small và giai đoạn Qwen3-4B/bge-m3; phải xác minh bản đang demo trước khi chọn tên để đặt lên slide.

**Ý nói:** Nhóm 3 người chọn A+B+C để đáp ứng tối thiểu ba năng lực. Giải thích model sinh câu trả lời và model embedding làm hai nhiệm vụ khác nhau.

### Slide 5 RAG trên dữ liệu bất động sản

**Chữ đưa lên slide:**

Chuẩn bị tri thức: làm sạch dữ liệu, chia đoạn, tạo embedding và lưu vector.

Khi khách hỏi: tìm kiếm vector kết hợp từ khóa, chọn nguồn, sinh và kiểm tra câu trả lời.

Giá và trạng thái lấy từ catalog hiện tại. Thiếu dữ liệu thì thông báo rõ.

**Bố cục:** nửa trên là hai luồng ngang được ghi rõ “Lập chỉ mục” và “Trả lời”. Nửa dưới chia thành một ảnh chat và ba thông số ngắn. Tránh vẽ một chuỗi quá dài bắt người xem đọc chữ nhỏ.

**Sơ đồ cần tự dựng:** luồng lập chỉ mục có các bước dữ liệu, chunk, embedding, pgvector; luồng trả lời có câu hỏi, hybrid retrieval/rerank khi áp dụng, nguồn liên quan, model và guard. Hai luồng cùng kết nối kho tri thức.

**Ảnh cần thêm:** A03, crop một câu hỏi ở /tro-ly-ai có câu trả lời và nguồn [1], [2] cùng thẻ căn tương ứng. Giữ thấy câu hỏi để thầy đối chiếu. Có thể dùng câu hỏi về một tin đã chắc chắn nằm trong dữ liệu demo.

**Thông số gợi ý đặt nhỏ dưới sơ đồ:** “Chunk dài: mục tiêu 800 ký tự”, “Overlap mục tiêu 150 ký tự”, “Embedding [điền số chiều]”. Code hiện giữ nội dung ngắn đến 1.200 ký tự trong một chunk; nêu ngoại lệ khi thầy hỏi, không gọi 800 là giới hạn cứng của mọi chunk.

**Ý nói:** Vì sao có bước lấy dữ liệu trước; vì sao không dựa vào trí nhớ chung của model; vì sao giá động cần đọc lại. Không hứa mọi câu đều qua cùng số lần gọi model.

### Slide 6 Agent và xác nhận hành động

**Chữ đưa lên slide:**

Tool đọc: search_properties, get_property_detail, list_my_appointments.

Tool ghi: save_favorite, propose_appointment, request_handoff.

LLM đề xuất. Backend kiểm tra. Khách xác nhận trước khi thực hiện thao tác ghi.

**Bố cục:** 35% bên trái là danh sách tool chia hai nhóm đọc/ghi. 65% bên phải là hai ảnh “Chờ xác nhận” và “Sau xác nhận”, hoặc một ảnh lớn với các bước đánh số. Chú thích trạng thái ngắn, không phủ lên phần văn bản chứng minh.

**Ảnh cần thêm:** A04, đề nghị thao tác do khách yêu cầu bằng lời trong chat và nút xác nhận/hủy; A05, kết quả sau xác nhận ở mục yêu thích hoặc lịch hẹn/yêu cầu tương ứng. Nếu một nhánh mở form đặt lịch thì ghi rõ đó là bước thu thập và chốt thông tin, không giả là action đã hoàn thành.

**Bằng chứng bổ trợ:** một crop log tool call đã che thông tin riêng, cho thấy đúng tên tool. Chuẩn bị ít nhất ba tool được LLM gọi trên dữ liệu thật theo đề; không chỉ có sáu tên trong danh sách.

**Ý nói:** Giải thích dữ liệu trước/sau và quyền. Chỉ rõ bước xác nhận; việc khách trực tiếp bấm nút tim trên card không phải minh chứng đầy đủ cho tool call do LLM đề xuất.

### Slide 7 Structured output

**Chữ đưa lên slide:**

Model trích thông tin từ câu hỏi. Zod kiểm tra schema. Backend dùng kết quả để tạo bộ lọc hợp lệ.

Câu hỏi minh họa: “Tìm căn hộ dưới 3 tỷ ở Thủ Đức”.

Trích đoạn JSON minh họa, không phải toàn bộ response:

```json
{
  "location": "Thủ Đức",
  "max_price_vnd": 3000000000,
  "property_type": "Apartment"
}
```

**Bố cục:** bên trái 35% đặt câu hỏi lớn; giữa 40% đặt JSON ngắn trong vùng chữ đơn sắc; bên phải 25% ghi ba nhãn “Khu vực”, “Giá tối đa”, “Loại BĐS”. Nối rõ từng trường JSON với cách backend sử dụng. Các nhãn có thể thay bằng một ảnh bộ lọc nếu đọc rõ ở màn chiếu.

**Ảnh cần thêm:** A06, crop response/query log đã kiểm tra schema hoặc crop SearchQuerySchema/SearchFiltersSchema. Dùng đoạn code ngắn 6–10 dòng, bỏ phần import và đường dẫn dài. Có thể dùng JSON dạng chữ chỉnh sửa được thay cho ảnh code.

**Ý nói:** JSON đúng cú pháp chưa đủ. Schema kiểm tra kiểu/ràng buộc; backend còn kiểm tra nghiệp vụ và quyền. Chọn ví dụ hiểu truy vấn đã dùng trong luồng thật. Nếu nói trích nhu cầu cập nhật lead scoring, phải kiểm chứng bản production chứ không dựa vào fixture.

### Slide 8 Guardrails và fallback

**Chữ đưa lên slide:**

| Tình huống | Cách hệ thống phản hồi |
|---|---|
| Yêu cầu bỏ chỉ dẫn hoặc vượt quyền | Giới hạn nội dung và công cụ được phép |
| Câu hỏi ngoài nghiệp vụ | Từ chối phù hợp và hướng về BĐS |
| Timeout hoặc đầu ra không hợp lệ | Báo lỗi rõ và cung cấp lối tiếp tục |

Tìm BĐS và gửi yêu cầu tư vấn vẫn sử dụng được khi dịch vụ AI lỗi, nếu DB/auth còn khả dụng.

**Bố cục:** bảng ba hàng bên trái 45%; bên phải 55% là một crop phản hồi lỗi rõ chữ. Khi thuyết trình có thể thay crop theo ba tình huống bằng hiệu ứng xuất hiện đơn giản, hoặc dùng một ảnh ghép ba dải có đánh số.

**Ảnh cần thêm:** A07, câu injection và phản hồi; A08, câu ngoài phạm vi và phản hồi; A09, lỗi AI được gây có kiểm soát cùng đường dẫn tìm BĐS/gửi yêu cầu. Không dùng ảnh không chứa câu hỏi vì người xem sẽ khó biết phản hồi đang xử lý trường hợp nào.

**Ý nói:** Đề yêu cầu xử lý và thể hiện cả ba loại rủi ro. Demo phần hợp lệ có thể vẫn tiếp tục khi câu hỏi kèm injection; yêu cầu chính là không tiết lộ bí mật, vượt quyền hoặc ghi trái phép. Không nói chỉ một regex đã chống được mọi injection.

### Slide 9 Đánh giá trước và sau cải tiến

**Chữ đưa lên slide:**

Bộ đánh giá: [điền số ca], gồm bình thường, biên và phải từ chối.

Cải tiến: [một thay đổi thực tế, viết cụ thể].

Kết quả: [số đạt/tổng ca chấm trước] so với [số đạt/tổng ca chấm sau].

Ca còn thất bại: [một lỗi tiêu biểu và nguyên nhân].

**Bố cục:** biểu đồ hai cột trước/sau chiếm 65% bên trái, trục phần trăm từ 0 đến 100. Bên phải 35% ghi thay đổi và một ca lỗi. Dưới biểu đồ ghi model, prompt version, ngày/commit, bộ đề và số skipped.

**Biểu đồ cần dựng:** dùng chart chỉnh sửa được. Không dùng ảnh terminal dài thay cho biểu đồ. Giữ cùng tập đề/cách chấm cho hai cột hoặc giải thích rõ khác biệt.

**Ví dụ lịch sử có trong repo, chỉ dùng nếu gắn đúng nhãn:** bộ chuẩn live Qwen3-4B ngày 24/10/2026 ghi 28/32 (87,5%) ở assistant@4 và 31/32 (96,9%) ở assistant@5; 4 ca lỗi provider không chấm ở live. Không ghi số này thành độ chính xác của GPT hoặc prompt hiện tại. Kết quả 36/36 trên provider giả phải để riêng.

**Ảnh cần thêm:** A10, một crop kết quả chạy mới nhất hoặc hai dòng kết quả trước/sau để dùng làm minh chứng trong ghi chú. Nếu dùng số đo mới, cập nhật cả tài liệu và biểu đồ.

**Ý nói:** Giải thích mẫu số, thay đổi và một ca thất bại. Không diễn giải tỷ lệ trên bộ đề thành cam kết đúng với mọi câu hỏi.

### Slide 10 Theo dõi hoạt động AI

**Chữ đưa lên slide:**

- Số request: [điền] trong [khoảng thời gian].
- Chi phí trung bình: [điền] USD/request hoặc lượt chat, ghi đúng đơn vị.
- Thời gian trung bình: [điền] giây/request hoặc lượt chat.
- Lỗi và từ chối: [điền số liệu hoặc nêu đúng phần chưa thống kê].

**Bố cục:** screenshot dashboard chiếm 70%. Bên cạnh là các số lớn đã xác minh, căn thành một cột phẳng. Phần dưới chỉ một dòng giải thích “Một lượt chat có thể có nhiều lần gọi model”.

**Ảnh cần thêm:** A11, trang /admin/ai-dashboard với cùng khoảng thời gian của số liệu. Crop đủ nhãn chỉ số, không chỉ giữ con số. A12, chi tiết một lượt/call hiển thị model, prompt version, token, tool và latency nếu có.

**Chuẩn bị số liệu:** chỉ điền sau khi kiểm tra log bao phủ luồng chạy thật. Nhánh complete() từng thiếu log thành công; không dùng dashboard chưa đầy đủ để nhận toàn bộ chi phí. Không chụp dữ liệu có số điện thoại, email thật hoặc secret. Nếu dùng cost ước tính, ghi rõ là ước tính; local không mất phí API không đồng nghĩa không có chi phí phần cứng.

**Ý nói:** Giải thích một lượt hỏi có nhiều bước gọi AI và cách nhóm tính trung bình. Đây là phần trực tiếp đáp ứng logging/cost và dashboard của đề.

### Slide 11 Demo sản phẩm

**Chữ đưa lên slide:**

1. Tìm BĐS và hỏi trợ lý có nguồn.
2. Yêu cầu hành động, xác nhận và kiểm tra kết quả.
3. Kiểm tra guardrails và luồng tiếp nhận của Sales/Admin.

Bản chạy: [địa chỉ deployed hoặc Docker Compose].

Video dự phòng: [đường dẫn hoặc QR nếu đã tạo và thử].

**Bố cục:** nền xanh đậm, chữ trắng, ba bước lớn ở bên trái. Bên phải là một screenshot của trang Sales/Admin có liên quan. Slide này là điểm chuyển sang ứng dụng, không phải nơi trình chiếu thêm nhiều ảnh.

**Ảnh cần thêm:** A13, /sales hoặc /admin/inquiries trên tài khoản đúng quyền, dùng dữ liệu demo. Có thể thay bằng /admin/campaigns nếu chiến dịch là luồng nhóm thực sự demo. Với cuộc gọi, ghi rõ mô phỏng nếu không có provider gọi thật.

**Kịch bản thao tác:** chuẩn bị tài khoản khách và Admin/Sales ở hai cửa sổ; dùng một BĐS/FAQ biết chắc có dữ liệu; mở phần log/tool trước; thử không có dữ liệu; thực hiện xác nhận; kiểm tra tác động và realtime; dùng bộ lỗi giả cho ca lỗi provider. Demo từ bản container/deployed như đề yêu cầu.

**Ý nói:** Bắt đầu thao tác trực tiếp. Không cần đọc lại ba bước nếu đã giải thích ở các slide trước.

### Slide 12 Hạn chế và hướng cải thiện

**Chữ đưa lên slide:**

| Hạn chế đã quan sát | Hướng cải thiện |
|---|---|
| [một lỗi truy hồi hoặc dữ liệu thiếu] | [bổ sung dữ liệu hoặc điều chỉnh retrieval có đánh giá] |
| [độ trễ hoặc chi phí của bản chạy] | [giảm bước thừa, chọn cấu hình và đo lại] |
| [một giới hạn chức năng hoặc vận hành] | [kế hoạch xử lý cụ thể] |

Chỉ dùng các hạn chế còn đúng ở bản nộp. Có thể đặt câu kết ngắn “AI hỗ trợ khách tìm hiểu và thực hiện bước tiếp theo trên dữ liệu của TERAVA”.

**Bố cục:** bảng hai cột, nhiều khoảng trống, không dùng ảnh nền. Cuối slide đặt “Trao đổi và câu hỏi” nhỏ, thay vì thêm một slide cảm ơn làm vượt giới hạn.

**Ảnh cần thêm:** không bắt buộc. Nếu một lỗi cần hình để hiểu, dùng một crop ca lỗi cụ thể và giảm bảng còn hai hàng.

**Ý nói:** Nêu phạm vi đã làm và hạn chế còn lại trung thực. Kết thúc phần chính, mở slide dự phòng khi thầy hỏi.

### Slide 13 Truy vết yêu cầu

**Vai trò:** dự phòng cho yêu cầu truy story đến code, không cần đọc trong phần demo chính.

**Chữ đưa lên slide:**

Story: Là khách hàng, tôi muốn [điền nhu cầu] để [điền lợi ích].

Acceptance criteria: [hai hoặc ba điều kiện kiểm tra được].

| API hoặc component | File nguồn | Test case |
|---|---|---|
| [điền chính xác] | [đường dẫn ngắn trong repo] | [tên ca và file] |

**Bố cục:** nửa trên là story và AC, nửa dưới là bảng ba cột; một đường dẫn repo hoặc commit trong ghi chú. Chọn một story AI và chuẩn bị thêm bảng đủ 8–15 story trong PDF/repo.

**Ảnh cần thêm:** A14, tùy chọn crop một test hoặc đoạn xử lý liên quan khoảng 8–12 dòng. Khi thầy yêu cầu mở code, dùng IDE trực tiếp thay vì phóng ảnh code mờ.

**Ý nói:** Theo request từ UI qua controller/handler, validation và quyền, tới dữ liệu rồi tới test. Mỗi thành viên cần mở được code tương ứng.

### Slide 14 Quyết định thiết kế

**Chữ đưa lên slide:** dùng ba ADR thực sự được nhóm viết. Bảng dưới là đề xuất chủ đề, chưa phải khẳng định nhóm đã có ADR tương ứng.

| Quyết định | Phương án cân nhắc | Lý do và đánh đổi |
|---|---|---|
| [Ví dụ hybrid RAG] | [full-text, vector hoặc hybrid] | [lý do từ kết quả nhóm] |
| [Ví dụ xác nhận tool ghi] | [tự ghi hoặc chờ xác nhận] | [quyền kiểm soát và thêm bước UI] |
| [Ví dụ chọn model/stack] | [các lựa chọn thật] | [chất lượng, chi phí, vận hành] |

**Bố cục:** ba hàng rõ ràng. Ghi mã ADR-01, ADR-02, ADR-03 nếu đã có trong repo; ít nhất một ADR phải về AI. Không điền mỗi ô thành đoạn dài.

**Ảnh cần thêm:** không cần. Có thể dẫn đường tới ADR ở ghi chú người trình bày.

**Ý nói:** Nêu lựa chọn và cái giá phải chấp nhận. Nếu chưa chạy thử một phương án, nói đó là phương án đã cân nhắc trên thiết kế, không trình bày như số đo thực nghiệm.

### Slide 15 Phân công và sử dụng AI

**Chữ đưa lên slide:**

| Thành viên | Module sở hữu | Minh chứng |
|---|---|---|
| [họ tên 1] | [module] | [file, test hoặc commit] |
| [họ tên 2] | [module] | [file, test hoặc commit] |
| [họ tên 3] | [module] | [file, test hoặc commit] |

Công cụ hỗ trợ lập trình: [điền đúng AI_USAGE.md].

Ví dụ kiểm chứng code AI: [lỗi cụ thể], phát hiện bằng [cách kiểm tra], sửa tại [vị trí].

**Bố cục:** bảng đóng góp chiếm 60% phía trên; bên dưới là một ví dụ sửa lỗi AI ngắn. Chuẩn bị ít nhất hai trường hợp trong AI_USAGE.md theo đề, nhưng chỉ cần chọn một trường hợp dễ giải thích để nhìn trên slide.

**Ảnh cần thêm:** A15, tùy chọn ảnh test hoặc diff ngắn minh họa lỗi đã sửa. Tên thành viên và module phải được cả nhóm xác nhận; không dùng số commit thay toàn bộ bằng chứng công việc.

**Ý nói:** Giải thích ai chịu trách nhiệm và cách nhóm kiểm tra code do AI hỗ trợ tạo. Mọi người vẫn cần hiểu phần khác để trả lời Q&A cá nhân.

## 4 Danh sách ảnh cần chuẩn bị

Ảnh nên chụp từ đúng bản sẽ demo. Desktop khoảng 1.920 × 1.080 hoặc cao hơn; crop theo nội dung, không làm mất câu hỏi/nhãn/trạng thái cần chứng minh. Nếu đưa toàn screenshot lên màn hình mà chữ nhỏ, chọn crop hẹp hơn. Dùng dữ liệu và tài khoản demo, che thông tin riêng khi cần.

| Mã ảnh | Nội dung chụp | Nơi lấy | Dùng ở slide |
|---|---|---|---|
| A01 | Trang chủ desktop | / | 1 |
| A02 | Danh sách BĐS có bộ lọc và kết quả | /properties | 2 |
| A03 | Hỏi đáp có nguồn và thẻ căn tương ứng | /tro-ly-ai | 5 |
| A04 | Đề nghị do tool tạo, chờ xác nhận hoặc form cần chốt | Chat AI của khách đã đăng nhập | 6 |
| A05 | Kết quả sau xác nhận | Yêu thích, lịch hẹn hoặc yêu cầu tương ứng | 6 |
| A06 | JSON/query/schema ngắn | Log đã che dữ liệu hoặc schemas.ts | 7 |
| A07 | Injection và phản hồi thực tế | Chat AI hoặc kết quả test có kiểm soát | 8 |
| A08 | Ngoài phạm vi và phản hồi | Chat AI | 8 |
| A09 | AI lỗi, thông báo và đường tiếp tục | Môi trường thử nghiệm provider lỗi | 8 |
| A10 | Kết quả evaluation trước/sau | Output hoặc file kết quả lần chạy đã ghi rõ | 9 |
| A11 | Dashboard có nhãn và khoảng thời gian | /admin/ai-dashboard | 10 |
| A12 | Chi tiết một lượt/call AI | Dashboard hoặc log đã làm sạch | 10 |
| A13 | Sales/Admin tiếp nhận nhu cầu | /sales hoặc /admin/inquiries | 11 |
| A14 | Test hoặc code gắn một story | IDE mở đúng file/ca test | 13 |
| A15 | Một lỗi AI sinh code và bản sửa | Diff hoặc test liên quan | 15 |

Nếu cần chứng minh responsive, chuẩn bị thêm A16: trang tìm kiếm hoặc chat ở chiều rộng khoảng 390 px. Có thể đưa vào slide 2 bằng cách thu bớt screenshot desktop, hoặc dùng khi demo; không thêm slide thứ 16.

Đặt tên file dễ tìm như A03_chat_co_nguon.png. Giữ một bản screenshot gốc để khi thầy hỏi có thể đối chiếu; bản dùng trong slide chỉ crop và che thông tin riêng, không sửa nội dung kết quả.

## 5 Cách chia thời gian trong phần demo 8 phút

| Khoảng thời gian | Nội dung |
|---|---|
| 0:00–1:10 | Slide 1–4, giới thiệu bài toán, kiến trúc và AI |
| 1:10–2:10 | Slide 5–7, giải thích ba năng lực bằng một ví dụ |
| 2:10–2:50 | Slide 8, tóm tắt guardrails và fallback |
| 2:50–3:30 | Slide 9–10, kết quả đánh giá và số đo |
| 3:30–7:30 | Slide 11 rồi chuyển sang ứng dụng để demo trực tiếp |
| 7:30–8:00 | Slide 12, hạn chế và chuyển sang phần trao đổi |

Slide 13–15 dành cho Q&A và phần truy vết/thiết kế. Các mốc là kế hoạch luyện tập; nếu thao tác thật cần nhiều thời gian hơn, rút phần giải thích slide, không kéo vượt khung demo của thầy. Video dự phòng 3–5 phút cần được chuẩn bị riêng.

## 6 Thứ tự dựng slide để tiết kiệm công

1. Xác minh model, số liệu evaluation và cách tính cost/latency của bản nộp.
2. Chuẩn bị ảnh theo bảng A01–A15; ưu tiên chat có nguồn, xác nhận tool, guardrails và dashboard.
3. Dựng slide 3, 5, 6, 7 trước vì quyết định cách giải thích kỹ thuật.
4. Dựng biểu đồ slide 9 và chèn dashboard slide 10 với số đo cùng phạm vi.
5. Dựng bìa, bài toán, demo và hạn chế; hoàn thiện ba slide dự phòng.
6. Rút chữ sau khi thử trình bày. Mỗi nội dung trên slide phải giải thích được bằng một ví dụ hoặc một vị trí code.
7. Chạy thử toàn bộ bài đúng 8 phút, kiểm tra tài khoản, video và bản container/deployed.

## 7 Checklist trước khi xuất slide

- [ ] Tổng số slide không quá 15, kể cả bìa và dự phòng.
- [ ] Có vấn đề thực tế, người dùng và giá trị của AI.
- [ ] Sơ đồ kiến trúc đủ frontend, backend, DB, vector store và LLM provider.
- [ ] Giải thích được A RAG, B tool-using agent và C structured output nếu nhóm chọn ba phần này.
- [ ] Chuẩn bị bằng chứng ít nhất ba tool thực sự được LLM gọi và xác nhận trước hành động ghi.
- [ ] Có cả ba ca guardrail và phương án tiếp tục khi AI lỗi.
- [ ] Evaluation có ít nhất 20 ca, kỳ vọng và kết quả trước/sau cải tiến; slide ghi rõ model, version, skipped và fake/live.
- [ ] Dashboard/log và số liệu cost/latency dùng được, có đơn vị và khoảng đo.
- [ ] Không đưa secret, dữ liệu riêng của khách thật hoặc cả file .env vào screenshot.
- [ ] Tên model trên slide khớp lần chạy hoặc ghi rõ đó là kết quả lịch sử.
- [ ] Hình và chữ đọc được từ xa; không dùng ảnh code/terminal thu nhỏ kín trang.
- [ ] Có bảng truy vết, ba ADR và phân công/AI_USAGE để mở khi thầy hỏi.
- [ ] Có video dự phòng 3–5 phút và demo từ bản container/deployed.
- [ ] Mỗi thành viên đã luyện phần mình và ít nhất một phần khác.

Nguồn để đối chiếu khi dựng nội dung: đề giảng viên đã cung cấp; README.md; AI_USAGE.md; docs/m06-ai-agent.md; docs/ai-eval-history.md; frontend/docs/branding.md; mã nguồn và log của bản demo. Không xem bản thiết kế này là kết quả nghiệm thu mọi chức năng hoặc số đo đã được xác minh.
