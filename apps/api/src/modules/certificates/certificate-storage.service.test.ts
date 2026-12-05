import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_CERTIFICATE_PHOTO_BYTES,
  uploadCertificatePhotoToStorage,
} from './certificate-storage.service';

const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]).toString('base64');

test('rejects spoofed image bytes or unsupported mime types', async () => {
  await assert.rejects(
    uploadCertificatePhotoToStorage(
      {
        contentType: 'image/jpeg',
        dataBase64: Buffer.from('not-a-real-jpeg').toString('base64'),
      },
      'donor-1',
      {
        supabaseUrl: 'https://demo.supabase.co',
        serviceRoleKey: 'service-role-secret',
      },
    ),
    { statusCode: 400 },
  );
});

test('rejects images larger than 5 MB', async () => {
  const oversized = Buffer.alloc(MAX_CERTIFICATE_PHOTO_BYTES + 1, 0xff);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;

  await assert.rejects(
    uploadCertificatePhotoToStorage(
      {
        contentType: 'image/jpeg',
        dataBase64: oversized.toString('base64'),
      },
      'donor-1',
      {
        supabaseUrl: 'https://demo.supabase.co',
        serviceRoleKey: 'service-role-secret',
      },
    ),
    { statusCode: 400 },
  );
});

test('fails with 503 when server service role key is missing', async () => {
  await assert.rejects(
    uploadCertificatePhotoToStorage(
      {
        contentType: 'image/png',
        dataBase64: VALID_PNG_BASE64,
      },
      'donor-1',
      {
        supabaseUrl: 'https://demo.supabase.co',
        serviceRoleKey: '',
      },
    ),
    { statusCode: 503 },
  );
});

test('uploads image with service role key and returns publicUrl when bucket is public', async () => {
  const calls: Array<{ url: string; method?: string; auth?: string }> = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method,
      auth: headers.Authorization,
    });
    if (init?.method === 'POST') {
      return new Response(JSON.stringify({ Key: 'donor-certificates/ok.png' }), {
        status: 200,
      });
    }
    return new Response(null, { status: 200 });
  };

  const result = await uploadCertificatePhotoToStorage(
    {
      fileName: 'cert.png',
      contentType: 'image/png',
      dataBase64: `data:image/png;base64,${VALID_PNG_BASE64}`,
    },
    'user-123',
    {
      fetchFn: fetchMock,
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: 'service-role-secret',
      bucket: 'donor-certificates',
    },
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.method, 'POST');
  assert.equal(calls[0]?.auth, 'Bearer service-role-secret');
  assert.ok(result.storagePath.startsWith('user-123/'));
  assert.ok(result.storagePath.endsWith('.png'));
  assert.equal(
    result.publicUrl,
    `https://demo.supabase.co/storage/v1/object/public/donor-certificates/${result.storagePath}`,
  );
});

test('falls back to signed URL when bucket is private', async () => {
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    if (init?.method === 'HEAD') {
      return new Response(null, { status: 400 });
    }
    if (url.includes('/object/sign/')) {
      return new Response(
        JSON.stringify({
          signedURL:
            '/object/sign/donor-certificates/user-123/file.png?token=abc',
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ Key: 'ok' }), { status: 200 });
  };

  const result = await uploadCertificatePhotoToStorage(
    {
      contentType: 'image/png',
      dataBase64: VALID_PNG_BASE64,
    },
    'user-123',
    {
      fetchFn: fetchMock,
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: 'service-role-secret',
      bucket: 'donor-certificates',
    },
  );

  assert.equal(
    result.publicUrl,
    'https://demo.supabase.co/storage/v1/object/sign/donor-certificates/user-123/file.png?token=abc',
  );
});
