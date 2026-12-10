import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MobileApiError } from '@/services/auth-api';
import {
  updateMobileMyProfile,
  type MobileManagedUser,
} from '@/services/users-api';
import { useAuthStore } from '@/stores/auth-store';

export function ProfileSection({
  onProfileUpdated,
}: {
  onProfileUpdated?: (user: MobileManagedUser) => void;
}) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as MobileManagedUser | null;
  const setUser = useAuthStore((s) => s.setUser);
  const signOut = useAuthStore((s) => s.signOut);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [companyName, setCompanyName] = useState(user?.companyName ?? '');
  const [branch, setBranch] = useState(user?.branch ?? '');
  const [cgpa, setCgpa] = useState(
    user?.cgpa !== undefined ? String(user.cgpa) : '',
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  const handleSave = async () => {
    if (!fullName.trim()) {
      setErrorMsg('Full name is required.');
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const parsedCgpa = cgpa.trim() ? Number(cgpa) : undefined;
      const res = await updateMobileMyProfile({
        fullName: fullName.trim(),
        ...(user.role === 'RECRUITER' && companyName.trim()
          ? { companyName: companyName.trim() }
          : {}),
        ...(user.role === 'STUDENT' && branch.trim()
          ? { branch: branch.trim() }
          : {}),
        ...(user.role === 'STUDENT' &&
        parsedCgpa !== undefined &&
        !Number.isNaN(parsedCgpa)
          ? { cgpa: parsedCgpa }
          : {}),
      });
      setUser(res.user);
      onProfileUpdated?.(res.user);
      setStatusMsg('Profile saved.');
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Unable to save profile',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/login' as never);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.badge}>
        {user.role} · {user.institutionId}
      </Text>
      <Text style={styles.email}>{user.email}</Text>
      <Text style={styles.label}>Full Name</Text>
      <TextInput
        accessibilityLabel="Full Name"
        value={fullName}
        onChangeText={setFullName}
        style={styles.input}
      />
      {user.role === 'RECRUITER' ? (
        <>
          <Text style={styles.label}>Company Name</Text>
          <TextInput
            accessibilityLabel="Company Name"
            value={companyName}
            onChangeText={setCompanyName}
            placeholder="Your company name"
            style={styles.input}
          />
        </>
      ) : null}
      {user.role === 'STUDENT' ? (
        <>
          <Text style={styles.label}>Branch</Text>
          <TextInput
            accessibilityLabel="Branch"
            value={branch}
            onChangeText={setBranch}
            placeholder="e.g. CSE"
            style={styles.input}
          />
          <Text style={styles.label}>CGPA</Text>
          <TextInput
            accessibilityLabel="CGPA"
            value={cgpa}
            onChangeText={setCgpa}
            keyboardType="decimal-pad"
            placeholder="e.g. 8.5"
            style={styles.input}
          />
        </>
      ) : null}
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={handleSave}
          style={styles.saveBtn}
        >
          <Text style={styles.saveText}>{saving ? 'Saving...' : 'Save'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={handleSignOut}
          style={styles.logoutBtn}
        >
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#FFFFFF',
    gap: 8,
  },
  badge: { fontSize: 12, fontWeight: '700', color: '#4F46E5' },
  email: { fontSize: 14, color: '#475569' },
  label: { fontSize: 12, fontWeight: '600', color: '#334155', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 10,
  },
  row: { flexDirection: 'row', gap: 10, marginTop: 4 },
  saveBtn: {
    flex: 1,
    backgroundColor: '#4F46E5',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  saveText: { color: '#FFFFFF', fontWeight: '600' },
  logoutBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  logoutText: { color: '#0F172A', fontWeight: '600' },
  error: { color: '#DC2626', fontSize: 12 },
  success: { color: '#059669', fontSize: 12 },
});
