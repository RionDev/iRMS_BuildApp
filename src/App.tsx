import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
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

/** 예전 의존 관계 화면 주소 — 연쇄 빌드 화면으로 합쳤다. 고른 프로젝트(?project)는 그대로 넘긴다 */
function ToRuns() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/runs', search }} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage signupUrl="/build/signup" defaultRedirect="/build/runs" />} />
      <Route path="/signup" element={<SignupPage loginUrl="/build/login" />} />
      <Route path="/runs" element={<RequireAuth>{buildRoutes.runs}</RequireAuth>} />
      <Route path="/deps" element={<ToRuns />} />
      <Route path="/sync" element={<RequireAuth>{buildRoutes.sync}</RequireAuth>} />
      <Route path="*" element={<Navigate to="/runs" replace />} />
    </Routes>
  );
}
