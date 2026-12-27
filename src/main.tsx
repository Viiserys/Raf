import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App, applyTheme, type ThemePref } from './ui/App';

// İlk boyamadan önce temayı uygula (titreşimi önler)
applyTheme(((): ThemePref => {
  try {
    return (localStorage.getItem('raf-theme') as ThemePref) || 'system';
  } catch {
    return 'system';
  }
})());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker (yalnızca web'de, üretim derlemesinde): uygulama kabuğunu çevrimdışı önbelleğe alır.
// Masaüstü (Electron) ve Android (Capacitor) paketlerinde dosyalar zaten cihazda olduğundan gerekmez.
if (import.meta.env.PROD && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !(window as any).Capacitor) {
  import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({ immediate: true });
  });
}
