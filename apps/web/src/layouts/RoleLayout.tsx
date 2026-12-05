import type { ReactNode } from 'react';
import { lazy, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { resolveLayoutKind } from '@/features/auth/routing';
import { AdminLayout } from './AdminLayout';
import { DonorLayout } from './DonorLayout';
import { StaffLayout } from './StaffLayout';

const AdminOverviewPage = lazy(() =>
  import('@/features/admin/AdminOverviewPage').then((module) => ({ default: module.AdminOverviewPage })),
);
const pageFallback = (
  <div role="status" aria-label="Đang tải trang…" style={{ display: 'grid', placeItems: 'center', minHeight: '40vh' }}>
    <Spinner />
  </div>
);

export interface RoleLayoutProps {
  children?: ReactNode;
}

/**
 * Chooses the shell for the signed-in user.
 *
 * This is the single place the actor → layout mapping lives:
 * DONOR → donor shell, DONATION_STAFF/COORDINATOR → staff shell,
 * SYSTEM_ADMIN → admin shell. It runs *inside* `ProtectedRoute`,
 * so `currentUser` is always present here.
 */
export function RoleLayout({ children }: RoleLayoutProps) {
  const { currentUser } = useAuth();
  const location = useLocation();
  const content = children ?? <Outlet />;
  const kind = resolveLayoutKind(currentUser?.roles ?? []);

  if (kind === 'admin') {
    const adminContent =
      location.pathname === '/' || location.pathname === '/admin'
        ? <AdminOverviewPage />
        : content;
    return (
      <AdminLayout>
        <Suspense fallback={pageFallback}>{adminContent}</Suspense>
      </AdminLayout>
    );
  }
  if (kind === 'staff') {
    return (
      <StaffLayout>
        <Suspense fallback={pageFallback}>{content}</Suspense>
      </StaffLayout>
    );
  }
  return (
    <DonorLayout>
      <Suspense fallback={pageFallback}>{content}</Suspense>
    </DonorLayout>
  );
}
