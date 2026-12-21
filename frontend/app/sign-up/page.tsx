import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth-form';
import { redirectSignedInUser } from '@/lib/page-session';
export const metadata: Metadata = { title: 'Đăng ký | TERAVA', alternates: { canonical: '/sign-up' } };
export default async function SignUp() {
  await redirectSignedInUser('/sign-up');
  return <AuthForm mode="signup" />;
}
