import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Gate, LoginPage, NewShopPage } from './pages/Entry';
import { ShopLayout } from './pages/Layout';
import { Overview } from './pages/overview/Overview';
import { Settings } from './pages/settings/Settings';
import { Funds } from './pages/money/Funds';
import { Requests } from './pages/money/Requests';
import { Round } from './pages/stock/Round';
import { RoundList } from './pages/stock/RoundList';
import { BackendProvider, ToastProvider } from './state';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, retry: 1 } },
});

const router = createBrowserRouter([
  { path: '/', element: <Gate /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/new-shop', element: <NewShopPage /> },
  {
    path: '/s/:shopId',
    element: <ShopLayout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'stock', element: <RoundList /> },
      { path: 'stock/:date', element: <Round /> },
      { path: 'money', element: <Requests /> },
      { path: 'money/requests/:id', element: <Requests /> },
      { path: 'money/funds', element: <Funds /> },
      { path: 'settings', element: <Settings /> },
      { path: '*', element: <Navigate to=".." replace /> },
    ],
  },
  // dev-only primitives showcase; the lazy import is dropped from production builds
  ...(import.meta.env.DEV
    ? [
        { path: '/dev/ui', lazy: async () => ({ Component: (await import('./pages/dev/UiKit')).UiKit }) },
        { path: '/dev/ocr', lazy: async () => ({ Component: (await import('./pages/dev/OcrTest')).OcrTest }) },
      ]
    : []),
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BackendProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </BackendProvider>
    </QueryClientProvider>
  );
}
