import { RouterProvider } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/query';
import { router } from '@/app/router';
import { I18nProvider } from '@/i18n/core/I18nProvider';
import { SessionProvider } from '@/auth/SessionProvider';
import { ViewAsProvider, type ViewAsNavigate } from '@/auth/ViewAsProvider';

const navigate: ViewAsNavigate = (to, state) =>
  void router.navigate(to, { state });

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ViewAsProvider navigate={navigate}>
          <SessionProvider>
            <RouterProvider router={router} />
          </SessionProvider>
        </ViewAsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
