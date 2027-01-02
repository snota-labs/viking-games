import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.snotalabs.vikinggames',
  appName: 'Viking Games',
  webDir: 'dist',
  ios: {
    backgroundColor: '#10355E',
    contentInset: 'never',
    allowsLinkPreview: false,
    scrollEnabled: false,
  },
};

export default config;
