import { createClient } from '@/lib/supabase/server';
import { requireFinance, totals } from '@/lib/data';
import { LifeOsDashboard } from '@/components/LifeOsDashboard';
import { Shell } from '@/components/finance/layout';
import { redirect } from 'next/navigation';

// Prevent SSR stalls when Supabase or slow network delays queries
const withTimeout = <T,>(p: Promise<T>, fallback: T, ms = 2500): Promise<T> =>
  Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

export default async function Home() {
  const supabase = await createClient();
  const authRes = await withTimeout(supabase.auth.getUser(), { data: { user: null }, error: null } as any, 3000);
  const user = authRes?.data?.user;
  if (!user) redirect('/login');

  let financeSummary: { totalBalance: number; income: number; expense: number; savingRate: number } | null = null;
  const consistencyHistory: Record<string, number> = {};

  // Contributions fetch with timeout guard
  const fetchContributions = async () => {
    try {
      const res = await supabase
        .from('contributions')
        .select('date,count')
        .eq('user_id', user.id)
        .gte('date', new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10));
      return (res.data || []) as Array<{ date: string; count: number }>;
    } catch {
      return [];
    }
  };
  const [contributions, data] = await Promise.all([
    withTimeout(fetchContributions(), [], 2000),
    withTimeout(requireFinance(), null, 2500).catch((err) => {
      console.error('Failed to load finance data for home.', err);
      return null;
    }),
  ]);
  for (const row of contributions || []) consistencyHistory[String(row.date)] = Number(row.count) || 0;

  if (data) {
    const t = totals(data);
    financeSummary = {
      totalBalance: t.totalBalance,
      income: t.income,
      expense: t.expense,
      savingRate: t.savingRate
    };
  }

  // Wrap the dashboard inside the unified Shell layout (which shows the Sidebar)
  return (
    <Shell title="Dashboard" quickFab={false}>
      <LifeOsDashboard financeSummary={financeSummary} consistencyHistory={consistencyHistory} />
    </Shell>
  );
}
