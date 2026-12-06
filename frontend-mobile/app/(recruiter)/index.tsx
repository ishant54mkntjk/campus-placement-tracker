import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ProfileSection } from '@/components/ProfileSection';

export default function RecruiterHomeScreen() {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ProfileSection />
      <View style={styles.card}>
        <Text style={styles.title}>Assigned Drives</Text>
        <Text style={styles.subtitle}>
          Assigned campus drives and applicant shortlists will appear here next.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 16 },
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#FFFFFF',
  },
  title: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  subtitle: { marginTop: 4, fontSize: 13, color: '#64748B' },
});
