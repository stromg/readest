import React, { useEffect, useRef, useState } from 'react';
import { MdEject } from 'react-icons/md';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';
import { KOBO_VOLUME, ejectKobo } from '@/services/enrichment/kobo';
import { useKoboStore } from '@/store/koboStore';

const POLL_MS = 3000;

/**
 * A green "Kobo" chip while a Kobo is plugged in: click it to update the
 * On my Kobo list, or eject the Kobo from the button beside it.
 */
const KoboStatus: React.FC = () => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { connected, setConnected } = useKoboStore();
  const [busy, setBusy] = useState(false);
  // Set when we ejected it, so its going away isn't reported as unplugged.
  const ejectedRef = useRef(false);
  const firstRef = useRef(true);
  const connectedRef = useRef(false);

  useEffect(() => {
    if (!appService?.isDesktopApp) return;
    let cancelled = false;
    const toast = (message: string) =>
      eventDispatcher.dispatch('toast', { type: 'info', message, timeout: 5000 });
    const check = async () => {
      const now = await appService.exists(KOBO_VOLUME, 'None').catch(() => false);
      if (cancelled) return;
      if (now !== connectedRef.current && !firstRef.current) {
        if (now) toast(_('Kobo connected'));
        else if (!ejectedRef.current) toast(_('Kobo disconnected'));
      }
      if (now) ejectedRef.current = false;
      connectedRef.current = now;
      firstRef.current = false;
      setConnected(now);
    };
    void check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [appService, setConnected, _]);

  if (!connected) return null;

  const eject = async () => {
    setBusy(true);
    const ok = await ejectKobo().catch(() => false);
    setBusy(false);
    if (ok) {
      ejectedRef.current = true;
      connectedRef.current = false;
      setConnected(false);
    }
    eventDispatcher.dispatch('toast', {
      type: 'info',
      timeout: 6000,
      message: ok
        ? _('Kobo ejected. You can unplug it; it updates its library by itself.')
        : _('Could not eject the Kobo. Is another app using it?'),
    });
  };

  return (
    <div className='flex items-center rounded-full bg-green-600/15 text-green-700 dark:text-green-400'>
      <button
        type='button'
        className='flex h-7 items-center gap-1.5 ps-3 pe-1.5 text-xs font-semibold'
        title={_('Update On my Kobo')}
        onClick={() => eventDispatcher.dispatch('sync-kobo')}
      >
        <span aria-hidden='true' className='h-2 w-2 rounded-full bg-green-500' />
        Kobo
      </button>
      <button
        type='button'
        className='flex h-7 items-center pe-2.5 ps-1 disabled:opacity-50'
        title={_('Eject Kobo')}
        aria-label={_('Eject Kobo')}
        disabled={busy}
        onClick={() => void eject()}
      >
        <MdEject className='h-4 w-4' />
      </button>
    </div>
  );
};

export default KoboStatus;
