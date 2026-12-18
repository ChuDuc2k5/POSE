# Sơ đồ TERAVA giai đoạn 1

Các tệp DOT dùng Graphviz; các tệp SVG trình tự dùng ký pháp đường sống và thông điệp UML. JSON bên cạnh mỗi SVG lưu danh sách tác nhân và thông điệp để sửa lại. Hình biểu diễn các nhánh chính, không thay thế đặc tả ngoại lệ.

Nguồn: commit ac0034194676e521e62452bd76328c9e36a97466; backend/src/modules/{auth,catalog,customer,ai,leads,appointments}; supabase/*.sql và migrations. Cấu hình triển khai là mô hình logic; chưa xác nhận nhà cung cấp host backend. Redis chỉ được dùng khi bật queue. Không biểu diễn Campaign hoặc PSTN trong kết quả giai đoạn 1.
