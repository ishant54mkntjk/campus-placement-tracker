import { NextResponse } from 'next/server';
import { forwardJsonToBackend } from '@/lib/bff/cookies';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const { status, data } = await forwardJsonToBackend(
      '/v1/auth/resend-confirmation',
      {
        method: 'POST',
        body,
      },
    );
    return NextResponse.json(data, { status });
  } catch {
    return NextResponse.json(
      { code: 'BFF_ERROR', message: 'Unable to resend verification code' },
      { status: 500 },
    );
  }
}
