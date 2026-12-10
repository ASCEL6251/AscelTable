import { useEffect, useState } from 'react';

/** Chrome/Edge/Android fire beforeinstallprompt; iPhone/iPad need Share → Add to Home Screen. */
interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; notify(); });
  addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('asceltable.installed', '1'); notify(); });
}

export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => void listeners.delete(l); }, []);
  const installed = isStandalone() || localStorage.getItem('asceltable.installed') === '1';
  return {
    available: !installed && (!!deferred || isIos()),
    ios: !deferred && isIos(),
    async install() {
      if (!deferred) return false;
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null; notify();
      return outcome === 'accepted';
    },
  };
}
