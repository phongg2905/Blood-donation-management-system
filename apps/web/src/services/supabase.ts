import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { apiPost } from './api';

const MAX_CERTIFICATE_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const SUPABASE_BUCKET =
  import.meta.env.VITE_SUPABASE_BUCKET_CERTIFICATES || 'donor-certificates';

/**
 * Checks if real Supabase Cloud Storage credentials have been supplied.
 */
export const isSupabaseConfigured = (): boolean => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      typeof supabaseUrl === 'string' &&
      supabaseUrl.startsWith('https://') &&
      !supabaseUrl.includes('your-project'),
  );
};

let supabaseInstance: SupabaseClient | null = null;

export const getSupabaseClient = (): SupabaseClient | null => {
  if (!isSupabaseConfigured()) return null;
  if (!supabaseInstance) {
    supabaseInstance = createClient(
      import.meta.env.VITE_SUPABASE_URL,
      import.meta.env.VITE_SUPABASE_ANON_KEY,
    );
  }
  return supabaseInstance;
};

export interface UploadResult {
  publicUrl: string;
  storagePath: string;
  isLocalFallback?: boolean;
}

function resolveImageMimeType(file: File): string | null {
  const normalized = file.type.toLowerCase();
  if (normalized === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(normalized)) return normalized;
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a physical paper certificate photo through the authenticated backend API
 * (which writes to Supabase Storage using the server-side service role key).
 * Falls back to a local Data URL in mock mode or when Supabase is unconfigured.
 */
export async function uploadCertificatePhoto(
  file: File,
  donorId: string,
): Promise<UploadResult> {
  if (file.size > MAX_CERTIFICATE_PHOTO_BYTES) {
    throw new Error('Ảnh giấy chứng nhận vượt quá giới hạn 5 MB.');
  }

  const useMock = import.meta.env.VITE_USE_MOCK_WORKFLOW === 'true';
  if (useMock || !isSupabaseConfigured()) {
    const base64Url = await readFileAsDataUrl(file);
    return {
      publicUrl: base64Url,
      storagePath: `local-session/${donorId}/${file.name}`,
      isLocalFallback: true,
    };
  }

  const contentType = resolveImageMimeType(file);
  if (!contentType) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.');
  }

  const dataBase64 = await readFileAsDataUrl(file);
  const response = await apiPost<UploadResult>(
    '/certificates/upload-photo',
    {
      fileName: file.name,
      contentType,
      dataBase64,
    },
    { timeoutMs: 30_000 },
  );

  return {
    publicUrl: response.data.publicUrl,
    storagePath: response.data.storagePath,
    isLocalFallback: false,
  };
}
