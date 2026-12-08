import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mobileEmailSchema, mobileOtpSchema } from '@/features/auth/schemas';
import {
  MobileApiError,
  resendConfirmationMobile,
  sendLoginOtpMobile,
  verifyLoginOtpMobile,
} from '@/services/auth-api';
import { useAuthStore } from '@/stores/auth-store';
import { getMobileDashboardRoute } from '@/utils/roles';

export default function LoginScreen() {
  const router = useRouter();
  const signInWithTokens = useAuthStore((s) => s.signInWithTokens);

  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [session, setSession] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSendOtp = async () => {
    setErrorMsg(null);
    setUnverifiedEmail(null);
    const parsed = mobileEmailSchema.safeParse({ email });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid email');
      return;
    }

    setLoading(true);
    try {
      const res = await sendLoginOtpMobile({ email: parsed.data.email });
      setEmail(parsed.data.email);
      setSession(res.session);
    } catch (err) {
      if (err instanceof MobileApiError) {
        setErrorMsg(err.message);
        if (/confirm your email verification code/i.test(err.message)) {
          setUnverifiedEmail(parsed.data.email);
        }
      } else {
        setErrorMsg('Unable to send OTP');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverUnverified = async () => {
    if (!unverifiedEmail) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await resendConfirmationMobile({ email: unverifiedEmail });
      router.push({
        pathname: '/(auth)/verify-otp',
        params: { email: unverifiedEmail },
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

  const handleVerifyOtp = async () => {
    if (!session) return;
    setErrorMsg(null);
    const parsed = mobileOtpSchema.safeParse({ otpCode });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid OTP');
      return;
    }

    setLoading(true);
    try {
      const res = await verifyLoginOtpMobile({
        email,
        session,
        otpCode: parsed.data.otpCode,
      });
      await signInWithTokens(res.tokens, res.user);
      router.replace(getMobileDashboardRoute(res.user.role) as never);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Invalid or expired OTP',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Sign In with Email OTP</Text>

      {!session ? (
        <>
          <TextInput
            accessibilityLabel="Email Address"
            placeholder="Email address"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={handleSendOtp}
            style={styles.button}
          >
            <Text style={styles.buttonText}>
              {loading ? 'Sending...' : 'Send Email OTP'}
            </Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.hint}>Enter the OTP sent to {email}</Text>
          <TextInput
            accessibilityLabel="OTP Code"
            placeholder="Enter OTP"
            keyboardType="number-pad"
            value={otpCode}
            onChangeText={setOtpCode}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={handleVerifyOtp}
            style={styles.button}
          >
            <Text style={styles.buttonText}>
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </Text>
          </Pressable>
        </>
      )}

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {unverifiedEmail ? (
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={handleRecoverUnverified}
          style={styles.button}
        >
          <Text style={styles.buttonText}>
            Resend Verification Code & Verify Email
          </Text>
        </Pressable>
      ) : null}

      <Link href="/(auth)/register" asChild>
        <Pressable>
          <Text style={styles.link}>Create a Student or Recruiter account</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  hint: { fontSize: 14, color: '#475569' },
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
  error: { color: '#DC2626', fontSize: 13 },
  link: { color: '#4F46E5', marginTop: 8, textAlign: 'center' },
});
