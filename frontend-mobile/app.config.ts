import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Campus Placement Tracker',
  slug: 'campus-placement-tracker',
  version: '0.1.0',
  scheme: 'campusplacement',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  android: {
    package: 'com.campusplacement.tracker',
    adaptiveIcon: {
      backgroundColor: '#0F172A',
    },
  },
  plugins: ['expo-router', 'expo-sqlite', 'expo-secure-store'],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    awsRegion: 'ap-south-1',
  },
});
