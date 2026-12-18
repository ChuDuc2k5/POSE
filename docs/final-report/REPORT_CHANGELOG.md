# Thay đổi báo cáo

- Đầu vào: Bao_cao_TLCN_TERAVA_TiengViet.docx; không ghi đè.
- Bản đầu ra được chỉnh trên cấu trúc DOCX hiện tại; không dựng lại từ mẫu cũ.
- Giữ nguyên XML các khối bìa khi biên tập, logo và toàn bộ ảnh giao diện có nội dung hợp lệ. Microsoft Word có thể chuẩn hóa XML khi lưu; nội dung và thiết kế bìa được kiểm tra lại trong PDF.
- Giữ câu thủ công về GPT-4.1 mini, tham số điều chỉnh theo dữ liệu, ví dụ JSON, các chức năng hạn chế ở giai đoạn sau và kết luận lịch sử 478/478. Chỉ sửa dấu câu và các đoạn dán hỏng.
- Phần đầu: bổ sung khai báo AI hỗ trợ. Chương 1: làm rõ phương pháp/SRS. Chương 2: giữ nội dung cơ sở đúng, chuẩn hóa thuật ngữ và trích dẫn.
- Chương 3: sửa đoạn lỗi, đủ 11 trường cho 8 Use Case, thêm ma trận quyền và 4 sơ đồ Use Case UML; danh mục 42 FR giữ mã SRS.
- Chương 4: bổ sung component/deployment/activity/ER AI, phân biệt auth.users và public.users, version/khóa/RLS; sửa mô tả enum lịch cũ và liên kết legacy.
- Chương 5: phân tích các nhánh AiService, quét chỉ mục/hash, thông số RAG/rerank/ngữ cảnh, cấu hình GPT/Qwen, prompt version, guard và log; bổ sung ví dụ scoreLead thực thi thật và 10 trích đoạn code thật. Nêu giới hạn list_my_appointments.
- Chương 6: giữ ảnh và chú thích chức năng, thêm tình trạng giao diện User và giới hạn UAT; không thêm ảnh minh chứng giả.
- Chương 7: giữ kết quả ngày 11/12; thêm lần chạy 12/12 và kết quả chẩn đoán, hai biểu đồ số liệu thật, phân lớp kiểm thử và liên kết ca đại diện.
- Chương 9: bổ sung kết quả chạy lại vào kết luận; Campaign/AutoCall vẫn ở hướng phát triển.
- Tài liệu tham khảo: chuẩn hóa số thứ tự/tác giả/nguồn, kiểm tra nguồn chính thức và bản tác giả bài RRF; bổ sung SRS, dữ liệu chạy lại và AI_USAGE ở nơi có dùng.
- Phụ lục B: sửa chênh lệch 5/9 tình huống website và giữ mốc kiểm thử lịch sử. Phụ lục C giữ là kịch bản dự kiến, không điền kết quả.
- Phụ lục D: 10 trình tự nghiệp vụ. E: đặc tả 12 bảng và bảng ràng buộc. F: 13 ca có đầu vào/đầu ra thực tế và ma trận 42 FR–UC–TC đại diện.
- Định dạng: giữ A4, bìa và hệ thống font/cỡ chữ của bản hiện tại; bảng bổ sung có hàng tiêu đề lặp, dòng không tách trang, caption theo style; cập nhật 3 mục lục Word và xuất PDF.
- Tệp Markdown nội bộ, log, ảnh và mã sơ đồ để ngoài báo cáo chính. Không sửa README.md, AI_USAGE.md hoặc mã ứng dụng.
