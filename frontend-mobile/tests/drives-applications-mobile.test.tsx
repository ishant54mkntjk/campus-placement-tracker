import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import StudentHomeScreen from '../app/(student)/index';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'stu-acc',
      idToken: 'stu-id',
      refreshToken: 'stu-ref',
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

describe('Mobile Phase 5 Student Placement Discovery & Apply UI', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
  });

  it('loads open drives and submits an application', async () => {
    const fetchMock = jest.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes('/v1/notifications')) {
        return new Response(JSON.stringify({ items: [], unreadCount: 0 }), {
          status: 200,
        });
      }
      if (
        url.includes('/v1/applications/me') ||
        url.includes('/v1/offers/me')
      ) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (init?.method === 'POST' && url.includes('/applications')) {
        return new Response(
          JSON.stringify({
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentName: 'Asha',
              studentEmail: 'asha@mit.edu',
              status: 'APPLIED',
            },
          }),
          { status: 201 },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              driveId: 'drv_1',
              title: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              jobRole: 'SDE 1',
              location: 'Bengaluru',
              packageLpa: 18,
              minCgpa: 7.5,
              status: 'OPEN',
              hasApplied: false,
              eligibility: { eligible: true, reasons: [] },
            },
          ],
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchMock;

    const screen = await render(<StudentHomeScreen />);

    await waitFor(() => {
      expect(screen.getByText(/Acme SDE 2027/)).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Apply'));

    await waitFor(() => {
      expect(screen.getByText('Applied')).toBeTruthy();
    });
  });
});
