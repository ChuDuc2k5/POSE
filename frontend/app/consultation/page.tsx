import { redirect } from 'next/navigation';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Tư vấn bất động sản | TERAVA', alternates: { canonical: '/consultation' } };

export default function ConsultationPage() {
  redirect('/tro-ly-ai');
}
