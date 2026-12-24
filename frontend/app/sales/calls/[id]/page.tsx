import { requirePageSession } from '@/lib/page-session';
import { CallsWorkspace } from '@/components/calls-workspace';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePageSession(`/sales/calls/${id}`, ['Sales', 'Admin']);
  return <CallsWorkspace sales id={id} />;
}
