import { requirePageSession } from '@/lib/page-session';
import { AdminFeedback } from '@/components/admin-feedback';
export const metadata = { title: 'Phản hồi khách hàng | TERAVA', robots: { index: false, follow: false } };
export default async function AdminFeedbackPage() {
  await requirePageSession('/admin/feedback', ['Admin']);
  return <AdminFeedback />;
}
