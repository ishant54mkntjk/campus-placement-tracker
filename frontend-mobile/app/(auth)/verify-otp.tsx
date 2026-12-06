import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mobileEmailSchema, mobileOtpSchema } from '@/features/auth/schemas';
import {
  MobileApiError,
  confirmSignupMobile,
  resendConfirmationMobile,
} from '@/services/auth-api';

export default function VerifyOtpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [otpCode, setOtpCode] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const parsedEmail = mobileEmailSchema.safeParse({ email });
    const parsedOtp = mobileOtpSchema.safeParse({ otpCode });
    if (!parsedEmail.success) {
      setErrorMsg(parsedEmail.error.issues[0]?.message ?? 'Invalid email');
      return;
    }
    if (!parsedOtp.success) {
      setErrorMsg(parsedOtp.error.issues[0]?.message ?? 'Invalid OTP');
      return;
    }

    setLoading(true);
    try {
      const res = await confirmSignupMobile({
        email: parsedEmail.data.email,
        otpCode: parsedOtp.data.otpCode,
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Verification failed',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const parsedEmail = mobileEmailSchema.safeParse({ email });
    if (!parsedEmail.success) {
      setErrorMsg(parsedEmail.error.issues[0]?.message ?? 'Invalid email');
      return;
    }

    setLoading(true);
    try {
      const res = await resendConfirmationMobile({
        email: parsedEmail.data.email,
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Unable to resend OTP',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Verify Signup OTP</Text>
      <TextInput
        accessibilityLabel="Email"
        placeholder="Email address"
        autoCapitalize="none"
        value={email}
        onChangeText={setEmail}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Verification Code"
        placeholder="OTP code"
        keyboardType="number-pad"
        value={otpCode}
        onChangeText={setOtpCode}
        style={styles.input}
      />

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.status}>{statusMsg}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={loading}
        onPress={handleConfirm}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Confirm Email</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        disabled={loading}
        onPress={handleResend}
        style={styles.secondaryBtn}
      >
        <Text style={styles.secondaryText}>Resend Verification Code</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace('/(auth)/login' as never)}
      >
        <Text style={styles.link}>Go to Sign In</Text>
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
  button: {
    backgroundColor: '#4F46E5',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryText: { color: '#334155', fontWeight: '600' },
  error: { color: '#DC2626', fontSize: 13 },
  status: { color: '#059669', fontSize: 13 },
  link: { color: '#4F46E5', textAlign: 'center', marginTop: 8 },
});
