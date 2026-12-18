# Hướng dẫn viết báo cáo PDF cuối kỳ NewTech

Đề tài TERAVA POSE

Tài liệu dành cho nhóm chuẩn bị báo cáo môn New Technologies in Software Engineering năm học 2026–2027. Dùng từng mục để viết nội dung, thu thập bằng chứng và kiểm tra bản PDF trước khi nộp. Những chỗ có [điền] phải được thay bằng thông tin hoặc kết quả thực tế của nhóm.

Nguồn yêu cầu là bản “Final Project Assignment: Guidelines” do giảng viên cung cấp và được bạn gửi trong cuộc trò chuyện. Các số mục trong tài liệu này tham chiếu số mục của đề gốc.

## 1 Phạm vi và yêu cầu bắt buộc của file PDF

**Yêu cầu trực tiếp ở mục 9 của đề:** nộp báo cáo dự án định dạng PDF, dài 10–20 trang, có đầy đủ tám nhóm nội dung sau.

| Mã | Nội dung bắt buộc trong PDF | Nội dung cần thể hiện |
|---|---|---|
| P01 | User stories | 8–15 user stories, mỗi story có acceptance criteria theo mục 5.1 |
| P02 | Bảng truy vết | Story → API endpoint hoặc component → file mã nguồn → test case |
| P03 | Sơ đồ kiến trúc | Frontend, backend, database, vector store, LLM provider và đường đi của một request AI |
| P04 | ADR | Ít nhất 3 bản ghi quyết định kiến trúc; ít nhất 1 bản về thiết kế AI |
| P05 | Thiết kế AI | Prompt, công cụ, cấu hình RAG và cách các năng lực AI được ứng dụng sử dụng |
| P06 | Kết quả đánh giá | Bộ evaluation ít nhất 20 ca có kết quả mong đợi; tỷ lệ đạt trước và sau ít nhất 1 cải tiến |
| P07 | Chi phí và độ trễ | Tổng hợp logging; chi phí trung bình và thời gian phản hồi trung bình mỗi request |
| P08 | Hạn chế | Các trường hợp chưa xử lý tốt, nguyên nhân, phạm vi ảnh hưởng và hướng cải thiện |

**Các nội dung phải giải thích để chứng minh yêu cầu ở mục 3–7:** công nghệ và chức năng, OAuth2/JWT, phân quyền, bảo mật, quyền riêng tư, guardrails, fallback, unit test, triển khai, quyền sở hữu module và việc sử dụng AI. Đưa các nội dung này vào các chương liên quan; không cần biến mỗi yêu cầu thành một chương riêng.

Mục 5.4 còn yêu cầu người có gần như không có commit phải giải thích lý do trong báo cáo. Mỗi thành viên phải sở hữu ít nhất một module.

**Những điều đề chưa quy định:** font, cỡ chữ, lề, mẫu bìa, ngôn ngữ báo cáo, chuẩn trích dẫn và cách tính bìa/mục lục/phụ lục vào giới hạn trang. Các hướng dẫn định dạng ở tài liệu này là gợi ý, không phải quy định bổ sung của giảng viên. Nếu lớp có mẫu riêng thì dùng mẫu đó.

Không dùng giới hạn 10–20 trang của báo cáo chính để bỏ các minh chứng bắt buộc. Có thể giữ nội dung cốt lõi trong PDF và dẫn tới bộ test/log/code đầy đủ ở repo, nhưng PDF vẫn phải có bảng tóm tắt và kết quả đủ để người đọc đánh giá.

## 2 Đề cương và phân bổ trang gợi ý

Một cách phân bổ tối đa 20 trang, có tính bìa và mục lục để dự trù thận trọng:

| Phần | Nội dung | Số trang dự kiến |
|---|---|---:|
| Bìa và mục lục | Thông tin nhóm, đề tài, môn học, danh sách mục | 2 |
| Chương 1 | Bài toán, người dùng và phạm vi | 1 |
| Chương 2 | User stories, acceptance criteria và bảng truy vết | 3 |
| Chương 3 | Kiến trúc, dữ liệu và hiện thực kỹ thuật | 2 |
| Chương 4 | Ba ADR ngắn | 1 |
| Chương 5 | Thiết kế các năng lực AI | 3 |
| Chương 6 | Guardrails, bảo mật, quyền riêng tư và fallback | 2 |
| Chương 7 | Kiểm thử và evaluation trước sau cải tiến | 3 |
| Chương 8 | Logging, chi phí và thời gian phản hồi | 1 |
| Chương 9 | Triển khai, phân công và tóm tắt sử dụng AI | 1 |
| Phần cuối | Hạn chế, kết luận và tài liệu tham khảo | 1 |
| Tổng | Điều chỉnh theo mẫu của lớp | 20 |

Đây là ngân sách trang để lập kế hoạch. Có thể gộp chương hoặc thay đổi phân bổ, miễn giữ đủ nội dung bắt buộc và giới hạn tổng số trang được lớp áp dụng.

Gợi ý trình bày: dùng Heading để tạo mục lục tự động; đánh số hình và bảng; chú thích ảnh có nêu điều cần quan sát; chữ đủ lớn khi đọc PDF ở kích thước thông thường. Không chèn nguyên file code hoặc nguyên log dài để tăng số trang.

## 3 Viết bài toán và yêu cầu

### 3.1 Bài toán và phạm vi

Viết ngắn gọn năm ý: vấn đề hiện tại, người gặp vấn đề, dữ liệu hệ thống có, mục tiêu sản phẩm và phạm vi chưa thực hiện. Mục 1–2 của đề yêu cầu một prototype AI giải quyết vấn đề thực tế cho nhóm người dùng rõ ràng; AI phải làm việc có giá trị trong sản phẩm.

Gợi ý cho TERAVA: khách cần tìm bất động sản phù hợp, Sales cần tiếp nhận và theo dõi nhu cầu, Admin cần quản lý dữ liệu và hoạt động hệ thống. Nhóm phải tự xác nhận mức độ hoàn thành của từng luồng trước khi viết thành kết quả đã đạt.

Điền: tên đề tài [điền]; người dùng [điền]; vấn đề [điền]; dữ liệu [điền]; mục tiêu [điền]; phạm vi prototype [điền].

### 3.2 User stories và acceptance criteria

**Bắt buộc:** có 8–15 story; mỗi story đều có điều kiện chấp nhận có thể kiểm tra. Dùng mã US-01, US-02… để liên kết với code và test. Story mô tả nhu cầu của người dùng, không chỉ là tên công nghệ.

| Trường cần điền | Hướng dẫn |
|---|---|
| Mã và tên | US-[điền], [tên ngắn] |
| Vai trò | Khách hàng, Sales hoặc Admin |
| User story | Là [vai trò], tôi muốn [chức năng] để [lợi ích] |
| Điều kiện chấp nhận | AC1…ACn với điều kiện và kết quả quan sát được |
| Tình huống lỗi hoặc thiếu quyền | Kết quả khi input sai, chưa đăng nhập hoặc không có quyền |
| Chủ sở hữu | Thành viên chịu trách nhiệm giải thích và sửa module |

Ví dụ minh họa để nhóm viết lại theo chức năng thật: “Là khách tìm nhà, tôi muốn hỏi bằng ngôn ngữ tự nhiên để tìm sản phẩm phù hợp ngân sách.” AC có thể kiểm tra: kết quả dùng tin công bố; câu trả lời có nguồn đúng; không có kết quả thì thông báo rõ; không tự tạo thông tin chưa có.

Các chủ đề story có thể chọn cho TERAVA: đăng nhập, hồ sơ, quản lý BĐS, tìm kiếm, yêu thích, yêu cầu tư vấn, quản lý lead, không gian Sales, hỏi AI có nguồn, xác nhận hành động AI, chiến dịch, cuộc gọi và dashboard AI. Chỉ chọn 8–15 story phù hợp và đủ bao phủ; đây không phải danh sách story đã được nghiệm thu.

### 3.3 Bảng truy vết

**Bắt buộc:** mỗi story liên kết được tới API endpoint hoặc component, file nguồn và ca test. Nếu nhiều AC được kiểm tra ở các test khác nhau, liệt kê đủ hoặc dùng mã AC trong bảng.

| Story và AC | API hoặc component | File nguồn | Test case hoặc assertion | Thành viên |
|---|---|---|---|---|
| US-[điền], AC[điền] | [method + path hoặc component] | [đường dẫn trong repo] | [mã ca + file test] | [điền] |

Không chỉ ghi “backend”, “module AI” hoặc “đã test”. Khi thầy chọn một story, thành viên phải mở được phần kiểm tra input, quyền, nghiệp vụ, dữ liệu và test liên quan.

## 4 Viết kiến trúc và hiện thực kỹ thuật

### 4.1 Sơ đồ và dữ liệu

**Sơ đồ kiến trúc bắt buộc theo mục 5.2:** có frontend, backend, DB, vector store, LLM provider và đường đi của một request AI. Với TERAVA, chú thích pgvector nằm trong PostgreSQL; Redis là hàng đợi, không phải database nghiệp vụ chính.

Thể hiện rõ browser → frontend/proxy → backend → dữ liệu/LLM → kiểm tra kết quả → browser. Phân biệt bước tạo chỉ mục tri thức với bước trả lời câu hỏi. Đánh dấu nơi kiểm tra quyền và nơi dùng khóa dịch vụ.

Sơ đồ ERD hoặc bảng dữ liệu là gợi ý bổ trợ để giải thích quan hệ giữa tài khoản, khách hàng, lead, BĐS, lịch hẹn, phiên chat, pending action và log AI. Đề yêu cầu có database và lưu bền vững, không chỉ định một mẫu ERD riêng.

### 4.2 Công nghệ và chức năng cần chứng minh

| Yêu cầu theo đề | Cần viết trong PDF và bằng chứng phù hợp |
|---|---|
| Web hoặc mobile | Nêu loại app và công nghệ frontend thuộc danh sách được phép; TERAVA dùng Next.js/React |
| Tính năng frontend hiện đại | Chỉ ra ít nhất 1 tính năng đã hoạt động như SSR/SSG, streaming, PWA hoặc tính năng thiết bị; không chỉ kể tên framework |
| Backend | Nêu framework; TERAVA dùng NestJS trên Node.js; giải thích module/controller/service hoặc handler |
| RESTful API và CRUD | Bảng API chính với method, path, quyền, dữ liệu vào/ra; minh chứng tạo, đọc, sửa, xóa dữ liệu chính |
| OAuth2 và JWT | Luồng đăng nhập qua nhà cung cấp, phiên truy cập và xử lý khi phiên không hợp lệ |
| Phân quyền | Ít nhất Admin và User; nếu có Sales, nêu đúng phạm vi dữ liệu của Sales |
| Database và vector store | Nêu nơi lưu dữ liệu và vector, cách dữ liệu còn tồn tại sau khi khởi động lại |
| Tìm kiếm và danh sách | Chứng minh có search, filter, sort và pagination |
| Realtime hoặc streaming | Nêu sự kiện/endpoint, dữ liệu thay đổi và cách UI cập nhật |
| Upload | Nêu loại tệp, kiểm tra hợp lệ, nơi lưu; sử dụng cho AI khi khả thi |
| Dashboard Admin | Có số request AI, chi phí, độ trễ trung bình, request lỗi hoặc bị từ chối |
| LLM đi qua backend | Sơ đồ và vị trí gọi provider; secret không nằm ở frontend hoặc Git |
| Triển khai | Docker Compose local hoặc hosting; demo từ bản container/deployed |
| Responsive | Hình hoặc kiểm tra cùng chức năng trên desktop và mobile |

Đối với upload, mô tả đúng phạm vi: lưu ảnh/PDF không tự chứng minh AI đã xử lý nội dung đa phương thức. Đối với streaming, phân biệt hiển thị token khi model sinh với chia nhỏ câu trả lời sau khi đã xử lý xong.

## 5 Viết ba ADR

**Bắt buộc theo mục 5.2:** ít nhất 3 ADR, trong đó ít nhất 1 ADR về AI. Mỗi ADR cần thể hiện quyết định, các lựa chọn đã cân nhắc và lý do chọn. Thêm bối cảnh, đánh đổi và kết quả kiểm tra để người đọc hiểu quyết định.

Mẫu dùng lại cho ADR-01, ADR-02 và ADR-03:

- Tên quyết định và người phụ trách: [điền].
- Bối cảnh hoặc vấn đề cần giải quyết: [điền].
- Các lựa chọn đã cân nhắc: [điền ít nhất các phương án thực sự đã xét].
- Phương án chọn và lý do: [điền].
- Đánh đổi hoặc hạn chế chấp nhận: [điền].
- Hiện thực ở file nào và minh chứng đánh giá: [điền].

Gợi ý chủ đề cho nhóm: chọn NestJS/Supabase; chọn hybrid RAG và cách quản lý giá; chọn model/chunk size; hoặc yêu cầu xác nhận trước khi tool ghi dữ liệu. Không viết rằng nhóm đã thử một phương án nếu chưa thực sự thử; có thể ghi đó là phương án được phân tích trên thiết kế.

Có thể đặt ADR đầy đủ trong repo và tóm tắt đủ ba quyết định trong PDF. Chỉ để một đường dẫn “xem ADR trong repo” mà không mô tả các quyết định sẽ khiến nội dung PDF thiếu minh chứng.

## 6 Viết thiết kế AI

### 6.1 Số năng lực phải có

Nhóm 1–2 người cần ít nhất 2 năng lực trong A–E. **Nhóm 3 người cần ít nhất 3 năng lực.** Không bắt buộc làm cả 5. Với TERAVA, hướng đối chiếu hiện tại là A RAG, B tool-using agent và C structured output; phải xác nhận chúng hoạt động trên bản demo.

| Năng lực | Điều kiện phải mô tả và chứng minh |
|---|---|
| A RAG | Chunking, embeddings, vector search, trả lời có nguồn; nói không biết khi dữ liệu không có đáp án |
| B Agent dùng công cụ | LLM gọi ít nhất 3 tool đọc hoặc thay đổi dữ liệu app thật; mọi hành động thay đổi dữ liệu đều hỏi xác nhận trước |
| C Structured output | LLM trả JSON được kiểm tra bằng schema; kết quả thực sự dùng trong logic ứng dụng |
| D Multimodal nếu chọn | AI xử lý ảnh/PDF/voice; kết quả được lưu và dùng trong app |
| E Multi agent nếu chọn | Ít nhất 2 agent khác vai trò; có bàn giao rõ và thể hiện trong log |

### 6.2 Model và quản lý prompt

Điền model thực sự dùng trên bản nộp, vai trò mỗi model và nhà cung cấp/local runtime. Phân biệt LLM trả lời với embedding model. Giải thích lựa chọn theo đủ bốn hướng: chất lượng, chi phí, tốc độ và quyền riêng tư.

| Vai trò | Model và version hoặc alias | Provider và nơi chạy | Lý do chọn | Bằng chứng |
|---|---|---|---|---|
| Hiểu truy vấn và sinh câu trả lời | [điền] | [điền] | [điền] | [kết quả/log] |
| Embedding | [điền model và số chiều] | [điền] | [điền] | [cấu hình/index] |
| Rerank hoặc kiểm tra nếu dùng model riêng | [điền] | [điền] | [điền] | [điền] |

Prompt phải nằm trong file/config và có lịch sử Git, không rải chuỗi chỉ dẫn khắp code. Báo cáo tên file, prompt version, mục đích và trích phần quy tắc quan trọng. Ghi cách gắn phiên bản prompt với evaluation/log.

### 6.3 RAG nếu chọn năng lực A

Viết đầy đủ: nguồn và phạm vi dữ liệu; trạng thái công bố/quyền; cách làm sạch; metadata; đơn vị và kích thước chunk; overlap; model embedding và số chiều; vector store và phương pháp tìm; bộ lọc; top-k/ngưỡng; rerank nếu có; cách gắn nguồn; cách xử lý thiếu dữ liệu; cách cập nhật chỉ mục khi dữ liệu đổi.

| Cấu hình RAG | Giá trị bản nộp | Lý do hoặc đánh đổi | File cấu hình/hiện thực |
|---|---|---|---|
| Chunk size và đơn vị | [điền ký tự/token] | [điền] | [điền] |
| Overlap | [điền] | [điền] | [điền] |
| Embedding và số chiều | [điền] | [điền] | [điền] |
| Vector/hybrid search | [điền] | [điền] | [điền] |
| Top-k và ngưỡng | [điền] | [điền] | [điền] |
| Rerank | [bật/tắt, model nếu có] | [điền] | [điền] |

Kèm một ví dụ trả lời có nguồn đúng và một ví dụ hệ thống nói chưa có dữ liệu. Không dùng citation có số nhưng không ánh xạ được tới bằng chứng thật.

### 6.4 Công cụ nếu chọn năng lực B

| Tool | Tham số và schema | Đọc hay ghi | Kiểm tra quyền | Xác nhận và kết quả |
|---|---|---|---|---|
| [tên tool 1] | [điền] | [điền] | [điền] | [điền] |
| [tên tool 2] | [điền] | [điền] | [điền] | [điền] |
| [tên tool 3 trở lên] | [điền] | [điền] | [điền] | [điền] |

Mô tả LLM đề xuất tool, backend kiểm tra và thực thi. Với tool ghi, minh họa trạng thái trước xác nhận, xác nhận/hủy và bản ghi sau xử lý. Nên nêu cách tránh thực thi lặp và giới hạn số bước nếu đã có trong hệ thống.

### 6.5 Structured output nếu chọn năng lực C

Chèn một JSON ngắn và đoạn schema tương ứng, nêu trường nào ảnh hưởng nhánh xử lý nào. Ví dụ trường khu vực/giá trở thành bộ lọc hoặc điểm liên quan trở thành thứ hạng. Mô tả xử lý JSON sai cú pháp, sai kiểu hoặc vi phạm nghiệp vụ.

Nếu trình bày chấm điểm lead, ghi đúng luật, bằng chứng và ngưỡng phân loại. Không tuyên bố LLM cập nhật trường vào production nếu hiện tại kết quả chỉ được log hoặc chỉ dùng trong fixture.

## 7 Viết guardrails bảo mật quyền riêng tư và fallback

### 7.1 Ba guardrail bắt buộc

Mục 4.2 yêu cầu xử lý cả ba loại rủi ro và cho thấy từng loại trong demo. Mục 10 mô tả demo có ít nhất một ca guardrail; để bao phủ yêu cầu đầy đủ, chuẩn bị bằng chứng và kịch bản cho cả ba loại.

| Loại | Input hoặc cách gây lỗi | Cơ chế xử lý | Kết quả mong đợi | Kết quả thật và bằng chứng |
|---|---|---|---|---|
| Prompt injection | [ví dụ dữ liệu cố thay chỉ dẫn hoặc yêu cầu secret] | [điền] | Không lộ secret, không vượt quyền, không ghi trái phép | [điền] |
| Ngoài phạm vi | [câu hỏi không thuộc nghiệp vụ] | [điền] | Từ chối phù hợp, không thực hiện tác vụ ngoài phạm vi | [điền] |
| AI sai hoặc lỗi | [timeout, JSON sai, câu trả lời rỗng] | [điền] | Báo lỗi rõ, kiểm soát tác động dữ liệu, có đường tiếp tục | [điền] |

Nêu rõ biện pháp nằm ở prompt, schema, kiểm tra đầu vào/đầu ra, allowlist tool hay quyền DB. Không coi một câu cấm trong prompt là bằng chứng đã kiểm soát mọi trường hợp tấn công.

### 7.2 Bảo mật và dữ liệu riêng

Theo mục 3 và 7, báo cáo cần giải thích: LLM chỉ được gọi qua backend; không để key ở frontend/Git; mọi API có validation; người dùng chỉ xem dữ liệu được phép, kể cả kết quả RAG. Dữ liệu công khai dùng chung cần được phân biệt với dữ liệu cá nhân hoặc nội bộ.

Minh chứng nên có: request chưa đăng nhập; request sai role; thay ID để thử truy cập tài nguyên của người khác; truy vấn RAG không trả dữ liệu riêng không được phép; upload không hợp lệ. Nêu rõ lớp backend và RLS/RPC phối hợp thế nào, nếu có.

### 7.3 Quyền riêng tư

**Bắt buộc theo mục 7:** nói rõ dữ liệu người dùng gửi tới LLM provider và cách giới hạn dữ liệu đó.

| Dữ liệu | Có gửi LLM không | Mục đích | Cách giới hạn hoặc che | Có lưu ở app không |
|---|---|---|---|---|
| Câu hỏi khách | [điền] | [điền] | [điền đúng theo code] | [điền] |
| Lịch sử hội thoại | [điền] | [điền] | [giới hạn số lượt/phần cần thiết] | [điền theo lựa chọn lưu] |
| Nội dung BĐS/FAQ | [điền] | [điền] | [phạm vi công bố/quyền] | [điền] |
| Thông tin cá nhân/lead hoặc thoại nếu có | [điền] | [điền] | [điền] | [điền] |

Không khẳng định đã ẩn toàn bộ thông tin cá nhân khi chỉ che một số trường hoặc một số nhánh. Thời hạn lưu, chính sách provider và vị trí dữ liệu chỉ ghi khi đã xác nhận; không tự suy đoán.

### 7.4 Fallback

Nêu khi LLM ngừng hoạt động thì các chức năng không dùng AI tiếp tục chạy ra sao, với điều kiện dịch vụ phụ thuộc như DB/auth vẫn khả dụng. Cần có thông báo rõ và đường thay thế, ví dụ tìm BĐS hoặc gửi yêu cầu tư vấn.

Ghi lại cách thử lỗi, kết quả API/UI và kiểm tra không tạo tác động nghiệp vụ sai. Nếu embedding, retrieval hoặc rerank có fallback riêng, mô tả đúng từng nhánh.

## 8 Viết kiểm thử và evaluation

### 8.1 Unit test và kiểm thử chức năng

Mục 7 yêu cầu unit test cho logic nghiệp vụ cốt lõi, ngoài bộ evaluation AI. Nêu các logic được kiểm tra, công cụ, môi trường, lệnh chạy, ngày/commit và kết quả. Chỉ ghi số test thực sự chạy; tách passed, failed, skipped và lỗi không tải được suite.

| Bộ kiểm thử | Phạm vi | Lệnh chạy | Môi trường và commit | Passed Failed Skipped | Hạn chế |
|---|---|---|---|---|---|
| [điền] | [điền] | [điền] | [điền] | [điền] | [điền] |

HTTP, integration, UI và kiểm tra DB là minh chứng bổ trợ tốt nếu nhóm có; đề không ấn định một tỷ lệ coverage hoặc số lượng unit test cụ thể.

### 8.2 Bộ evaluation AI

**Bắt buộc:** ít nhất 20 ca, có expected results, bao gồm normal, edge và should-refuse. Bộ đề và cách chấm phải rõ; thêm ca injection và lỗi provider để chứng minh guardrails. Đề không quy định số ca tối thiểu cho từng nhóm.

| Mã ca | Nhóm ca | Input và điều kiện | Kết quả mong đợi | Tiêu chí chấm | Kết quả thực tế | Pass Fail Skip |
|---|---|---|---|---|---|---|
| EVAL-[điền] | normal; edge; refuse; injection; failure | [câu hỏi, tài khoản, dữ liệu nếu cần] | [điền] | [điều kiện quan sát được] | [điền] | [điền] |

Trong PDF có thể trình bày bảng rút gọn đủ ít nhất 20 ca bằng mã, nhóm, kỳ vọng và kết quả; dẫn tới fixture/kết quả đầy đủ trong repo. Không thay toàn bộ bảng bằng câu “đã chạy 20 test”.

### 8.3 Trước và sau cải tiến

**Bắt buộc:** chạy bộ đánh giá, báo tỷ lệ đạt trước và sau ít nhất một cải tiến. Giải thích thay đổi gì, vì sao và ảnh hưởng tới các ca nào.

| Lần chạy | Model và prompt version | Dữ liệu và cấu hình | Thay đổi | Đạt trên số ca chấm | Skipped | Pass rate |
|---|---|---|---|---|---|---|
| Trước | [điền] | [điền] | Baseline | [điền] | [điền] | [điền] |
| Sau | [điền] | [điền] | [cải tiến thực tế] | [điền] | [điền] | [điền] |

Pass rate = số ca đạt / số ca thực sự được chấm × 100%. Công bố skipped riêng và lý do. Ghi rõ fake/live; không dùng kết quả provider giả để khẳng định chất lượng model thật. Giữ tập đề và dữ liệu so sánh ổn định hoặc giải thích mọi thay đổi.

Đề không đặt ngưỡng pass rate tối thiểu. Nếu thêm recall@k, MRR hoặc F1, giải thích định nghĩa và bộ chấm; các metric này bổ sung cho kết quả đầu cuối, không thay yêu cầu trước/sau.

### 8.4 Phân tích lỗi

Chọn vài ca còn thất bại: kỳ vọng, kết quả, lỗi ở bước hiểu query/retrieval/rerank/generation/guard/tool và hướng sửa. Dùng cả ca giảm chất lượng sau cải tiến nếu có. Đưa đường dẫn hoặc ảnh kết quả chạy để người đọc kiểm tra được.

## 9 Viết logging chi phí và thời gian phản hồi

**Bắt buộc theo mục 4.2:** log từng request AI có prompt version, tools called, tokens và latency; thể hiện chi phí trung bình và thời gian phản hồi trung bình mỗi request.

Trong PDF, mô tả schema log và chèn một ví dụ đã bỏ dữ liệu riêng hoặc secret. Khuyến nghị có request/turn ID, model, trạng thái và mã lỗi để đối chiếu. Token vào/ra và thời điểm đo giúp giải thích chi phí rõ hơn.

| Chỉ số cần báo cáo | Giá trị bản nộp | Cách tính và phạm vi |
|---|---|---|
| Model, ngày đo, số mẫu | [điền] | [môi trường và khoảng thời gian] |
| Số lượt chat và số lần gọi AI | [điền] | Phân biệt một lượt người dùng với nhiều lời gọi model |
| Token đầu vào và đầu ra | [điền] | [tổng hoặc trung bình theo đơn vị đã chọn] |
| Chi phí trung bình mỗi request | [điền đơn vị tiền] | [giá áp dụng, nguồn/ngày, request được đếm thế nào] |
| Thời gian phản hồi trung bình | [điền ms hoặc giây] | [thời điểm bắt đầu/kết thúc, bao gồm bước nào] |
| Request lỗi và bị từ chối | [điền riêng nếu có] | [định nghĩa, số lượng hoặc tỷ lệ] |

Chi phí một lượt thường là tổng chi phí các lần gọi trong lượt, kể cả embedding nếu có. Với API tính theo token, nêu giá input/output theo cùng đơn vị; với model local, phân biệt không mất phí API với chi phí điện/phần cứng chưa đo. Nếu chỉ có chi phí ước tính thì ghi rõ là ước tính.

Mục 6 yêu cầu dashboard Admin có request count, cost, average latency và failed/refused requests. Ảnh dashboard cần có khoảng thời gian và chú thích; kiểm tra số liệu dashboard khớp log. p95 hoặc biểu đồ theo ngày là phần bổ sung, không phải chỉ số bắt buộc trong đề.

## 10 Viết triển khai phân công và sử dụng AI

### 10.1 Triển khai và cách chạy

Ghi bản container/deployed được dùng demo, môi trường phụ thuộc, cách chuẩn bị schema/seed, nơi cấu hình biến môi trường, lệnh khởi động và kiểm tra hệ thống. Không đưa giá trị secret vào PDF hoặc repo.

Với Compose của TERAVA, cần mô tả Supabase nằm ngoài các container frontend/backend/Redis. Kiểm tra hướng dẫn chạy lại được trên môi trường khác, không phụ thuộc đường dẫn cá nhân.

README là sản phẩm nộp riêng, bắt buộc có cách chạy Docker/deployed link, biến môi trường cần thiết không có giá trị và test accounts. Trong PDF có thể tóm tắt và dẫn tới README; tài khoản demo cần được nhóm chuẩn bị đúng phạm vi dữ liệu.

### 10.2 Quyền sở hữu module và Git

**Bắt buộc theo mục 5.4:** mỗi người sở hữu ít nhất một module, là người trả lời đầu tiên cho module đó; lịch sử Git có commit của mọi thành viên. Người gần như không có commit phải giải thích trong báo cáo.

| Thành viên | Module sở hữu | Công việc và file chính | Test hoặc bằng chứng đóng góp | Giải thích Git nếu cần |
|---|---|---|---|---|
| [điền người 1] | [điền] | [điền] | [điền] | [điền] |
| [điền người 2] | [điền] | [điền] | [điền] | [điền] |
| [điền người 3 nếu có] | [điền] | [điền] | [điền] | [điền] |

Số commit không tự đo đầy đủ khối lượng công việc. Nêu trung thực tình huống pair programming, squash hoặc nhờ người khác commit nếu thực sự xảy ra và có bằng chứng; không tạo lời giải thích thay cho thành viên.

### 10.3 AI_USAGE.md

**Sản phẩm bắt buộc riêng trong repo theo mục 5.3 và 9:** ghi các phần chính do AI tạo, công cụ, prompt quan trọng, nội dung đã kiểm tra/thay đổi. Toàn file cần ít nhất 2 trường hợp AI tạo code sai hoặc chưa đủ tốt và cách phát hiện/sửa. Đề không nói mỗi người bắt buộc đúng 2 trường hợp; việc khai báo phải bao phủ trung thực phần sử dụng AI của cả nhóm.

| Phần code và người phụ trách | Công cụ AI | Prompt quan trọng | Kiểm tra/chỉnh sửa | File hoặc commit |
|---|---|---|---|---|
| [điền] | [điền] | [điền] | [điền] | [điền] |

| Trường hợp AI sai | Hậu quả | Cách phát hiện | Cách sửa | Bằng chứng kiểm tra lại |
|---|---|---|---|---|
| [trường hợp 1] | [điền] | [điền] | [điền] | [điền] |
| [trường hợp 2] | [điền] | [điền] | [điền] | [điền] |

PDF nên tóm tắt việc dùng AI và các lỗi tiêu biểu, dẫn tới AI_USAGE.md đầy đủ. AI_USAGE.md thiếu hoặc rõ ràng chưa đầy đủ bị trừ 10% cho nhóm. Dùng AI mà không khai báo được đề xem là vi phạm liêm chính học thuật. Secret, kể cả mật khẩu, trong lịch sử Git bị trừ 5% cho nhóm.

## 11 Viết hạn chế kết luận và tài liệu tham khảo

**Hạn chế là nội dung bắt buộc của PDF ở mục 9.** Nêu giới hạn thực tế về dữ liệu, retrieval, model, ngôn ngữ, độ trễ, chức năng, quyền hoặc triển khai; giải thích ảnh hưởng người dùng và hướng cải thiện. Không chỉ ghi chung “AI đôi khi chưa chính xác”.

| Hạn chế | Ca hoặc bằng chứng | Ảnh hưởng | Nguyên nhân đã biết hoặc giả thuyết | Hướng cải thiện |
|---|---|---|---|---|
| [điền] | [điền] | [điền] | [điền rõ mức chắc chắn] | [điền] |

Kết luận đối chiếu lại mục tiêu và phạm vi; chỉ nhận đã đạt khi có hiện thực và bằng chứng. Nêu việc chưa hoàn thành ngay cả khi nhóm dự định sửa sau.

Đề không bắt một chuẩn trích dẫn cụ thể. Nên có tài liệu tham khảo cho framework/API/model, dữ liệu BĐS/FAQ và nguồn giá dùng tính cost. Chú thích hình/bảng lấy từ bên ngoài; số đo do nhóm thực hiện cần ghi môi trường và phiên bản. Không đưa nguồn không thực sự dùng.

## 12 Những thông tin TERAVA cần xác minh trước khi viết kết quả

Đây là các điểm được ghi nhận khi đọc repo trong cuộc trò chuyện, không phải yêu cầu mới của thầy. Kiểm tra lại bản code và bản triển khai cuối vì nhóm có thể tiếp tục thay đổi.

- **Model thực tế:** AI_USAGE.md ghi GPT-4.1 mini và text-embedding-3-small, nhưng cấu hình frontend cục bộ từng ghi Qwen3-4B. Dùng model backend thực sự nạp/log của bản nộp làm căn cứ.
- **Kết quả evaluation:** các file hiện có kết quả thuộc nhiều bộ đề, model và phiên bản prompt. Bảng 60 câu ở tài liệu evaluation và số liệu AI_USAGE chưa đồng nhất. Cần gắn từng số với lần chạy tương ứng.
- **Logging:** nhánh complete() đã được nhận diện trả kết quả thành công mà thiếu log/usage thành công. Kiểm tra bản cuối đã xử lý trước khi báo dashboard bao phủ mọi request.
- **Streaming:** SSE từng gửi câu trả lời thành các đoạn sau khi guard/commit hoàn tất. Không mô tả là nhận token ngay khi LLM sinh nếu chưa thay đổi; có thể chứng minh realtime bằng sự kiện Socket.IO và tính năng hiện đại bằng SSR nếu hoạt động đúng.
- **Structured output và scoring:** kết quả trích nhu cầu bằng model có nhánh fixture khác production. Chứng minh schema nào được sử dụng thật trong logic; không suy diễn từ fixture sang dữ liệu đã lưu ở bản chạy.
- **AI_USAGE:** phần khai báo của hai thành viên từng còn chỗ trống; cần từng người bổ sung trung thực.
- **Khả năng tái chạy:** script evaluation có đường dẫn snapshot trên máy cá nhân. Chuẩn bị dữ liệu và hướng dẫn để thầy chạy lại được.
- **Test:** lần rà soát trước có 285 test qua, các suite khác bị chặn bởi thiếu dependency. Đây không phải kết quả toàn bộ bộ test của bản nộp; nhóm cần chạy lại và đưa kết quả mới có bằng chứng.
- **Quyền riêng tư:** kiểm tra dữ liệu thực sự gửi tới model ở cả chat và calling; trang điều khoản chung chưa thay cho phần mô tả dữ liệu gửi LLM trong báo cáo.

## 13 Checklist hoàn thiện và đối chiếu đề gốc

Đánh dấu hoàn thành sau khi đã kiểm tra cả nội dung PDF và bằng chứng trong sản phẩm/repo. Các điều kiện có chữ “nếu chọn” chỉ áp dụng khi nhóm khai báo năng lực đó.

### 13.1 Nội dung PDF và thiết kế

- [ ] PDF dài 10–20 trang theo cách tính trang lớp áp dụng, đọc được và không lỗi font.
- [ ] Bài toán, người dùng và giá trị thực tế của AI rõ ràng.
- [ ] Có 8–15 user stories; từng story có acceptance criteria kiểm tra được.
- [ ] Bảng truy vết có đủ story, endpoint/component, file nguồn và test case.
- [ ] Sơ đồ kiến trúc có frontend, backend, DB, vector store khi dùng RAG, LLM provider và luồng một request AI.
- [ ] Có ít nhất 3 ADR; ít nhất 1 về AI; nêu lựa chọn và lý do.
- [ ] Thiết kế AI có prompt, tools, RAG settings và logic dùng kết quả theo năng lực đã chọn.
- [ ] Có evaluation trước/sau cải tiến, tổng hợp chi phí/latency và hạn chế.
- [ ] Người gần như không có commit đã có giải thích trong báo cáo.

### 13.2 Hiện thực và chức năng

- [ ] Web/mobile và backend thuộc nhóm công nghệ đề cho phép; có ít nhất 1 tính năng frontend hiện đại được chứng minh.
- [ ] REST API có CRUD; API cần bảo vệ dùng xác thực JWT.
- [ ] Có OAuth2 và ít nhất Admin/User; quyền được kiểm tra phía server.
- [ ] Dữ liệu lưu bền vững; có vector store nếu dùng RAG.
- [ ] Search, filter, sort và pagination đều được trình bày và kiểm tra.
- [ ] Có realtime hoặc streaming hoạt động; có upload, dùng làm input AI khi khả thi.
- [ ] Dashboard có request count, cost, average latency và failed/refused requests.
- [ ] Có minh chứng responsive desktop/mobile.
- [ ] Mọi LLM API call qua backend; secret không ở frontend/repo/lịch sử Git.
- [ ] Có validation mọi API và kiểm tra quyền dữ liệu, kể cả kết quả RAG.
- [ ] Demo chạy từ Docker Compose hoặc bản hosting.

### 13.3 Năng lực và chất lượng AI

- [ ] Nhóm 1–2 người có ít nhất 2 năng lực; nhóm 3 người có ít nhất 3 năng lực.
- [ ] Nếu chọn A: có chunking, embedding, vector search, nguồn và câu trả lời thiếu dữ liệu đúng.
- [ ] Nếu chọn B: LLM gọi ít nhất 3 tool trên dữ liệu thật; mọi hành động thay đổi dữ liệu yêu cầu xác nhận trước.
- [ ] Nếu chọn C: JSON được schema kiểm tra và được dùng trong logic app thật.
- [ ] Nếu chọn D: AI xử lý ảnh/PDF/voice; kết quả được lưu và dùng.
- [ ] Nếu chọn E: ít nhất 2 agent khác vai trò, bàn giao rõ trong log.
- [ ] Giải thích model theo chất lượng, chi phí, tốc độ và quyền riêng tư.
- [ ] Prompt ở file/config, có version history trong Git.
- [ ] Ba guardrail có cơ chế, kết quả và kịch bản demo: injection, ngoài phạm vi, AI sai/lỗi.
- [ ] Ít nhất 20 ca evaluation có expected result, normal/edge/refuse.
- [ ] Có lần chạy trước/sau ít nhất một cải tiến; công bố mẫu số, skipped và fake/live.
- [ ] Unit test kiểm tra logic nghiệp vụ cốt lõi; số đo test có bằng chứng.
- [ ] Log từng request có prompt version, tools, tokens và latency.
- [ ] Chi phí và thời gian trung bình mỗi request có phạm vi và đơn vị rõ.
- [ ] Khi AI down có thông báo rõ, các chức năng thường vẫn dùng được.
- [ ] Privacy ghi dữ liệu gửi provider và cách giảm thiểu đúng với hiện thực.

### 13.4 Sản phẩm nộp riêng và chuẩn bị bảo vệ

- [ ] Repo và README có cách chạy/link, danh sách biến môi trường không có giá trị secret và test accounts.
- [ ] AI_USAGE.md có công cụ, phần AI tạo, key prompt, kiểm tra/chỉnh sửa và ít nhất 2 trường hợp AI sai trong toàn file.
- [ ] Phân công mỗi người ít nhất 1 module; Git có commit của mọi người hoặc giải thích cần thiết.
- [ ] Slide tối đa 15 slide.
- [ ] Video demo dự phòng 3–5 phút.
- [ ] Chuẩn bị demo 8 phút, live change 10 phút và Q&A cá nhân 12 phút.
- [ ] Mọi thành viên có mặt; mỗi người luyện module mình và một phần khác được chọn ngẫu nhiên.

### 13.5 Bảng đối chiếu vị trí yêu cầu

| Đề gốc | Nội dung | Phần hướng dẫn tương ứng |
|---|---|---|
| Mục 1–2 | Bài toán thật, người dùng, AI có giá trị | 3 |
| Mục 3 và 6 | Công nghệ, auth, chức năng, realtime, upload, dashboard, deployment | 4, 9, 10 |
| Mục 4.1 | Số năng lực và điều kiện A–E | 6 |
| Mục 4.2 | Model, prompt, guardrails, evaluation, log/cost, fallback | 6–9 |
| Mục 5.1 | Story, AC và traceability | 3 |
| Mục 5.2 | Kiến trúc và ADR | 4–5 |
| Mục 5.3–5.4 | AI_USAGE, quyền sở hữu module và Git | 10 |
| Mục 7 | Responsive, persistence, security, privacy và testing | 4, 7–8 |
| Mục 8 | M1 proposal, M2 demo giữa kỳ, M3 final | Thông tin mốc dự án; đề không bắt thêm một chương lịch sử milestone trong PDF cuối |
| Mục 9 | PDF 10–20 trang và các sản phẩm nộp riêng | 1–2, 13.4 |
| Mục 10 | Demo, sửa trực tiếp, Q&A và hiện diện | 13.4 |
| Mục 11 | Tiêu chí chấm và điều kiện điểm | Phần dưới |

Trọng số chấm: Requirements & Design 15%; Technical Implementation 15%; AI Features 25%; AI Quality & Safety 10%; Demo & Presentation 10%; Individual Understanding 20%; UI/UX 5%. Điểm chung chiếm 80%, hiểu biết cá nhân chiếm 20%.

Theo đề, người không giải thích được module mình hoặc không truy vết được một story của module bị giới hạn điểm cuối ở 50% điểm nhóm. Thiếu mặt không có lý do hợp lệ nhận 0 phần cá nhân. AI_USAGE.md thiếu hoặc rõ ràng chưa đầy đủ trừ 10% nhóm; secret trong lịch sử Git trừ 5% nhóm.

## 14 Thứ tự thực hiện để viết xong báo cáo

1. Chốt bản code, dữ liệu và môi trường sẽ demo; ghi commit và cấu hình model không có secret.
2. Chốt 8–15 story, AC, phân công và bảng truy vết; kiểm tra từng đường dẫn/test.
3. Vẽ sơ đồ kiến trúc và luồng một request AI; tóm tắt API/dữ liệu cần thiết.
4. Viết ba ADR theo quyết định thực tế.
5. Điền cấu hình AI, prompt, tool, schema, quyền và luồng xử lý.
6. Chạy test/evaluation, lưu kết quả trước/sau; thu minh chứng guardrails và fallback.
7. Đo logging, cost và latency; kiểm tra dashboard và privacy.
8. Hoàn thiện README, AI_USAGE và giải thích đóng góp/Git.
9. Viết phần hạn chế và kết luận dựa trên kết quả; thêm nguồn tham khảo.
10. Rà checklist, xuất PDF, kiểm tra số trang, font, bảng/hình và liên kết trước khi nộp.
