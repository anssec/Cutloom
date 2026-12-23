import { JobPageClient } from '@/components/JobPageClient';

export const dynamic = 'force-dynamic';

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <JobPageClient jobId={id} />;
}
