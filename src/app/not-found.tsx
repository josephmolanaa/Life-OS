import { Shell } from '@/components/finance/layout';
import { StatusStateCard } from '@/components/status-state';
import { getLang } from '@/lib/i18n';

export default async function NotFound() {
  const lang = await getLang();
  return (
    <Shell title="404" quickFab={false}>
      <StatusStateCard kind="not-found" lang={lang} badge="404" showSettingsLink />
    </Shell>
  );
}
