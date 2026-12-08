import { Routes, Route, Navigate } from 'react-router-dom';
import { LoginPage } from '@common/pages/LoginPage';
import { SignupPage } from '@common/pages/SignupPage';
import { useAuthStore } from '@common/stores/authStore';
import { buildRoutes } from './routes';

function RequireAuth({ children }: { children: React.ReactElement }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) {
    window.location.href = '/build/login?redirect=' + encodeURIComponent(window.location.pathname);
    return null;
  }
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage signupUrl="/build/signup" defaultRedirect="/build/runs" />} />
      <Route path="/signup" element={<SignupPage loginUrl="/build/login" />} />
      <Route path="/runs" element={<RequireAuth>{buildRoutes.runs}</RequireAuth>} />
      <Route path="/deps" element={<RequireAuth>{buildRoutes.deps}</RequireAuth>} />
      <Route path="/sync" element={<RequireAuth>{buildRoutes.sync}</RequireAuth>} />
      <Route path="*" element={<Navigate to="/runs" replace />} />
    </Routes>
  );
}
