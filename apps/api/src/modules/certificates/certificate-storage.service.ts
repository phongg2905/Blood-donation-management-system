import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ERROR_CODES } from '@blood/shared-types';
import { AppError } from '../../common/errors/app.error';
import { parseDomain } from '../../common/helpers/domain-validation';
import { env } from '../../config/env';

export const MAX_CERTIFICATE_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_READ_EXPIRES_SECONDS = 60 * 60 * 24 * 365 * 5;

const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': {
    ext: 'jpg',
    matches: (buf: Buffer) =>
      buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  'image/png': {
    ext: 'png',
    matches: (buf: Buffer) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47,
  },
  'image/webp': {
    ext: 'webp',
    matches: (buf: Buffer) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
} as const;

const uploadPhotoSchema = z.object({
  fileName: z.string().trim().min(1).max(200).optional(),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  dataBase64: z.string().trim().min(1),
});

export interface CertificateUploadDeps {
  fetchFn?: typeof fetch;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  bucket?: string;
}

export interface CertificatePhotoUploadResult {
  publicUrl: string;
  storagePath: string;
}

function decodeImageBase64(
  raw: string,
  contentType: keyof typeof ALLOWED_IMAGE_TYPES,
): Buffer {
  const cleaned = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
    throw AppError.badRequest(
      ERROR_CODES.VALIDATION_ERROR,
      'Dữ liệu ảnh base64 không hợp lệ.',
    );
  }

  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_CERTIFICATE_PHOTO_BYTES) {
    throw AppError.badRequest(
      ERROR_CODES.VALIDATION_ERROR,
      'Ảnh giấy chứng nhận phải nhỏ hơn hoặc bằng 5 MB.',
    );
  }

  if (!ALLOWED_IMAGE_TYPES[contentType].matches(buffer)) {
    throw AppError.badRequest(
      ERROR_CODES.VALIDATION_ERROR,
      'Nội dung tệp không khớp định dạng ảnh JPG, PNG hoặc WebP.',
    );
  }

  return buffer;
}

async function resolveReadableUrl(
  fetchFn: typeof fetch,
  supabaseUrl: string,
  serviceRoleKey: string,
  bucket: string,
  filePath: string,
): Promise<string> {
  const encodedBucket = encodeURIComponent(bucket);
  const publicUrl = `${supabaseUrl}/storage/v1/object/public/${encodedBucket}/${filePath}`;
  const headRes = await fetchFn(publicUrl, { method: 'HEAD' });
  if (headRes.ok) return publicUrl;

  const signRes = await fetchFn(
    `${supabaseUrl}/storage/v1/object/sign/${encodedBucket}/${filePath}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: SIGNED_READ_EXPIRES_SECONDS }),
    },
  );
  if (!signRes.ok) return publicUrl;

  const signedBody = (await signRes.json().catch(() => null)) as {
    signedURL?: string;
    signedUrl?: string;
  } | null;
  const suffix = signedBody?.signedURL ?? signedBody?.signedUrl;
  if (!suffix) return publicUrl;
  if (suffix.startsWith('http://') || suffix.startsWith('https://')) {
    return suffix;
  }
  const normalizedSuffix = suffix.startsWith('/storage/v1')
    ? suffix
    : `/storage/v1${suffix.startsWith('/') ? '' : '/'}${suffix}`;
  return `${supabaseUrl}${normalizedSuffix}`;
}

export async function uploadCertificatePhotoToStorage(
  input: unknown,
  actorId: string,
  deps: CertificateUploadDeps = {},
): Promise<CertificatePhotoUploadResult> {
  const parsed = parseDomain(uploadPhotoSchema, input);
  const buffer = decodeImageBase64(parsed.dataBase64, parsed.contentType);

  const supabaseUrl = (
    deps.supabaseUrl ??
    env.SUPABASE_URL ??
    env.VITE_SUPABASE_URL ??
    ''
  ).replace(/\/$/, '');
  const serviceRoleKey =
    deps.serviceRoleKey ?? env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const bucket =
    deps.bucket ??
    env.SUPABASE_BUCKET_CERTIFICATES ??
    env.VITE_SUPABASE_BUCKET_CERTIFICATES ??
    'donor-certificates';

  if (
    !supabaseUrl ||
    !supabaseUrl.startsWith('https://') ||
    supabaseUrl.includes('your-project') ||
    !serviceRoleKey
  ) {
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      503,
      'Máy chủ chưa cấu hình SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY để tải ảnh lên Supabase Storage.',
    );
  }

  const ext = ALLOWED_IMAGE_TYPES[parsed.contentType].ext;
  const safeActor = actorId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeActor) throw AppError.unauthorized();

  const filePath = `${safeActor}/${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;
  const fetchFn = deps.fetchFn ?? fetch;
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${filePath}`;

  const uploadRes = await fetchFn(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': parsed.contentType,
      'x-upsert': 'true',
      'cache-control': '3600',
    },
    body: new Uint8Array(buffer),
  });

  if (!uploadRes.ok) {
    const errPayload = (await uploadRes.json().catch(() => null)) as {
      message?: string;
      error?: string;
    } | null;
    const reason =
      errPayload?.message ?? errPayload?.error ?? `HTTP ${uploadRes.status}`;
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      502,
      `Không thể lưu ảnh lên Supabase Storage: ${reason}`,
    );
  }

  const publicUrl = await resolveReadableUrl(
    fetchFn,
    supabaseUrl,
    serviceRoleKey,
    bucket,
    filePath,
  );

  return { publicUrl, storagePath: filePath };
}
