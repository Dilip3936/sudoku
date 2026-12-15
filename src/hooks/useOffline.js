import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

// Offline readiness: the first visit stores the app and scanner (~20 MB) for use without a connection.
// Call once (it registers the service worker).
export function useOffline() {
  const supported = import.meta.env.PROD && 'serviceWorker' in navigator;
  const [controlled, setControlled] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const { offlineReady: [offlineReady] } = useRegisterSW({ immediate: true });
  useEffect(() => {
    if (supported) navigator.serviceWorker.ready.then(() => setControlled(Boolean(navigator.serviceWorker.controller)));
    const update = () => setOnline(navigator.onLine);
    addEventListener('online', update);
    addEventListener('offline', update);
    return () => { removeEventListener('online', update); removeEventListener('offline', update); };
  }, [supported]);
  return { supported, online, ready: controlled || offlineReady };
}
