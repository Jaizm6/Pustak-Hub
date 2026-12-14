import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jaiz.pustakhub',
  appName: 'Pushtak-Hub',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    GoogleAuth: {
      scopes: [
        'profile',
        'email',
        'https://www.googleapis.com/auth/drive.appdata',
      ],
      serverClientId: '186538000540-rc0crgf3qm9jii9h3df3q9bvj49c4e4g.apps.googleusercontent.com',
      androidClientId: '186538000540-hi2qjq4coduoo70g3pl2fnjriln3p4gb.apps.googleusercontent.com',
      forceCodeForRefreshToken: true,
    },
  },
};

export default config;
