import SimpleTasksClient from '@/components/SimpleTasksClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Tasks — Evolve',
  description: 'Fast, clean personal task list synced across your devices.',
};

export default function MyTasksPage() {
  return <SimpleTasksClient />;
}
