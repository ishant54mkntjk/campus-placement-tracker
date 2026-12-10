import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { MobileUploadsCard } from '@/components/MobileUploadsCard';
import {
  normalizeMobileUploadFilename,
  resolveMobileUploadMimeType,
} from '@/services/uploads-api';

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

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
    jest.clearAllMocks();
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

  it('validates MIME types and normalizes filenames for PDF, JPG, and PNG', () => {
    expect(resolveMobileUploadMimeType('application/pdf', 'offer.pdf')).toBe(
      'application/pdf',
    );
    expect(resolveMobileUploadMimeType('image/jpg', 'scan.jpg')).toBe(
      'image/jpeg',
    );
    expect(resolveMobileUploadMimeType(undefined, 'badge.PNG')).toBe(
      'image/png',
    );
    expect(
      resolveMobileUploadMimeType('application/x-msdownload', 'bad.exe'),
    ).toBeNull();
    expect(
      normalizeMobileUploadFilename('Offer Letter (1).pdf', 'application/pdf'),
    ).toBe('Offer_Letter_1.pdf');
    expect(
      normalizeMobileUploadFilename('()@.pdf', 'application/pdf'),
    ).toBeNull();
  });

  it('completes native PDF, JPG, and PNG upload via presigned S3 URL and refreshes list', async () => {
    const pickerMock = jest.mocked(DocumentPicker.getDocumentAsync);
    pickerMock
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/offer.pdf',
            name: 'Offer Letter (4).pdf',
            mimeType: 'application/pdf',
            size: 4096,
            lastModified: 1700000000000,
          },
        ],
      })
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/photo.jpg',
            name: 'photo.jpg',
            mimeType: 'image/jpeg',
            size: 2048,
            lastModified: 1700000000000,
          },
        ],
      })
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/badge.png',
            name: 'badge.png',
            mimeType: 'image/png',
            size: 1024,
            lastModified: 1700000000000,
          },
        ],
      });

    const uploadedItems: Array<Record<string, unknown>> = [];
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.startsWith('file:///cache/')) {
          return {
            ok: true,
            status: 200,
            blob: async () =>
              new Blob(['file-bytes'], { type: 'application/pdf' }),
          } as Response;
        }
        if (url.endsWith('/v1/uploads/me') && method === 'GET') {
          return new Response(JSON.stringify({ items: [...uploadedItems] }), {
            status: 200,
          });
        }
        if (url.endsWith('/v1/uploads/intent') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            fileName: string;
            contentType: string;
            sizeBytes: number;
          };
          const item = {
            uploadId: `upl_${uploadedItems.length + 1}`,
            category: 'offers',
            fileName: body.fileName,
            contentType: body.contentType,
            sizeBytes: body.sizeBytes,
            status: 'PENDING',
            createdAt: '2027-01-10T10:00:00Z',
          };
          return new Response(
            JSON.stringify({
              upload: item,
              presignedPutUrl: 'https://s3.example.com/presigned-put',
              expiresInSeconds: 300,
            }),
            { status: 201 },
          );
        }
        if (
          url === 'https://s3.example.com/presigned-put' &&
          method === 'PUT'
        ) {
          return new Response(null, { status: 200 });
        }
        if (url.includes('/complete') && method === 'POST') {
          const id = url.split('/').slice(-2, -1)[0]!;
          const names = ['Offer_Letter_4.pdf', 'photo.jpg', 'badge.png'];
          const completed = {
            uploadId: id,
            category: 'offers',
            fileName: names[uploadedItems.length] ?? 'file.pdf',
            contentType: 'application/pdf',
            sizeBytes: 2048,
            status: 'COMPLETED',
            createdAt: '2027-01-10T10:00:00Z',
          };
          uploadedItems.unshift(completed);
          return new Response(JSON.stringify({ upload: completed }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ message: 'Unexpected' }), {
          status: 500,
        });
      });
    globalThis.fetch = fetchMock;

    const screen = await render(
      <MobileUploadsCard
        category="offers"
        title="Offer Letters (Private S3)"
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('No uploaded files yet.')).toBeTruthy();
    });

    // 1. PDF upload with normalization
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(
        screen.getByText('Uploaded Offer_Letter_4.pdf securely.'),
      ).toBeTruthy();
      expect(screen.getByText('Offer_Letter_4.pdf')).toBeTruthy();
    });

    // 2. JPG upload
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(screen.getByText('Uploaded photo.jpg securely.')).toBeTruthy();
    });

    // 3. PNG upload
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(screen.getByText('Uploaded badge.png securely.')).toBeTruthy();
    });
  });

  it('rejects unsupported types, >5 MB files, handles cancelled picker, and reports API/S3 errors', async () => {
    const pickerMock = jest.mocked(DocumentPicker.getDocumentAsync);
    pickerMock
      // 1. Cancelled
      .mockResolvedValueOnce({ canceled: true, assets: null })
      // 2. Unsupported type
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/bad.exe',
            name: 'bad.exe',
            mimeType: 'application/x-msdownload',
            size: 512,
            lastModified: 1700000000000,
          },
        ],
      })
      // 3. > 5 MB
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/huge.pdf',
            name: 'huge.pdf',
            mimeType: 'application/pdf',
            size: 6 * 1024 * 1024,
            lastModified: 1700000000000,
          },
        ],
      })
      // 4. Intent error
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/err.pdf',
            name: 'err.pdf',
            mimeType: 'application/pdf',
            size: 1024,
            lastModified: 1700000000000,
          },
        ],
      })
      // 5. S3 PUT failure
      .mockResolvedValueOnce({
        canceled: false,
        assets: [
          {
            uri: 'file:///cache/s3fail.pdf',
            name: 's3fail.pdf',
            mimeType: 'application/pdf',
            size: 1024,
            lastModified: 1700000000000,
          },
        ],
      });

    let intentCalls = 0;
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.startsWith('file:///cache/')) {
          return {
            ok: true,
            status: 200,
            blob: async () => new Blob(['pdf'], { type: 'application/pdf' }),
          } as Response;
        }
        if (url.endsWith('/v1/uploads/me') && method === 'GET') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (url.endsWith('/v1/uploads/intent') && method === 'POST') {
          intentCalls += 1;
          if (intentCalls === 1) {
            return new Response(
              JSON.stringify({
                code: 'VALIDATION_ERROR',
                message: 'Invalid upload intent',
              }),
              { status: 400 },
            );
          }
          return new Response(
            JSON.stringify({
              upload: {
                uploadId: 'upl_s3_fail',
                category: 'offers',
                fileName: 's3fail.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
                status: 'PENDING',
                createdAt: '2027-01-10T10:00:00Z',
              },
              presignedPutUrl: 'https://s3.example.com/fail-put',
              expiresInSeconds: 300,
            }),
            { status: 201 },
          );
        }
        if (url === 'https://s3.example.com/fail-put' && method === 'PUT') {
          return new Response('Forbidden', { status: 403 });
        }
        return new Response(JSON.stringify({ message: 'Unexpected' }), {
          status: 500,
        });
      });
    globalThis.fetch = fetchMock;

    const screen = await render(
      <MobileUploadsCard
        category="offers"
        title="Offer Letters (Private S3)"
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('No uploaded files yet.')).toBeTruthy();
    });

    // 1. Cancelled selection
    await fireEvent.press(screen.getByText('Upload File'));
    expect(intentCalls).toBe(0);

    // 2. Unsupported type
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(
        screen.getByText('Only PDF, JPG/JPEG, and PNG files are allowed.'),
      ).toBeTruthy();
    });
    expect(intentCalls).toBe(0);

    // 3. Oversized > 5 MB
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(
        screen.getByText('File size must be between 1 byte and 5 MB.'),
      ).toBeTruthy();
    });
    expect(intentCalls).toBe(0);

    // 4. Backend intent error
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(screen.getByText('Invalid upload intent')).toBeTruthy();
    });

    // 5. S3 PUT failure
    await fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(
        screen.getByText('Direct S3 upload failed (HTTP 403).'),
      ).toBeTruthy();
    });
  });

  it('prevents duplicate upload submissions while an upload is in progress', async () => {
    let resolveS3Put!: (val: Response) => void;
    const s3Promise = new Promise<Response>((resolve) => {
      resolveS3Put = resolve;
    });

    const pickerMock = jest.mocked(DocumentPicker.getDocumentAsync);
    pickerMock.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///cache/dup.pdf',
          name: 'dup.pdf',
          mimeType: 'application/pdf',
          size: 1024,
          lastModified: 1700000000000,
        },
      ],
    });

    const fetchMock = jest
      .fn<typeof fetch>()
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.startsWith('file:///cache/')) {
          return {
            ok: true,
            status: 200,
            blob: async () => new Blob(['pdf'], { type: 'application/pdf' }),
          } as Response;
        }
        if (url.endsWith('/v1/uploads/me') && method === 'GET') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (url.endsWith('/v1/uploads/intent') && method === 'POST') {
          return new Response(
            JSON.stringify({
              upload: {
                uploadId: 'upl_dup',
                category: 'offers',
                fileName: 'dup.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
                status: 'PENDING',
                createdAt: '2027-01-10T10:00:00Z',
              },
              presignedPutUrl: 'https://s3.example.com/slow-put',
              expiresInSeconds: 300,
            }),
            { status: 201 },
          );
        }
        if (url === 'https://s3.example.com/slow-put' && method === 'PUT') {
          return s3Promise;
        }
        if (url.endsWith('/v1/uploads/upl_dup/complete') && method === 'POST') {
          return new Response(
            JSON.stringify({
              upload: {
                uploadId: 'upl_dup',
                category: 'offers',
                fileName: 'dup.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
                status: 'COMPLETED',
                createdAt: '2027-01-10T10:00:00Z',
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ message: 'Unexpected' }), {
          status: 500,
        });
      });
    globalThis.fetch = fetchMock;

    const screen = await render(
      <MobileUploadsCard
        category="offers"
        title="Offer Letters (Private S3)"
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('No uploaded files yet.')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Upload File'));
    await waitFor(() => {
      expect(screen.getByText('Uploading...')).toBeTruthy();
    });

    // Second tap while uploading should not re-trigger DocumentPicker
    fireEvent.press(screen.getByText('Uploading...'));
    expect(pickerMock).toHaveBeenCalledTimes(1);

    resolveS3Put(new Response(null, { status: 200 }));
    await waitFor(() => {
      expect(screen.getByText('Uploaded dup.pdf securely.')).toBeTruthy();
    });
  });
});
