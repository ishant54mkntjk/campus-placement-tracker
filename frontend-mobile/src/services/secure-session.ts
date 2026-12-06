import * as SecureStore from 'expo-secure-store';

const SESSION_STORAGE_KEY = 'cpt_auth_tokens_v1';

export interface MobileSessionTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

export async function saveMobileSessionTokens(
  tokens: MobileSessionTokens,
): Promise<void> {
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, JSON.stringify(tokens));
}

export async function loadMobileSessionTokens(): Promise<MobileSessionTokens | null> {
  const raw = await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MobileSessionTokens>;
    if (!parsed.accessToken || !parsed.idToken || !parsed.refreshToken) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      idToken: parsed.idToken,
      refreshToken: parsed.refreshToken,
    };
  } catch {
    return null;
  }
}

export async function clearMobileSessionTokens(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
}
