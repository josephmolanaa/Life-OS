import { redirect } from 'next/navigation';

// One dashboard: '/' carries the consistency graph data.
export default function DashboardPage() {
  redirect('/');
}
