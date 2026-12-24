# Development-of-an-AI-Sales-Automation-Platform-for-Lead-Qualification-and-Customer-Management

## Chạy dự án

Cần Node.js 24. Cài thư viện bằng `npm ci` trong `backend/` và `frontend/`.
Sao chép `backend/.env.example` thành `backend/.env`, điền URL và khóa Supabase.
`SUPABASE_SECRET_KEY` dành cho tác vụ hệ thống; `SUPABASE_STORAGE_SECRET_KEY`
dành cho tải tệp đã được kiểm tra quyền. Không đưa khóa vào biến `NEXT_PUBLIC_*`.
Backend đọc `.env`; khi thiếu cấu hình Supabase trong máy phát triển, có thể đọc
`frontend/.env.local` để tương thích cấu hình cũ.

Sao chép `frontend/.env.example` thành `frontend/.env.local`. `BACKEND_URL` mặc định
là `http://127.0.0.1:3001`; cấu hình giá trị này lúc khởi động frontend. Proxy đọc
địa chỉ backend cho mỗi yêu cầu, không cần build lại khi đổi địa chỉ. M01–M03 và
M06–M08 API đều được chuyển tiếp tới NestJS. Các trang server cũng gọi NestJS để đọc phiên.
Frontend chỉ cần BACKEND_URL; cấu hình LLM, Supabase, telephony và cron nằm trong môi trường backend.

M06 được triển khai trong `backend/src/modules/ai/` với các URL `/api/ai/chat`,
`/api/ai/sessions/:id`, `/api/ai/handoff`, `/api/ai/workspace`. Đặt `AI_API_URL`,
`AI_MODEL`, `AI_API_KEY`, `AI_TIMEOUT_MS` trong môi trường backend. LM Studio dùng
`http://localhost:1234/v1`, model `qwen3-4b-instruct-2507`, có thể để khóa trống
trên localhost. Adapter dùng `json_schema`, tối đa 600 token và một lần thử lại
khi JSON sai. Sau `npx nest build` trong backend, chạy live check từ frontend:
`node scripts/check-llm-live.mjs` với các biến LLM đã đặt; script dùng NestJS LLM
service và guard với dữ liệu BĐS giả lập công khai, không ghi dữ liệu khách hàng.
M07 APIs run in `backend/src/modules/campaigns/` at `/api/admin/campaigns/**`
and `POST /api/system/campaigns/tick` (Bearer `CRON_SECRET`). Apply
`supabase/campaign-scheduler.sql` after `campaign-management.sql`. Tick adds
internal change metadata; the HTTP response stays `{item:{jobs_created}}`.
BullMQ queue `campaigns` uses fixed scheduler ID `campaign-tick` every 60 seconds.
`CAMPAIGNS_QUEUE_NAME` optionally isolates queues in test/development environments.
Redis is optional; manual ticks keep working without it. The Admin endpoint
`GET /api/admin/campaigns/scheduler` returns `{redis,repeatEvery,lastRunAt,lastResult,lastError}`
for the current process. Operations displays scheduler status; Monitoring uses
`campaign.progress` over the authenticated gateway and polls every 60 seconds.
Admin authorization is rechecked before each socket notification. Telephony
readiness is shared at `backend/src/common/telephony.ts`; configure TELEPHONY
variables and CRON_SECRET in the backend environment.

Socket.IO dùng cùng origin qua rewrite; chỉ đặt `NEXT_PUBLIC_API_URL` nếu cần
endpoint realtime riêng.

Thông báo trên điện thoại được tạo trong Supabase và vẫn xuất hiện trong danh sách
thông báo khi chưa cấu hình Firebase. Để gửi push, đặt
`FIREBASE_SERVICE_ACCOUNT` bằng JSON service account đã mã hóa base64 và chạy
migration `supabase/migrations/20261224150000_push_delivery.sql`. `APP_PUBLIC_URL`
hoặc `MARKETING_PUBLIC_URL` cần là HTTPS để thông báo BĐS có ảnh thumbnail. Android
dùng channel `terava_updates`; tin nhắn cuộc trò chuyện là data-only để ứng dụng
vẽ thẻ Messenger của mình.

Trước khi deploy backend có đổi lịch hẹn và xóa tài khoản cho app, chạy theo thứ tự
`supabase/migrations/20261224180000_customer_reschedule.sql`,
`20261224190000_account_deletion.sql`, `20261224200000_inquiry_consent_fix.sql` và
`20261224210000_customer_feedback.sql`. Sau đó chạy `20261225090000_security_hardening.sql`
(siết quyền tin nhắn, thông báo, thẻ xác nhận của trợ lý AI và chống nghẽn tìm kiếm), rồi `20261225120000_customer_appointment_note.sql`
(khách chỉ đọc ghi chú do chính mình viết khi đặt lịch).
Xóa tài khoản cần `SUPABASE_SECRET_KEY` và `SUPABASE_STORAGE_SECRET_KEY` trên backend.

Mở hai terminal:

```sh
cd backend
npm run start:dev
```

```sh
cd frontend
npm run dev
```

Truy cập `http://localhost:3000`. Backend mặc định cổng 3001, có thể đổi qua
`BACKEND_PORT` hoặc `PORT`. `FRONTEND_URL` là danh sách origin web phân cách bằng
dấu phẩy, dùng kiểm tra yêu cầu thay đổi dữ liệu. `TRUSTED_PROXY_IPS` chỉ chứa
địa chỉ IP nguồn của proxy tin cậy; backend lấy IP cuối cùng trong
`X-Forwarded-For` khi proxy nằm trong danh sách này. Cookie luôn HttpOnly,
SameSite=Lax và dùng Secure trong môi trường production.

Redis là tùy chọn (`REDIS_HOST`, `REDIS_PORT`). Nếu Redis không hoạt động khi khởi
động, ứng dụng cảnh báo một lần, tắt hàng đợi và vẫn phục vụ API.
`GET /api/health` trả `{ok, supabase, redis}`; `supabase` cho biết cấu hình đã sẵn
sàng, `redis` cho biết hàng đợi đã bật. Khởi động lại backend sau khi bật Redis.

Có thể chạy `docker compose up --build` ở thư mục gốc sau khi tạo `backend/.env`.
Compose chạy Redis, backend và frontend; chỉ công bố cổng web 3000. Cấu hình
`FRONTEND_URL` nếu dùng tên miền khác. Các image chạy bằng người dùng không phải
root, khóa chỉ truyền vào lúc chạy qua env. Dùng HTTPS trong môi trường production.

Kiểm thử HTTP: trong `frontend/`, chạy lần lượt `node scripts/test-auth.mjs`,
`node scripts/test-catalog.mjs`, `node scripts/test-discovery.mjs`. Mỗi suite build
NestJS và Next.js, chạy provider giả cùng hai server rồi dừng trong `finally`.
Không chạy đồng thời vì các suite sử dụng chung thư mục build.

Chạy thêm `node scripts/test-proxy-runtime.mjs` để kiểm tra một bản build có thể
chạy với địa chỉ backend khác lúc build, dùng cả `next start` và server standalone.

M08 runs in `backend/src/modules/calling/`. All `/api/calls/**`,
`/api/admin/calls/**`, `/api/contacts/opt-out`, `/api/system/calls/**` and
`/api/webhooks/telephony` requests go to NestJS. Webhook HMAC verification uses
unparsed request bytes. The local simulator remains at
`node frontend/scripts/telephony-simulator.mjs`; it never places a real call.
Apply `supabase/browser-voice.sql` after `automated-calling.sql`.
BullMQ queue `calls` registers `calls-dispatch` every 10 seconds and
`calls-reconcile` every 60 seconds. `CALLS_QUEUE_NAME` isolates environments;
concurrency defaults to 2 and is capped at 2 by both the worker and database.
SQL plus the M07 tick schedule retries. Redis is optional; HTTP dispatch and
reconcile remain manual triggers authenticated by `CRON_SECRET`.
`GET /api/admin/calls/worker` exposes process worker status to Admin.
`call.status` rechecks current call RLS and sends to Admin or assigned Sales.

On `/admin/calls/playground`, choose Giọng nói and a Published script to open
an authenticated `/voice` Socket.IO session. Browser SpeechRecognition uses
vi-VN and speechSynthesis speaks server replies. Interim speech cancels output
immediately; silence after 10 seconds reprompts twice, then ends. Browser
simulations persist as MOCK_CALL with simulator provider and no dialled phone:
they count as active, have no contact cap attempts or provider costs, and store
transcript only after independent consent. Consent answers are simulation
evidence in call_events; they never alter a real contact's consent or suppression.
Microphone permission failures and unsupported browsers return to text mode.
Audio is not uploaded; recording availability stays NotConsented.

Additional checks from frontend with PGLITE_PATH set:
`node scripts/test-browser-voice.mjs`, `node scripts/test-browser-voice-ui.mjs`,
and optional `node scripts/test-browser-voice.mjs --live` with AI_API_URL and
AI_MODEL for LM Studio. The live mode runs through the namespace and prints
turn latency. Backend vitest covers raw signatures, calling permissions,
realtime isolation, voice turns and disposable real Redis queues.

## Agent tạo Lead theo bất động sản

Áp dụng `supabase/migrations/20261207090000_proactive_property_leads.sql` sau
các SQL hiện có cho M03, M04, M06 (bao gồm AI booking và tool actions), M07 audience
và M09 (bao gồm `20261026170000_sales_territories.sql`). Migration thay thế một
số RPC đang chạy, nên không chạy lại bản SQL cũ đè lên chúng sau đó.
Sau đó áp dụng `supabase/migrations/20261211090000_proactive_leads_require_contact_phone.sql`
để tạo Lead bằng số điện thoại đã lưu trong hồ sơ.

Khách đăng nhập bằng tài khoản khách hàng, lưu số điện thoại hợp lệ trong hồ sơ và bật
**Cá nhân hóa tư vấn bất động sản** trong **Hồ sơ → Cài đặt quyền riêng tư**.
Agent tạo Lead từ 60 điểm, kể cả khi số điện thoại chưa xác minh. Điều kiện đăng nhập
vẫn theo cấu hình xác thực của dự án. Tín hiệu được tính cho từng căn trong 14 ngày.
Ví dụ xem và lưu yêu thích ngày đầu, xem lại ngày khác và hỏi giá căn đó
trong chatbot cho 70 điểm. Đặt lịch thành công cho đúng căn đạt 60 điểm.
Lịch được lưu trước và Agent liên kết Lead sau. Các liên kết tạo yêu cầu
tư vấn trên web chuyển về Trợ lý AI. Lịch sử yêu cầu vẫn đọc được.

Worker NestJS xử lý hàng đợi Supabase mỗi 10 giây và không cần Redis.
Đặt `LEAD_BEHAVIOR_ENABLED=false` để dừng worker và ghi tín hiệu chatbot.
Tắt quyền phân tích trên tài khoản sẽ xóa tín hiệu đang dùng để tính điểm.
M04 lưu điểm, lý do đủ ngưỡng lúc tạo và lần đánh giá gần nhất. Điểm tiềm năng
theo BR-04 vẫn hiển thị riêng. Hồ sơ cũ thiếu BĐS được giữ nguyên.

### AI agent đánh giá hành vi và email gợi ý

Áp dụng `supabase/migrations/20261217090000_ai_behavior_review_marketing_email.sql`
sau hai migration Lead theo hành vi ở trên.

Từ 40 điểm, Agent AI (`backend/src/modules/leads/lead-review.ts`) đọc tín hiệu 14 ngày
của căn đang xét và các căn khách đã tương tác, rồi quyết định tạo Lead hay chưa, ghi
mức tiềm năng, lý do cho Sales và hồ sơ nhu cầu (loại căn, khu vực, khoảng giá, số phòng
ngủ). Agent không nhận tên, số điện thoại hay email của khách. Đặt lịch vẫn tạo Lead ngay.
Khách bị từ chối chỉ được xét lại khi điểm tăng. Nếu mô hình không phản hồi trong 10 phút,
quy tắc 60 điểm áp dụng. Lead vẫn tự giao cho Sales phụ trách căn như trước. Đặt
`LEAD_AI_REVIEW_ENABLED=false` để chỉ dùng quy tắc 60 điểm.

Khách bật **Nhận email gợi ý bất động sản** trong **Cài đặt quyền riêng tư** (cần bật
cá nhân hóa tư vấn và có email đã xác minh). Áp dụng thêm
`supabase/migrations/20261218090000_ai_marketing_selection.sql`: Agent AI chọn căn gửi.

1. SQL lọc tối đa 15 căn ứng viên: đang mở bán, khách chưa xem, chưa từng được gửi, cùng
   mua/thuê và giống ít nhất 2/4 tiêu chí (cùng loại, cùng phần đầu địa chỉ, giá ±30%,
   phòng ngủ ±1) với một căn khách đã quan tâm. Căn giống căn khách đã hỏi giá hoặc đặt
   lịch xếp trên căn chỉ xem lướt.
2. Agent (`backend/src/modules/marketing/marketing.selector.ts`) nhận các căn khách đã
   quan tâm cùng mức quan tâm và danh sách ứng viên, chọn 0–5 căn (gửi ngay: 0–1), viết
   một câu “Vì sao gợi ý” cho từng căn và cập nhật hồ sơ nhu cầu. Agent không nhận tên,
   số điện thoại hay email; chỉ được chọn căn trong danh sách đã đưa.
3. Lựa chọn chưa được Agent trả lời sau 10 phút dùng quy tắc: chỉ căn có độ liên quan cao.

`MarketingEmailWorker` gửi qua Gmail SMTP khi có căn mới mở bán hoặc giảm giá liên quan
(tối đa 1 email mỗi 72 giờ) và bản tin mỗi 168 giờ. Mỗi căn chỉ được giới thiệu một lần.
Tắt cá nhân hóa hoặc hủy nhận sẽ hủy các email đang chờ. Mỗi email có liên kết
`/unsubscribe` và header `List-Unsubscribe` một chạm. Đặt `MARKETING_AI_SELECTION_ENABLED=false`
để chỉ dùng quy tắc.

Cấu hình trong `backend/.env`: `MARKETING_EMAIL_ENABLED=true`, `GMAIL_SMTP_USER`,
`GMAIL_SMTP_APP_PASSWORD` (App Password 16 ký tự, cần bật xác minh 2 bước cho tài khoản
Gmail), tùy chọn `MARKETING_PUBLIC_URL`. Khi máy chủ chặn SMTP, đặt đủ
`GMAIL_API_CLIENT_ID`, `GMAIL_API_CLIENT_SECRET` và `GMAIL_API_REFRESH_TOKEN` để dùng chế độ
Gmail API qua HTTPS. OAuth app phải được phát hành (trạng thái **In production**) và cấp scope
`https://www.googleapis.com/auth/gmail.send`; refresh token của app ở trạng thái **Testing** hết
hạn sau 7 ngày. Khi chưa cấu hình, worker không chạy và không có email nào được xếp hàng.
