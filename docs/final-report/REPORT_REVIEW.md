# Kết quả rà soát nội bộ — TERAVA

Ngày rà soát: 12/12/2026. Đây là tài liệu làm việc, không chèn vào báo cáo nộp.

## Các điểm đã xử lý trong báo cáo

| Vấn đề phát hiện | Cách xử lý |
|---|---|
| Bản sinh trước dùng tên đề tài Web khác tên nhóm sửa trên bìa | Giữ nguyên toàn bộ bìa đầu vào, logo, tên đề tài đăng ký, giảng viên và ba sinh viên. |
| Hai đoạn dán lỗi ở mục 3.2 và 3.6; trùng câu trạng thái lịch ở 4.4; dấu câu thừa | Sửa đúng các đoạn lỗi, giữ các câu sinh viên đã sửa còn chính xác. |
| SRS tổng thể gồm 55 FR, báo cáo giai đoạn 1 cần loại Campaign/PSTN | Giữ 42 FR nền tảng; 13 FR còn lại ở hướng phát triển. Không đổi tên đề tài hoặc nội dung SRS gốc. |
| Use Case cũ chỉ có ba mục và sơ đồ mang tính nhóm chức năng | Bổ sung 8 đặc tả trọng tâm đủ 11 trường; sơ đồ UML tổng quát và theo vai trò, ma trận quyền và truy vết. |
| Thiếu thiết kế thành phần, triển khai, hoạt động và trình tự nghiệp vụ | Bổ sung sơ đồ và 10 trình tự; lưu DOT/SVG/JSON/PNG. |
| Thiếu đặc tả trường cơ sở dữ liệu | Thêm 12 bảng dữ liệu quan trọng, PK/FK/ràng buộc/default/ý nghĩa và bảng tổng hợp RLS/chỉ mục. |
| Mô tả mọi lượt chat như Agent toàn phần | Phân biệt complete, runAgent, nhánh danh mục có cấu trúc, focused RAG và phản hồi xác định. |
| Top-k bị hiểu là tổng số đoạn cuối cùng | Nêu Top-k mặc định 5, có thể thêm tối đa 2 FAQ, tối đa 2 đoạn/nguồn; không bịa tổng context-token limit. |
| Thiếu mã nguồn minh họa và ví dụ điểm có thể tái lập | 10 đoạn trích từ file thật, đường dẫn/dòng và giải thích; chạy hàm scoreLead với dữ liệu tổng hợp. |
| Lần chạy lại khác kết quả cũ | Giữ mốc 11/12: 478/478; thêm 12/12: 477/478 và chẩn đoán tệp import 30/30. |
| Bảng 7.4 có 9 tình huống nhưng B.4 ghi 5 | Chuẩn hóa thành chín tình huống WEB-01–09; không cộng vào 478 unit/integration/API/DB tests. |
| Tài liệu giống biên bản audit, trộn thuật ngữ Anh | Rút gọn các đoạn đánh giá, thống nhất thuật ngữ trong phần mới và sửa có chọn lọc phần cũ; giữ nguyên identifier. |
| Thiếu khai báo AI trong bản báo cáo | Thêm mục công cụ hỗ trợ, tham chiếu AI_USAGE.md và trách nhiệm giải thích của nhóm. |

## Những điểm cần nhóm xác nhận trước khi nộp / bảo vệ

1. **Phạm vi với giảng viên:** SRS v1.0 đang Review và ghi gọi thật là phần bắt buộc TLCN; yêu cầu hiện tại của nhóm chuyển gọi điện/Campaign sang giai đoạn sau. Báo cáo làm theo phạm vi người dùng chỉ định. Cần xác nhận phạm vi giai đoạn 1; chưa có bằng chứng giảng viên đã phê duyệt thay đổi này.
2. **Metadata dữ liệu triển khai:** các bảng CRM nền không có đầy đủ DDL khởi tạo độc lập trong repo. Phụ lục dùng schema thử được nhận diện rõ, kết hợp migration thật. Kết nối Supabase đang có không chứa dự án TERAVA; không truy vấn dự án khác hoặc đọc dữ liệu khách. Cần bản xuất metadata chỉ gồm schema, không cần hàng khách hàng.
3. **Khóa ngoại lịch hẹn:** fixture gốc appointments.property_id trỏ public.properties, nghiệp vụ dùng property_products. Repo chưa cung cấp cơ sở xác nhận FK triển khai đã được chuyển. Sơ đồ phân biệt liên kết nghiệp vụ với FK vật lý.
4. **Công cụ đọc lịch AI:** ai.service.ts dùng `.order('starts_at')` trên appointments nhưng trường lưu thời gian là appointment_time; đã mô tả là phần cần hoàn thiện, không tự sửa code trong tác vụ biên tập báo cáo.
5. **Kết quả chạy lại:** một ca import mô tả dài thất bại khoảng 5,04 giây ở lần chạy 4 worker, chạy riêng đạt khoảng 3,20 giây. Chưa kết luận nguyên nhân gốc. Không tăng timeout hoặc sửa mã để lấy kết quả đẹp.
6. **AI_USAGE và lịch sử thực nghiệm:** bản làm việc AI_USAGE.md nêu Qwen 51/60, GPT 50/60 và độ trễ/chi phí mới; docs/ai-eval-history.md mới có mức cao nhất 45/60 Qwen. Chưa có log có cấu trúc/tập câu hỏi/prompt đồng nhất cho số liệu mới. Bản chính giữ số liệu lịch sử đã có nguồn và không đưa so sánh mới thành kết quả xác minh.
7. **User UAT:** đã giữ 13 ảnh Guest/chung, Admin, Sales từ ngày 11/12; chưa có ảnh và phép thử ghi bằng User riêng. Không tạo tài khoản, Lead hoặc lịch thật để minh họa.
8. **Môi trường triển khai:** frontend Vercel xác định được; nhà cung cấp host backend, cấu hình Redis thực tế và metadata database triển khai chưa được xác nhận độc lập. Không tự ghi Render/Railway/AWS hoặc địa chỉ máy chủ.
9. **FR chưa hoàn tất:** CSV Lead, duyệt bàn giao, nhắc lịch tự động, xuất báo cáo và vận hành phục hồi chưa có kết quả đầy đủ; giữ P/U trong ma trận, không đánh dấu đạt toàn bộ 42 FR.
10. **Khai báo AI và trách nhiệm học thuật:** nhóm cần đọc lại nội dung kỹ thuật để giải thích khi bảo vệ, xác nhận nhật ký AI của từng thành viên và quy định riêng của học phần nếu có. Không khai rằng sinh viên đã duyệt các bổ sung mới khi chưa có phản hồi.
