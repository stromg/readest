import type { CustomTTSService } from '@/types/customTTS';

/**
 * fork: a speech server on this computer or the local network (Kokoro in a
 * homelab, say). These work without Premium; online services still need it.
 */
export const isLocalTTSService = (service: Pick<CustomTTSService, 'baseUrl'>): boolean => {
  let host: string;
  try {
    host = new URL(service.baseUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === 'localhost' || host === '[::1]') return true;
  if (host.endsWith('.local') || host.endsWith('.localhost')) return true;
  // Private address ranges, only for a real IPv4 address (not 192.168.example.com).
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  return (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
};

/** The services Read Aloud may use: all with Premium, else only local ones. */
export const usableTTSServices = (services: CustomTTSService[], premium: boolean) =>
  premium ? services : services.filter(isLocalTTSService);
