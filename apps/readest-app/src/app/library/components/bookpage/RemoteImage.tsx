import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { pageImageUrl } from '@/services/enrichment/authorPages';

/**
 * An image from Open Library or Wikipedia (through Readest's image cache:
 * downloaded once, then served from disk), or one stored with an author page.
 * Renders `fallback` until it loads, or if it cannot.
 */
const RemoteImage: React.FC<{ src: string; className?: string; fallback?: React.ReactNode }> = ({
  src,
  className,
  fallback = null,
}) => {
  const { appService } = useEnv();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!appService || !src) return setFailed(true);
    let cancelled = false;
    setUrl(null);
    setFailed(false);
    pageImageUrl(appService, src)
      .then((u) => !cancelled && setUrl(u))
      .catch((e) => {
        console.warn('[remote image] failed', src, String(e));
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [appService, src]);

  if (!url || failed) return <>{fallback}</>;
  return <img src={url} alt='' className={className} onError={() => setFailed(true)} />;
};

export default RemoteImage;
