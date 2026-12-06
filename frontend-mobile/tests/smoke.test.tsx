import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import HomeScreen from '../app/index';
import { parseMobileEnv } from '@/utils/env';
import { getMobileDashboardRoute } from '@/utils/roles';

describe('frontend-mobile smoke checks', () => {
  it('renders the mobile home shell', async () => {
    await render(<HomeScreen />);
    expect(screen.getByText('Placement Operations Mobile')).toBeTruthy();
  });

  it('maps canonical roles to mobile route groups', () => {
    expect(getMobileDashboardRoute('TPO_ADMIN')).toBe('/(tpo)');
    expect(getMobileDashboardRoute('STUDENT')).toBe('/(student)');
    expect(getMobileDashboardRoute('RECRUITER')).toBe('/(recruiter)');
  });

  it('validates mobile env placeholders safely', () => {
    expect(
      parseMobileEnv({
        EXPO_PUBLIC_API_BASE_URL: '',
        EXPO_PUBLIC_COGNITO_USER_POOL_ID: '',
        EXPO_PUBLIC_COGNITO_CLIENT_ID: '',
      }),
    ).toEqual({
      EXPO_PUBLIC_API_BASE_URL: undefined,
      EXPO_PUBLIC_COGNITO_USER_POOL_ID: undefined,
      EXPO_PUBLIC_COGNITO_CLIENT_ID: undefined,
    });
  });
});
