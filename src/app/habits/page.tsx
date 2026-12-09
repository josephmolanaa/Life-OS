'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/finance/layout';
import { HuntCard, useHunt } from '@/components/hunt-card';
import { ContentSkeleton } from '@/components/app-loading';
import { getLang, type Lang } from '@/lib/i18n';

export default function HabitsPage() {
  const [lang, setLang] = useState<Lang>('en');
  useEffect(() => { getLang().then(setLang); }, []);
  const hunt = useHunt();
  return <Shell title={lang === 'id' ? 'Kebiasaan' : 'Habits'} quickFab={false}>
    <div className="lifeDashboard">
      <header>
        <h2 style={{ margin: '0 0 8px' }}>Hunter mode</h2>
        <p className="muted">{lang === 'id' ? 'Poin otomatis: kerja ≥8 jam +1 (≥16 jam +2), air Duckies sesuai target +1, diary +1, Daily Bounty +1.' : 'Auto points: work ≥8h +1 (≥16h +2), Duckies water goal +1, diary +1, Daily Bounty +1.'}</p>
      </header>
      {hunt.ready ? <HuntCard hunt={hunt} lang={lang} /> : <ContentSkeleton variant="habits" />}
    </div>
  </Shell>;
}
