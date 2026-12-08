import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mobileRegisterSchema } from '@/features/auth/schemas';
import {
  MobileApiError,
  registerMobile,
  resendConfirmationMobile,
} from '@/services/auth-api';

export default function RegisterScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'RECRUITER'>('STUDENT');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [existingEmail, setExistingEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    setErrorMsg(null);
    setExistingEmail(null);
    const parsed = mobileRegisterSchema.safeParse({ email, fullName, role });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid input');
      return;
    }

    setLoading(true);
    try {
      const res = await registerMobile(parsed.data);
      router.push({
        pathname: '/(auth)/verify-otp',
        params: { email: res.email },
      } as never);
    } catch (err) {
      if (err instanceof MobileApiError) {
        setErrorMsg(err.message);
        if (err.status === 409) {
          setExistingEmail(parsed.data.email);
        }
      } else {
        setErrorMsg('Registration failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendExisting = async () => {
    if (!existingEmail) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await resendConfirmationMobile({ email: existingEmail });
      router.push({
        pathname: '/(auth)/verify-otp',
        params: { email: existingEmail },
      } as never);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to resend verification code',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Create Account</Text>
      <TextInput
        accessibilityLabel="Email"
        placeholder="Email address"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Full Name"
        placeholder="Full name"
        value={fullName}
        onChangeText={setFullName}
        style={styles.input}
      />

      <View style={styles.roleRow}>
        {(['STUDENT', 'RECRUITER'] as const).map((option) => (
          <Pressable
            key={option}
            accessibilityRole="button"
            onPress={() => setRole(option)}
            style={[
              styles.roleBtn,
              role === option ? styles.roleBtnActive : null,
            ]}
          >
            <Text
              style={role === option ? styles.roleTextActive : styles.roleText}
            >
              {option === 'STUDENT' ? 'Student' : 'Recruiter'}
            </Text>
          </Pressable>
        ))}
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {existingEmail ? (
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={handleResendExisting}
          style={styles.button}
        >
          <Text style={styles.buttonText}>
            Resend Verification Code & Verify
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        disabled={loading}
        onPress={handleRegister}
        style={styles.button}
      >
        <Text style={styles.buttonText}>
          {loading ? 'Registering...' : 'Register with Email OTP'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 12,
    backgroundColor: '#FFFFFF',
  },
  roleRow: { flexDirection: 'row', gap: 12 },
  roleBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  roleBtnActive: { borderColor: '#4F46E5', backgroundColor: '#EEF2FF' },
  roleText: { color: '#334155', fontWeight: '600' },
  roleTextActive: { color: '#4F46E5', fontWeight: '700' },
  button: {
    backgroundColor: '#4F46E5',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  error: { color: '#DC2626', fontSize: 13 },
});
