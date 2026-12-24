<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

## Mobile client

Native clients identify themselves with `X-POSE-Client: mobile` and send Supabase access tokens as `Authorization: Bearer <access-token>`. The mobile endpoints do not use cookies:

```http
POST /api/auth/mobile/signin
{"email":"user@example.com","password":"your-password"}

POST /api/auth/mobile/google
{"idToken":"<Google ID token>","nonce":"<optional nonce>","acceptTerms":true}

POST /api/auth/mobile/facebook-start
{"codeChallenge":"<43-character S256 PKCE challenge>","acceptTerms":true}

POST /api/auth/mobile/facebook
{"code":"<code from the app deep link>","codeVerifier":"<PKCE code verifier>"}

POST /api/auth/mobile/refresh
{"refreshToken":"<refresh token>"}

POST /api/auth/mobile/signout
Authorization: Bearer <access-token>
```

The sign-in, Google, and Facebook exchange endpoints return `accessToken`, `refreshToken`, `expiresIn`, `role`, and `user` (`id`, `email`, and `name`). Only `User` and `Sales` accounts can receive mobile tokens. For Google sign-in, the Supabase Google provider must list the app's Android and iOS OAuth client IDs under Authorized Client IDs so that `signInWithIdToken` accepts the ID token.

Facebook sign-in uses Supabase OAuth with PKCE in the system browser:

1. The app creates a PKCE `codeVerifier`, computes its S256 `codeChallenge`, and calls `facebook-start`.
2. The app opens the returned `url` in the system browser.
3. Supabase redirects to `MOBILE_AUTH_REDIRECT_URL` with either `code` or `error`; the app reads those query parameters from the deep link and stops on an `error`.
4. For a `code`, the app calls `facebook` with the code and the original verifier to receive the normal mobile token body.

To enable it, create a Meta app with Facebook Login, add `<SUPABASE_URL>/auth/v1/callback` as the Meta callback URL, enable Facebook in Supabase with the App ID and App Secret, and add `MOBILE_AUTH_REDIRECT_URL` to Supabase Redirect URLs. Keep the Facebook App Secret only in Supabase; it does not belong in this repository.

Mobile data endpoints use the same Bearer header and never require cookies:

```http
GET /api/notifications?kind=appointment&limit=20&cursor=<cursor>
POST /api/notifications/:id/read
POST /api/notifications/read-all
DELETE /api/notifications/:id
POST /api/notifications/devices
DELETE /api/notifications/devices
GET /api/customer/appointments?scope=upcoming&page=1
GET /api/customer/appointments/:id
POST /api/customer/appointments/:id/cancel
GET /api/sales/summary
```

Notifications have kinds `appointment`, `lead`, `inquiry`, `property`, and `system`. Each item includes a `data` object; its `screen` and `id` values identify the screen and record the app should open. Device registration accepts `{ "token": "<FCM token>", "platform": "android" | "ios" }`. `FIREBASE_SERVICE_ACCOUNT` is an optional base64-encoded Firebase service-account JSON value. Without it, notifications remain available in-app and are marked as skipped for push delivery.

```bash
$ npm install
```

Conversations are available to `User` and `Sales` accounts at `/api/conversations`; use `/api/conversations/:id/messages` for text, property, and appointment messages, and `/api/conversations/:id/images` for private JPEG, PNG, or WebP uploads up to 5 MB. Image responses contain a signed URL valid for 10 minutes. Socket.IO emits `message:new` and `conversation:read`; clients may send `typing` with a conversation ID, throttled to one event every two seconds. Sales can read or update `/api/sales/availability`; a pause is limited to 30 days. Notification filtering also accepts the `message` kind.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

## AI đọc ảnh bất động sản

`POST /api/ai/chat/images` nhận 1–3 ảnh JPG, PNG hoặc WebP (tối đa 5 MB mỗi ảnh, 15 MB + 100 KB mỗi request), cùng `message`, `mode`, `session_id` và `store_transcript`. Người dùng phải đăng nhập; ảnh chỉ được đọc tạm thời, không lưu lại. Proxy Vercel từ chối request lớn (đo được: 6 MB bị từ chối, 1 MB được nhận), vì vậy client nên thu nhỏ tất cả ảnh cùng lúc xuống dưới 4 MB, cạnh dài khoảng 1600 px.

`POST /api/ai/chat/images/confirm` nhận JSON `{session_id, listings, mode, message?, store_transcript}` để xác nhận nhóm ảnh hoặc sửa dữ kiện đã đọc. Ví dụ câu trả lời đầy đủ:

```json
{
  "session": { "id": "..." },
  "status": "ok",
  "reply": "Căn số 1: Căn hộ, 5,2 tỷ, 70 m², 2 phòng ngủ, Quận 7 theo ảnh bạn gửi, mình chưa xác minh được.",
  "scope": "in_scope",
  "listings": [
    {
      "image": 1,
      "is_property": true,
      "readable": true,
      "code": null,
      "title": "Căn hộ",
      "transaction_type": "Sale",
      "property_type": "Apartment",
      "price_vnd": 5200000000,
      "area_m2": 70,
      "bedrooms": 2,
      "location": "Quận 7",
      "legal": null
    }
  ],
  "relation": "same",
  "comparison": {
    "columns": [
      {
        "number": 1,
        "images": [1],
        "origin": "image",
        "property_id": null,
        "title": "Căn hộ",
        "price": 5200000000,
        "transaction_type": "Sale",
        "area": 70,
        "price_per_m2": 74285714,
        "bedrooms": 2,
        "location": "Quận 7",
        "legal": null,
        "property_type": "Apartment"
      }
    ],
    "highlights": []
  },
  "sources": [],
  "related": [],
  "criteria": {},
  "blocked": false,
  "proposals": [],
  "pending_actions": []
}
```

Sau lượt đọc ảnh, người dùng có thể hỏi tiếp về các căn trong cuộc trò chuyện bình thường; các câu hỏi so sánh được tính trực tiếp từ dữ kiện đã lưu trong phiên. Những câu hỏi này không gọi mô hình, và câu trả lời vẫn ghi vào cùng phiên với `sources` rỗng.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observer](https://observer.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
