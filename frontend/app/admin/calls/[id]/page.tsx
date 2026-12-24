import { requirePageSession } from '@/lib/page-session';
import { CallsWorkspace } from '@/components/calls-workspace';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePageSession(`/admin/calls/${id}`, ['Admin']);
  return <CallsWorkspace id={id} />;
}
