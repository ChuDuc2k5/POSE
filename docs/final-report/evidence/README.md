# Minh chứng công bố kèm báo cáo

- tests-historical.json: mốc 11/12/2026, 478/478.
- tests-current.json: chạy toàn phạm vi 12/12/2026, 477/478.
- tests-diagnostic.json: chạy riêng tệp import, 30/30; không thay kết quả toàn phạm vi.
- lead-score-examples.json: đầu vào tổng hợp và kết quả hàm scoreLead thật; không phải dữ liệu khách hàng hay đánh giá chất lượng mô hình.
- schema-source-extract.json: trích DDL/migration và schema fixture có cờ legacy, không phải dump database triển khai.
- source-inventory.json: đường dẫn tương đối và hash; không bao gồm secret.
- ui-captures.json và 13 ảnh: giao diện thật ghi nhận ngày 11/12, chỉ đọc, không tạo dữ liệu để minh họa; không có con trỏ chụp kèm.

Lệnh chạy từ thư mục backend: `node node_modules/vitest/vitest.mjs run --maxWorkers=4 --exclude '**/calling*.spec.ts' --exclude '**/campaigns*.spec.ts' --reporter=json --outputFile=<private-output.json>`. Chẩn đoán: `node node_modules/vitest/vitest.mjs run test/import-revoland.spec.ts --maxWorkers=1 --reporter=json --outputFile=<private-output.json>`. Node 24.24.0, Vitest 4.1.2, Windows. Raw log/stack và tài liệu đầu vào được giữ trong thư mục làm việc riêng, không công bố mật khẩu, token hoặc hàng khách hàng.
