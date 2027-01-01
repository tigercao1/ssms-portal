import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import {
  HomeRedirect,
  NotWhileViewingAs,
  RequireAdmin,
  RequireAuth,
  RequireEmailVerified,
  RequireOwnInstructorRecord,
} from './guards';
import { AppShell } from '@/app/shell/AppShell';
import { RouteErrorPage } from '@/app/shell/RouteErrorPage';
import { ProfileViewPage } from '@/features/instructor/ProfileViewPage';
import { EditProfilePage } from '@/features/instructor/EditProfilePage';
import { SettingsPage } from '@/features/instructor/SettingsPage';
import { AffiliatedOnly } from '@/features/instructor/AffiliatedOnly';
import { OnboardingPage } from '@/features/documents/onboarding/OnboardingPage';
import { OnboardingDocumentPage } from '@/features/documents/onboarding/OnboardingDocumentPage';
import { LessonsPayPage } from '@/features/lessons/LessonsPayPage';
import { InsurancePage } from '@/features/insurance/InsurancePage';
import { AdminDashboard } from '@/features/admin/AdminDashboard';
import { AdminListPage } from '@/features/admin/AdminListPage';
import { AdminDetailPage } from '@/features/admin/AdminDetailPage';
import { ReferenceManagerPage } from '@/features/admin/ReferenceManagerPage';
import { ShopifySyncPage } from '@/features/admin/ShopifySyncPage';
import { PagesListPage } from '@/features/admin/PagesListPage';
import { PageEditorPage } from '@/features/admin/PageEditorPage';
import { LessonTypesPage } from '@/features/admin/LessonTypesPage';
import { CustomersPage } from '@/features/admin/CustomersPage';
import { ClassesPage } from '@/features/admin/ClassesPage';
import { BookLessonPage } from '@/features/admin/booking/BookLessonPage';
import { GoogleSettingsPage } from '@/features/admin/GoogleSettingsPage';
import { ApiTokensPage } from '@/features/admin/apiTokens/ApiTokensPage';
import { BugReportsPage } from '@/features/bugReports/BugReportsPage';
import { PayrollPage } from '@/features/admin/payroll/PayrollPage';
import { AdminInsurancePage } from '@/features/admin/insurance/AdminInsurancePage';
import { ImportHistoryPage } from '@/features/admin/import/ImportHistoryPage';
import { DocumentsListPage } from '@/features/documents/admin/DocumentsListPage';
import { FieldEditorPage } from '@/features/documents/admin/editor/FieldEditorPage';
import { SignedCopiesPage } from '@/features/documents/admin/signed/SignedCopiesPage';
import { DocumentReviewPage } from '@/features/documents/admin/review/DocumentReviewPage';
import { SignaturesPage } from '@/features/documents/lookups/SignaturesPage';
import { MyStudentsPage } from '@/features/documents/lookups/MyStudentsPage';
import { FormsListPage } from '@/features/documents/forms/FormsListPage';
import { FormEditorPage } from '@/features/documents/forms/FormEditorPage';
import { LoginPage } from '@/auth/LoginPage';
import { SignUpPage } from '@/auth/SignUpPage';
import { VerifyEmailPage } from '@/auth/VerifyEmailPage';
import { RequestResetPage } from '@/auth/RequestResetPage';
import { UpdatePasswordPage } from '@/auth/UpdatePasswordPage';
import { ActivatePage } from '@/auth/ActivatePage';
import { ActivatePasswordPage } from '@/auth/ActivatePasswordPage';
import { AuthCallbackPage } from '@/auth/AuthCallbackPage';

/**
 * Route tree (W1.4) — mirrors PORTAL_UI_PLAN.md §4. Auth routes are standalone;
 * everything else renders inside <AppShell> behind the auth/email/role guards.
 * Feature screens are still placeholders (Wave 2), tagged with their task id.
 */
export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/signup', element: <SignUpPage /> },
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '/reset-password', element: <RequestResetPage /> },
      { path: '/update-password', element: <UpdatePasswordPage /> },
      { path: '/activate', element: <ActivatePage /> },
      {
        path: '/activate/password',
        element: (
          <RequireAuth>
            <ActivatePasswordPage />
          </RequireAuth>
        ),
      },
      { path: '/auth/callback', element: <AuthCallbackPage /> },

      {
        element: (
          <RequireAuth>
            <RequireEmailVerified>
              <AppShell />
            </RequireEmailVerified>
          </RequireAuth>
        ),
        children: [
          {
            errorElement: <RouteErrorPage inShell />,
            children: [
              { path: '/', element: <HomeRedirect /> },

              // Instructor
              {
                element: (
                  <RequireOwnInstructorRecord>
                    <Outlet />
                  </RequireOwnInstructorRecord>
                ),
                children: [
                  { path: '/profile', element: <ProfileViewPage /> },
                  {
                    path: '/profile/edit',
                    element: (
                      <NotWhileViewingAs to="/profile">
                        <EditProfilePage />
                      </NotWhileViewingAs>
                    ),
                  },
                  { path: '/onboarding', element: <OnboardingPage /> },
                  {
                    path: '/onboarding/:assignmentId',
                    element: <OnboardingDocumentPage />,
                  },
                  { path: '/insurance', element: <InsurancePage /> },
                  {
                    path: '/insurance/new',
                    element: (
                      <NotWhileViewingAs to="/insurance">
                        <InsurancePage />
                      </NotWhileViewingAs>
                    ),
                  },
                  {
                    path: '/insurance/new/review',
                    element: (
                      <NotWhileViewingAs to="/insurance">
                        <InsurancePage />
                      </NotWhileViewingAs>
                    ),
                  },
                  {
                    path: '/lessons',
                    element: (
                      <AffiliatedOnly>
                        <LessonsPayPage />
                      </AffiliatedOnly>
                    ),
                  },
                  { path: '/students', element: <MyStudentsPage /> },
                  { path: '/settings', element: <SettingsPage /> },
                ],
              },

              // Admin (role-gated)
              {
                path: '/admin',
                element: (
                  <RequireAdmin>
                    <AdminDashboard />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/instructors',
                element: (
                  <RequireAdmin>
                    <AdminListPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/instructors/:id',
                element: (
                  <RequireAdmin>
                    <AdminDetailPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/reference',
                element: (
                  <RequireAdmin>
                    <ReferenceManagerPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/lesson-types',
                element: (
                  <RequireAdmin>
                    <LessonTypesPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/customers',
                element: (
                  <RequireAdmin>
                    <CustomersPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/booking',
                element: (
                  <RequireAdmin>
                    <BookLessonPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/classes',
                element: (
                  <RequireAdmin>
                    <ClassesPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/payroll',
                element: (
                  <RequireAdmin>
                    <PayrollPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/insurance',
                element: (
                  <RequireAdmin>
                    <AdminInsurancePage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/calendar-matching',
                element: <Navigate to="/admin/instructors" replace />,
              },
              {
                path: '/admin/import-history',
                element: (
                  <RequireAdmin>
                    <ImportHistoryPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/pages',
                element: (
                  <RequireAdmin>
                    <PagesListPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/pages/:id',
                element: (
                  <RequireAdmin>
                    <PageEditorPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/documents',
                element: (
                  <RequireAdmin>
                    <DocumentsListPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/signatures',
                element: (
                  <RequireAdmin>
                    <SignaturesPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/signing-forms',
                element: (
                  <RequireAdmin>
                    <FormsListPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/signing-forms/:id',
                element: (
                  <RequireAdmin>
                    <FormEditorPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/document-review',
                element: (
                  <RequireAdmin>
                    <DocumentReviewPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/documents/:id/edit',
                element: (
                  <RequireAdmin>
                    <FieldEditorPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/documents/:id/signed',
                element: (
                  <RequireAdmin>
                    <SignedCopiesPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/shopify-sync',
                element: (
                  <RequireAdmin>
                    <ShopifySyncPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/settings/google',
                element: (
                  <RequireAdmin>
                    <GoogleSettingsPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/settings/api-tokens',
                element: (
                  <RequireAdmin>
                    <ApiTokensPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/bug-reports',
                element: (
                  <RequireAdmin>
                    <BugReportsPage />
                  </RequireAdmin>
                ),
              },
              {
                path: '/admin/bug-reports/:id',
                element: (
                  <RequireAdmin>
                    <BugReportsPage />
                  </RequireAdmin>
                ),
              },
            ],
          },
        ],
      },

      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
