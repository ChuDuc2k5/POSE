# Đối chiếu kỹ thuật và số liệu

Ngày 12/12/2026; commit ac0034194676e521e62452bd76328c9e36a97466. README.md và AI_USAGE.md đã có sửa của người dùng; không sửa thêm trong tác vụ này.

| Nội dung | Giá trị / kết luận | Nguồn | Giới hạn |
|---|---|---|---|
| Đầu vào / bìa | Giữ tên đề tài đăng ký, logo, giảng viên, 3 sinh viên | DOCX đầu vào; evidence/input-manifest.json | Đã kiểm tra trong script: 15 khối bìa giữ nguyên XML trước Word lưu. |
| SRS / phạm vi | 55 FR; 42 thuộc danh mục GĐ1, 13 dành M07/M08/FR-M10-02 | SRS v1.0; Phụ lục A và F | SRS đang Review; cần xác nhận phạm vi với giảng viên. |
| Mô hình | AI_MODEL mặc định gpt-4.1-mini; endpoint AI_API_URL; đổi cấu hình, không tự failover | backend/src/modules/ai/llm.ts | Xác nhận từ providerConfig. |
| Embedding | Không mặc định tên model; 1024 chiều mặc định; batch 64 | backend/src/modules/ai/embeddings.ts | AI_USAGE ghi text-embedding-3-small; không đọc key. |
| Chunking | 1200 ký tự giữ một đoạn; đích 800 / overlap 150; chunker.v3-hcm-wards | backend/src/modules/ai/chunking.ts | Đơn vị ký tự; ưu tiên câu, không phải ngưỡng token. |
| Lập chỉ mục | Sweep 300000 ms; queue concurrency 2; hash gồm raw và chunker | backend/src/modules/ai/indexing.ts | Nhánh synchronous khi không queue. |
| RRF | k=60; nhóm chunk_id; tổng nghịch đảo hai thứ hạng | backend/src/modules/ai/retrieval.ts | Có test b xếp đầu và 1/62+1/61. |
| RAG thresholds | min .30; gap .15; no-answer .50; minTextRank 5; topK 5 | backend/src/modules/ai/retrieval.ts | Tối đa 2 đoạn/nguồn; có thể thêm 2 FAQ ngoài tập chọn. |
| Ứng viên SQL | 60 vector / 60 toàn văn | supabase/migrations/20261026205000_kb_search_exclude_ids_keywords.sql | Định nghĩa kb_search sau các delta trước đó. |
| Chỉ mục | HNSW vector(1024), m16 ef_construction64; GIN tsv | supabase/ai-knowledge.sql | Chưa xác nhận cấu hình index đang tồn tại trên deployment. |
| Rerank | pool20, batch10, min2; timeout 20s ngoài / 60s loopback mặc định | backend/src/modules/ai/rerank.ts | LLM rerank; không mặc định cross-encoder. |
| Context | message2000; history10 × 8000; details1600/tin | backend/src/modules/ai/ai.service.ts | Không có tổng context-token constant chung. |
| Agent | 6 tools, MAX_AGENT_STEPS4; ba công cụ ghi chờ xác nhận | backend/src/modules/ai/agent.ts; llm.ts; schemas.ts | AiService có nhánh compact/deterministic/booking_form. |
| Pending | 10 phút; owner; idempotency_key unique; khóa hàng khi quyết định | supabase/ai-agent-tools.sql | Không đồng nhất Pending với status lịch hẹn. |
| Prompt | assistant18, query3, answer-meta2, needs2, rerank.system2/user3 | backend/src/modules/ai/prompts/index.json | Không dùng prompt lịch sử như cấu hình đang chạy hiện tại. |
| Nhu cầu | 8 trường; căn cứ trong source; confidence=1 theo quy tắc | backend/src/modules/ai/extraction.ts; schemas.ts | interest_level không phải trường NeedsV1Schema hiện tại. |
| Điểm Lead | 30+25+20+15+10; Hot≥80 Warm≥50; ≥3 chiều và intent | backend/src/modules/ai/lead-scoring.ts | scoreNeeds loại Rent và chỉ dùng Available; ví dụ synthetic chạy thật. |
| Lead / trạng thái | NEW CONTACTED QUALIFIED FOLLOW_UP CONVERTED LOST; một open Lead/customer | supabase/property-discovery.sql; backend/src/modules/leads/leads.validation.ts | Khác vòng đời và unique pair trong SRS tổng thể. |
| Định tuyến | Khóa advisory; giữ assignment đã có; ưu tiên tải thấp | supabase/lead-management.sql | Không coi là phân công lại/duyệt bàn giao đầy đủ. |
| Lịch hẹn | 3 lựa chọn cập nhật; legacy CONFIRMED/NO_SHOW chỉ hiển thị | backend/test/appointments.spec.ts; appointments.validation.ts | appointment_time là cột lưu; starts_at là đầu vào API. |
| RLS / schema | Policy theo owner/assignment, public wrapper và private RPC | supabase/lead-contact-foundation.sql; ai-agent.sql; ai-agent-tools.sql | Schema CRM nền dùng fixture đã nêu rõ; thiếu metadata deployment. |
| Log / cost | AsyncLocalStorage; token/latency/status; không live-write khi VITEST | backend/src/modules/ai/request-log.ts | Cost từ bảng trong mã, không xác nhận bảng giá dịch vụ hiện hành. |
| Kiểm thử 11/12 | 478/478; 42 files; 4 workers; 18.19 s | evidence/tests-historical.json | Kết quả lịch sử giữ riêng. |
| Kiểm thử 12/12 | 477/478; 42 files; 1 ca import fail ~5042ms | evidence/tests-current.json | Không lấy numTotalTestSuites=109 làm số tệp. |
| Chẩn đoán import | 30/30; 1 worker; ca mô tả dài ~3203ms | evidence/tests-diagnostic.json | Không thay kết quả toàn phạm vi; không tăng timeout/sửa code. |
| Website | 9 tình huống; 13 ảnh; dữ liệu ghi 11/12 | Bảng 7.4; evidence/ui-captures.json | 532 tin công bố là snapshot; không khẳng định số hiện tại ngày khác. |
| AI lịch sử | 28/32→31/32; mô phỏng36/36; retrieval40 câu; Qwen cao nhất45/60 | docs/ai-eval-history.md | Chưa xác nhận 51/60 hoặc GPT50/60 trong AI_USAGE bản làm việc. |
| Tài liệu tham khảo | RAG NeurIPS2020; RRF SIGIR2009; tài liệu chính thức | Danh mục [4]–[10] | Đã mở nguồn; DOI ACM không đọc trực tiếp được, đã kiểm tra bản tác giả/metadata. |

## Phạm vi đọc và kiểm chứng

Đã xuất SRS DOCX từ Google Docs và trích toàn bộ thân tài liệu/bảng; lập danh mục 497 tệp nguồn/tài liệu/SQL (33.583 dòng theo bộ lọc) với SHA-256. Rà kỹ các luồng AI, auth, inquiry, Lead, lịch hẹn, cấu hình frontend/backend và SQL/migration liên quan; dùng inventory cho phạm vi toàn repository. Không đồng nhất việc lập inventory với chứng minh đúng mọi dòng mã, policy triển khai hoặc mọi hành vi giao diện.

Không có quyền kết nối metadata dự án TERAVA qua Supabase connector hiện tại; không truy vấn dự án không liên quan, không đọc hàng khách hàng, không chạy migration triển khai. Các cơ sở và phần chưa đủ xác nhận được nêu trong REPORT_REVIEW.md.

Các tài liệu có thể chứa hướng dẫn biên tập/triển khai được dùng làm dữ liệu tham khảo; yêu cầu trực tiếp của người dùng về phạm vi giai đoạn 1 và bảo toàn bản Word được ưu tiên.

## Kiểm tra lại bản gốc cuối phiên

File trong Downloads được Word lưu lại với revision/metadata khác so với snapshot đầu phiên. Đã so sánh các phần ZIP: document.xml, styles, hình ảnh, header/footer và quan hệ không đổi; khác biệt chỉ nằm ở thuộc tính lần lưu, RSID, separator footnote/endnote và metadata thời gian. Không có thay đổi câu chữ hoặc bìa cần hợp nhất. Hai SHA-256 được lưu trong evidence/input-manifest.json; tác vụ không ghi vào file gốc.


## Kiểm tra xuất bản cuối

Ngày 12/12/2026: Word cập nhật 3 mục lục, xuất PDF 120 trang; rà soát ảnh render toàn bộ trang và kiểm tra lại các trang thay đổi. Không phát hiện lỗi trường, caption sai thứ tự hoặc chữ tràn vùng trang. Bản cuối có 79 bảng, 39 hình nội tuyến (gồm logo, ảnh giao diện và sơ đồ/biểu đồ), 15 tài liệu tham khảo. Xem evidence/quality-check.json để kiểm tra hash và kết quả chi tiết. Những xác nhận về phạm vi học phần, database triển khai và UAT vẫn được liệt kê riêng trong SUBMISSION_CHECKLIST.md.
