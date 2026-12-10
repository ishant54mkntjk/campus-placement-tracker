import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { MobileUploadsCard } from '@/components/MobileUploadsCard';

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

describe('MobileUploadsCard', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
  });

  it('lists completed uploads in category and deletes an upload', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith('/v1/uploads/me')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  uploadId: 'upl_1',
                  category: 'resumes',
                  fileName: 'cv.pdf',
                  contentType: 'application/pdf',
                  sizeBytes: 2048,
                  status: 'COMPLETED',
                  createdAt: '2027-01-10T10:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/v1/uploads/upl_1') && init?.method === 'DELETE') {
          return new Response(
            JSON.stringify({ deleted: true, uploadId: 'upl_1' }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      });
    globalThis.fetch = fetchMock;

    const screen = await render(
      <MobileUploadsCard category="resumes" title="My Resumes (Private S3)" />,
    );

    await waitFor(() => {
      expect(screen.getByText('cv.pdf')).toBeTruthy();
      expect(screen.getByText('COMPLETED')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Delete'));
    await waitFor(() => {
      expect(screen.getByText('Confirm Delete')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Confirm Delete'));

    await waitFor(() => {
      expect(screen.getByText('No uploaded files yet.')).toBeTruthy();
    });
  });
});
