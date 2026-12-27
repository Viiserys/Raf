import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { getStorage } from '../../storage';
import { isIOS, isSafari, isStandalone } from '../../platform/env';
import { fsAccessSupported, dirPermission, type AutoBackupConfig } from '../../backup/autoBackup';
import { downloadBackup } from '../../services/backupActions';
import { useLive, useSetting } from '../hooks/useLive';
import { Icon, type IconName } from './Icon';
import { useToast } from './ui';

const WEEK = 7 * 24 * 3600 * 1000;

function Banner({ icon, tone, children, onClose, testId }: { icon: IconName; tone: 'info' | 'warn'; children: ReactNode; onClose?: () => void; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={`mx-4 mt-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm sm:mx-6 ${
        tone === 'warn'
          ? 'border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-100'
          : 'border-ink/10 bg-white/60 dark:border-white/10 dark:bg-white/5'
      }`}
    >
      <Icon name={icon} size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1 leading-relaxed">{children}</div>
      {onClose && (
        <button className="icon-btn -my-1 -mr-2 !h-7 !w-7" aria-label="Kapat" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}

export function Banners() {
  const docCount = useLive(async () => (await getStorage().listDocuments()).length, [], ['documents']) ?? 0;
  const [iosDismissed, setIosDismissed] = useSetting('iosBannerDismissed', false);
  const [lastBackup] = useSetting<number | null>('lastManualBackupAt', null);
  const [reminderSnooze, setReminderSnooze] = useSetting<number>('backupReminderSnooze', 0);
  const [persist] = useSetting<'granted' | 'denied' | 'unsupported' | null>('persistResult', null);
  const [persistSeen, setPersistSeen] = useSetting('persistBannerSeen', false);
  const auto = useLive(() => getStorage().getSetting<AutoBackupConfig>('autoBackup'), [], ['settings']);
  const [needsPerm, setNeedsPerm] = useState(false);
  const toast = useToast();

  useEffect(() => {
    (async () => {
      if (!auto?.enabled || !fsAccessSupported()) return setNeedsPerm(false);
      const h = await getStorage().getSetting<FileSystemDirectoryHandle>('autoBackupDir');
      setNeedsPerm(!!h && (await dirPermission(h as any)) !== 'granted');
    })();
  }, [auto]);

  const showIOS = (isIOS() || isSafari()) && !isStandalone() && !iosDismissed;
  const autoActive = !!auto?.enabled && fsAccessSupported();
  const now = Date.now();
  const showReminder = docCount > 0 && !autoActive && (lastBackup ?? 0) < now - WEEK && reminderSnooze < now;

  return (
    <>
      {persist && !persistSeen && (
        <Banner
          icon="shield"
          tone={persist === 'granted' ? 'info' : 'warn'}
          onClose={() => setPersistSeen(true)}
          testId="persist-banner"
        >
          {persist === 'granted' ? (
            <>
              <b>Kalıcı depolama etkin.</b> Tarayıcı, yer azalsa bile Raf verilerinizi kendiliğinden silmeyecek.
            </>
          ) : persist === 'denied' ? (
            <>
              <b>Kalıcı depolama izni verilmedi.</b> Tarayıcı, disk dolduğunda verileri silebilir. Uygulamayı yükleyerek (Ana ekrana ekle / Yükle) ya da düzenli yedek
              alarak verilerinizi koruyun.
            </>
          ) : (
            <>Bu tarayıcı kalıcı depolama isteğini desteklemiyor. Düzenli yedek almanızı öneririz.</>
          )}
        </Banner>
      )}
      {showIOS && (
        <Banner icon="info" tone="warn" onClose={() => setIosDismissed(true)} testId="ios-banner">
          <b>iPhone / iPad / Safari kullanıyorsanız Raf'ı Ana Ekrana ekleyin.</b> Safari, ana ekrana eklenmemiş sitelerin verilerini bir süre ziyaret edilmezse (≈7 gün)
          silebilir. Paylaş <span aria-hidden>⎋</span> düğmesine dokunun → <b>Ana Ekrana Ekle</b>. Böylece Raf bir uygulama gibi açılır ve verileriniz kalıcı olur.
        </Banner>
      )}
      {needsPerm && (
        <Banner icon="warning" tone="warn" testId="backup-perm-banner">
          Otomatik yedek klasörüne yazmak için izin yenilenmeli.{' '}
          <button
            className="font-semibold underline"
            onClick={async () => {
              const h = await getStorage().getSetting<FileSystemDirectoryHandle>('autoBackupDir');
              if (h && (await dirPermission(h as any, true)) === 'granted') {
                setNeedsPerm(false);
                toast('Yedek klasörü izni yenilendi', 'success');
              }
            }}
          >
            İzni ver
          </button>
        </Banner>
      )}
      {showReminder && (
        <Banner icon="save" tone="info" onClose={() => setReminderSnooze(now + WEEK)} testId="backup-reminder">
          {lastBackup ? 'Son yedeğinizin üzerinden bir haftadan fazla geçti.' : 'Henüz hiç yedek almadınız.'} Verileriniz yalnızca bu cihazda duruyor.{' '}
          <button className="font-semibold underline" onClick={() => downloadBackup().then(() => toast('Yedek indirildi', 'success'))}>
            Yedeğini indir
          </button>
          {fsAccessSupported() && (
            <>
              {' '}
              ya da <a className="font-semibold underline" href="#/settings">otomatik yedeği aç</a>
            </>
          )}
          .
        </Banner>
      )}
    </>
  );
}
