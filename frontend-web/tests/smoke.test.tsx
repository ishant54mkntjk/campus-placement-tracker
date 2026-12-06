import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HomePage from '@/app/page';
import { parsePublicWebEnv } from '@/lib/env';
import { getWebDashboardRoute } from '@/lib/roles';

describe('frontend-web smoke checks', () => {
  it('renders the Campus Placement Tracker portal shell', () => {
    render(<HomePage />);
    expect(
      screen.getByRole('heading', { name: 'Placement Operations Portal' }),
    ).toBeInTheDocument();
    expect(screen.getByText('TPO / Admin')).toBeInTheDocument();
    expect(screen.getByText('Student')).toBeInTheDocument();
    expect(screen.getByText('Recruiter')).toBeInTheDocument();
  });

  it('maps canonical roles to expected web dashboard routes', () => {
    expect(getWebDashboardRoute('TPO_ADMIN')).toBe('/admin');
    expect(getWebDashboardRoute('STUDENT')).toBe('/student');
    expect(getWebDashboardRoute('RECRUITER')).toBe('/recruiter');
  });

  it('validates public web environment placeholders safely', () => {
    expect(
      parsePublicWebEnv({
        NEXT_PUBLIC_API_BASE_URL: '',
        NEXT_PUBLIC_COGNITO_USER_POOL_ID: '',
        NEXT_PUBLIC_COGNITO_CLIENT_ID: '',
      }),
    ).toEqual({
      NEXT_PUBLIC_API_BASE_URL: undefined,
      NEXT_PUBLIC_COGNITO_USER_POOL_ID: undefined,
      NEXT_PUBLIC_COGNITO_CLIENT_ID: undefined,
    });
  });
});
