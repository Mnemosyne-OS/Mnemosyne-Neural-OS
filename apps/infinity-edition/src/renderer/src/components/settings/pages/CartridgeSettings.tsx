// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeSettings — the page where a memory is put on a drive (doc 66).
 *
 * Its own page rather than a block inside Backup, and the distinction is the
 * product's, not the filing system's: **a backup is a copy you restore from and
 * hope never to need; a cartridge is a memory you take somewhere and work with**
 * (doc 66 §1). Sharing a page would have made the second read as a variant of
 * the first, and the choice of what travels — which is the whole idea — read as
 * an option on an export.
 *
 * The page is deliberately thin. Everything it does lives in
 * {@link CartridgeSection}, so the two can be assembled differently later
 * without a second implementation of the picker: the export flow doc 66 §2b
 * describes has more categories to come (models, documents, cartridges,
 * credits), and each is a row in that section, not a new page.
 *
 * ⛔ No category is drawn before it works. A greyed-out "models — soon" is a
 * promise the build cannot keep, and this codebase has already paid for that
 * shape once (doc 63 §13: a progress bar filling to 5/5 IS a promise). What is
 * not carried is said in one sentence inside the section instead.
 *
 * @module settings/pages/CartridgeSettings
 */
import { HardDrive } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import CartridgeSection from './CartridgeSection';

export default function CartridgeSettings() {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, textAlign: 'left' }}>
      <SettingsPageHeader
        icon={<HardDrive size={18} />}
        eyebrow={t('backup.cartridge.beta')}
        title={t('backup.cartridge.title')}
        subtitle={t('backup.cartridge.pageSubtitle')}
      />
      <CartridgeSection />
    </div>
  );
}
