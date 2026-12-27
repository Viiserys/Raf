import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.raf.library',
  appName: 'Raf',
  webDir: 'dist',
  android: {
    // Android 15+ kenardan kenara çizimde arayüz durum çubuğunun altına girmesin
    adjustMarginsForEdgeToEdge: 'auto',
    backgroundColor: '#f6f1e7',
  },
};

export default config;
