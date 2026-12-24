'use client';
import './globals.css';
import './pose.css';
import './account-ui.css';
import './terava-theme.css';
import { PageError } from '@/components/page-error';

export default function GlobalError() {
  return (
    <html lang="vi">
      <body>
        <title>Chưa thể tải trang | TERAVA</title>
        <PageError />
      </body>
    </html>
  );
}
