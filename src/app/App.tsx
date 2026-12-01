import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Gate, LoginPage, NewShopPage } from './pages/Entry';
import { ShopLayout } from './pages/Layout';
import { Placeholder } from './pages/Placeholder';
import { Funds } from './pages/money/Funds';
import { RequestDetail } from './pages/money/RequestDetail';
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
      { index: true, element: <Placeholder title="ภาพรวม" /> },
      { path: 'stock', element: <RoundList /> },
      { path: 'stock/:date', element: <Round /> },
      { path: 'money', element: <Requests /> },
      { path: 'money/requests/:id', element: <RequestDetail /> },
      { path: 'money/funds', element: <Funds /> },
      { path: 'settings', element: <Placeholder title="ตั้งค่า" /> },
      { path: '*', element: <Navigate to=".." replace /> },
    ],
  },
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
