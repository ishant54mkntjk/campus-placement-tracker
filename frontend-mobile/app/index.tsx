import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.badge}>CAMPUS PLACEMENT TRACKER</Text>
      <Text style={styles.title}>Placement Operations Mobile</Text>
      <Text style={styles.subtitle}>
        Offline-capable companion for TPOs, Students, and Recruiters.
      </Text>
      <View style={styles.actions}>
        <Link href="/(auth)/login" style={styles.primaryLink}>
          Sign In with Email OTP
        </Link>
        <Link href="/(auth)/register" style={styles.secondaryLink}>
          Create Account
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#F8FAFC',
  },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4F46E5',
    letterSpacing: 1,
  },
  title: {
    marginTop: 8,
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: '#475569',
  },
  actions: {
    marginTop: 24,
    gap: 12,
  },
  primaryLink: {
    backgroundColor: '#4F46E5',
    color: '#FFFFFF',
    textAlign: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    fontWeight: '600',
  },
  secondaryLink: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    color: '#0F172A',
    textAlign: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    fontWeight: '600',
  },
});
