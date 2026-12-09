import Link from 'next/link';
import { ChevronDown, ChevronRight, Layers, SlidersHorizontal, Sun, UserRound, WalletCards } from 'lucide-react';
import { ChromeControls } from '@/components/finance/chrome-controls';
import { Shell } from '@/components/finance/layout';
import { AiProviderSettings } from '@/components/ai-settings';
import { AppInfoSettings } from '@/components/app-info-settings';
import { DuckiesSettings } from '@/components/duckies-settings';
import { getLang } from '@/lib/i18n';

export default async function SettingsPage() {
  const id = (await getLang()) === 'id';

  const quickLinks = [
    { href: '#general', label: id ? 'Tampilan' : 'Appearance' },
    { href: '#account', label: id ? 'Akun & modul' : 'Account & modules' },
    { href: '#duckies', label: 'Duckies' },
    { href: '#ai', label: id ? 'Koneksi AI' : 'AI connection' },
    { href: '#about', label: id ? 'Aplikasi' : 'About' },
  ];

  return <Shell title={id ? 'Pengaturan' : 'Settings'} quickFab={false}>
    <div className="generalSettings">
      <header className="settingsPageHeader">
        <span className="settingsEyebrow">{id ? 'PREFERENSI APLIKASI' : 'APP PREFERENCES'}</span>
        <h2>{id ? 'Atur Life OS sesuai kebutuhanmu.' : 'Make Life OS feel like yours.'}</h2>
        <p className="muted">{id ? 'Kelola tampilan, akun, widget Duckies, dan koneksi AI dalam satu tempat.' : 'Configure appearance, account modules, Duckies widget, and AI connections in one place.'}</p>
        <nav className="settingsQuickNav" aria-label={id ? 'Navigasi bagian pengaturan' : 'Settings sections'}>
          {quickLinks.map(item => <a key={item.href} href={item.href} className="settingsQuickPill">{item.label}</a>)}
        </nav>
      </header>

      <details id="general" className="card settingsCard generalSettingsCard collapsibleCard" open>
        <summary className="settingsSectionHeader">
          <div className="settingsHeaderLead">
            <span className="settingsIconBadge"><SlidersHorizontal size={18} aria-hidden="true" /></span>
            <div>
              <h2>{id ? 'Tampilan & bahasa' : 'Appearance & language'}</h2>
              <p className="muted noMargin">{id ? 'Pilihan tema dan bahasa berlaku di seluruh aplikasi.' : 'Theme and language preferences apply across the whole app.'}</p>
            </div>
          </div>
          <span className="collapseToggle"><ChevronDown size={18} className="collapseChevron" aria-hidden="true" /></span>
        </summary>
        <div className="generalSettingsOptions">
          <div className="settingRow">
            <div className="settingRowText">
              <span className="settingRowIcon"><Sun size={17} aria-hidden="true" /></span>
              <div>
                <b>{id ? 'Tema & bahasa' : 'Theme & language'}</b>
                <p className="muted noMargin">{id ? 'Ubah mode terang/gelap dan bahasa antarmuka.' : 'Switch light/dark mode and interface language.'}</p>
              </div>
            </div>
            <ChromeControls expanded />
          </div>
        </div>
      </details>

      <details id="account" className="card settingsCard generalSettingsLinksCard collapsibleCard" open>
        <summary className="settingsSectionHeader">
          <div className="settingsHeaderLead">
            <span className="settingsIconBadge"><Layers size={18} aria-hidden="true" /></span>
            <div>
              <h2>{id ? 'Akun & modul' : 'Account & modules'}</h2>
              <p className="muted noMargin">{id ? 'Kelola profil pengguna serta konfigurasi modul keuangan.' : 'Manage your profile and module-specific preferences.'}</p>
            </div>
          </div>
          <span className="collapseToggle"><ChevronDown size={18} className="collapseChevron" aria-hidden="true" /></span>
        </summary>
        <div className="settingsLinkGrid">
          <Link className="settingsLink" href="/account">
            <span className="settingsLinkIcon"><UserRound size={18} aria-hidden="true" /></span>
            <span className="settingsLinkMeta">
              <b>{id ? 'Akun' : 'Account'}</b>
              <small>{id ? 'Profil, nama tampilan & kata sandi' : 'Profile, display name & password'}</small>
            </span>
            <ChevronRight size={16} className="settingsLinkArrow" aria-hidden="true" />
          </Link>
          <Link className="settingsLink" href="/finance/settings">
            <span className="settingsLinkIcon"><WalletCards size={18} aria-hidden="true" /></span>
            <span className="settingsLinkMeta">
              <b>{id ? 'Pengaturan keuangan' : 'Finance settings'}</b>
              <small>{id ? 'Mata uang, dompet & kategori' : 'Currency, wallets & categories'}</small>
            </span>
            <ChevronRight size={16} className="settingsLinkArrow" aria-hidden="true" />
          </Link>
        </div>
      </details>

      <DuckiesSettings lang={id ? 'id' : 'en'} />
      <AiProviderSettings lang={id ? 'id' : 'en'} />
      <AppInfoSettings lang={id ? 'id' : 'en'} />
    </div>
  </Shell>;
}
