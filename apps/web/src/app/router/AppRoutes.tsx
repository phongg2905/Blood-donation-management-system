import { lazy, Suspense, type ComponentType } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Spinner } from '@/components/ui/Spinner';
import { PermissionGuard } from '@/features/auth/guards/PermissionGuard';
import { ProtectedRoute } from '@/features/auth/guards/ProtectedRoute';
import { ForbiddenPage } from '@/features/auth/pages/ForbiddenPage';
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { NotFoundPage } from '@/features/auth/pages/NotFoundPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage';
import { AUTH_ROUTES } from '@/features/auth/routing';
import { RoleLayout } from '@/layouts/RoleLayout';

const route = <T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  name: K,
) => lazy(async () => ({ default: (await loader())[name] as ComponentType }));

const HomePage = route(() => import('../pages/HomePage'), 'HomePage');
const ProfilePage = route(() => import('@/features/profile/pages/ProfilePage'), 'ProfilePage');
const CampaignListPage = route(() => import('@/features/campaigns/CampaignPages'), 'CampaignListPage');
const CampaignDetailPage = route(() => import('@/features/campaigns/CampaignPages'), 'CampaignDetailPage');
const CampaignCreatePage = route(() => import('@/features/campaigns/CampaignPages'), 'CampaignCreatePage');
const CampaignEditPage = route(() => import('@/features/campaigns/CampaignPages'), 'CampaignEditPage');
const TimeSlotPage = route(() => import('@/features/campaigns/TimeSlotPage'), 'TimeSlotPage');
const CampaignStaffPage = route(() => import('@/features/campaigns/CampaignStaffPage'), 'CampaignStaffPage');
const DonorRegistrationPage = route(() => import('@/features/workflow/DonorRegistrationPage'), 'DonorRegistrationPage');
const CheckInPage = route(() => import('@/features/workflow/CheckInPage'), 'CheckInPage');
const ScreeningPage = route(() => import('@/features/workflow/ScreeningPage'), 'ScreeningPage');
const ScreeningQueuePage = route(() => import('@/features/workflow/ScreeningPage'), 'ScreeningQueuePage');
const BloodBagsPage = route(() => import('@/features/workflow/BloodBagPages'), 'BloodBagsPage');
const NewBloodBagPage = route(() => import('@/features/workflow/BloodBagPages'), 'NewBloodBagPage');
const CertificateDetailPage = route(() => import('@/features/workflow/DonorPages'), 'CertificateDetailPage');
const CertificatesPage = route(() => import('@/features/workflow/DonorPages'), 'CertificatesPage');
const DonorHistoryPage = route(() => import('@/features/workflow/DonorPages'), 'DonorHistoryPage');
const UsersPage = route(() => import('@/features/admin/UsersPage'), 'UsersPage');
const RolesPage = route(() => import('@/features/admin/RolesPage'), 'RolesPage');
const AuditLogsPage = route(() => import('@/features/admin/AuditLogsPage'), 'AuditLogsPage');
const SettingsPage = route(() => import('@/features/admin/SettingsPage'), 'SettingsPage');
const ReportsPage = route(() => import('@/features/admin/ReportsPage'), 'ReportsPage');
const BackupsPage = route(() => import('@/features/admin/BackupsPage'), 'BackupsPage');
const AdminOverviewPage = route(() => import('@/features/admin/AdminOverviewPage'), 'AdminOverviewPage');

/**
 * Route table.
 *
 * Kept separate from the `BrowserRouter` so tests can mount it inside a
 * `MemoryRouter` at any path.
 */
export function AppRoutes() {
  return (
    <Suspense fallback={
      <div role="status" aria-label="Đang tải trang…" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}>
        <Spinner />
      </div>
    }>
    <Routes>
      {/* Public */}
      <Route path={AUTH_ROUTES.login} element={<LoginPage />} />
      <Route path={AUTH_ROUTES.register} element={<RegisterPage />} />
      <Route
        path={AUTH_ROUTES.forgotPassword}
        element={<ForgotPasswordPage />}
      />
      <Route path={AUTH_ROUTES.resetPassword} element={<ResetPasswordPage />} />
      <Route path={AUTH_ROUTES.forbidden} element={<ForbiddenPage />} />

      {/*
        Authenticated area.
        Authentication (ProtectedRoute) and authorization (PermissionGuard) are
        deliberately separate layers.
      */}
      <Route element={<ProtectedRoute />}>
        <Route element={<RoleLayout />}>
          <Route path={AUTH_ROUTES.home} element={<HomePage />} />
          <Route
            element={<PermissionGuard requiredPermission="campaign.read" />}
          >
            <Route path="/campaigns" element={<CampaignListPage />} />
            <Route
              path="/campaigns/:campaignId"
              element={<CampaignDetailPage />}
            />
            <Route
              path="/campaigns/new"
              element={
                <PermissionGuard requiredPermission="campaign.create">
                  <CampaignCreatePage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/edit"
              element={
                <PermissionGuard requiredPermission="campaign.update">
                  <CampaignEditPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/timeslots"
              element={
                <PermissionGuard requiredPermission="timeslot.read">
                  <TimeSlotPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/staff"
              element={
                <PermissionGuard requiredPermission="campaign_staff.read">
                  <CampaignStaffPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/check-in"
              element={
                <PermissionGuard requiredPermission="registration.checkin">
                  <CheckInPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/screening"
              element={
                <PermissionGuard requiredPermission="screening.review">
                  <ScreeningQueuePage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/screening/:registrationId"
              element={
                <PermissionGuard requiredPermission="screening.review">
                  <ScreeningPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/blood-bags"
              element={
                <PermissionGuard requiredPermission="bloodbag.read">
                  <BloodBagsPage />
                </PermissionGuard>
              }
            />
            <Route
              path="/campaigns/:campaignId/blood-bags/new"
              element={
                <PermissionGuard requiredPermission="bloodbag.create">
                  <NewBloodBagPage />
                </PermissionGuard>
              }
            />
          </Route>
          <Route
            path="/profile"
            element={
              <PermissionGuard requiredPermission="auth.profile.read">
                <ProfilePage />
              </PermissionGuard>
            }
          />

          {/* Donor workflow: registration → history → certificates. */}
          <Route
            path="/donor/register"
            element={
              <PermissionGuard requiredPermission="registration.create">
                <DonorRegistrationPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/donor/history"
            element={
              <PermissionGuard requiredPermission="donation.read">
                <DonorHistoryPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/donor/certificates"
            element={
              <PermissionGuard requiredPermission="certificate.read">
                <CertificatesPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/donor/certificates/:certificateId"
            element={
              <PermissionGuard requiredPermission="certificate.read">
                <CertificateDetailPage />
              </PermissionGuard>
            }
          />

          {/* Clinic workflow: check-in → screening → blood bags. */}
          <Route
            path="/clinic/check-in"
            element={
              <PermissionGuard requiredPermission="registration.checkin">
                <CheckInPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/clinic/screening"
            element={
              <PermissionGuard requiredPermission="screening.review">
                <ScreeningQueuePage />
              </PermissionGuard>
            }
          />
          <Route
            path="/clinic/screening/:registrationId"
            element={
              <PermissionGuard requiredPermission="screening.review">
                <ScreeningPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/clinic/blood-bags"
            element={
              <PermissionGuard requiredPermission="bloodbag.read">
                <BloodBagsPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/clinic/blood-bags/new"
            element={
              <PermissionGuard requiredPermission="bloodbag.create">
                <NewBloodBagPage />
              </PermissionGuard>
            }
          />

          {/* Administration: accounts, roles & permissions, audit, settings, reports. */}
          <Route
            path="/admin"
            element={
              <PermissionGuard requiredPermission="user.manage">
                <AdminOverviewPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/users"
            element={
              <PermissionGuard requiredPermission="user.manage">
                <UsersPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/roles"
            element={
              <PermissionGuard requiredPermission="role.read">
                <RolesPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/audit-logs"
            element={
              <PermissionGuard requiredPermission="audit.read">
                <AuditLogsPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <PermissionGuard requiredPermission="setting.read">
                <SettingsPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/reports"
            element={
              <PermissionGuard requiredPermission="report.read">
                <ReportsPage />
              </PermissionGuard>
            }
          />
          <Route
            path="/admin/backups"
            element={
              <PermissionGuard requiredPermission="backup.read">
                <BackupsPage />
              </PermissionGuard>
            }
          />
        </Route>
      </Route>

      {/* Unknown route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}
