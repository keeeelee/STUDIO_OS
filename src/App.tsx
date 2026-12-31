import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import AppShell from '@/components/AppShell';
import { Spinner } from '@/components/States';
import AuthPage from '@/pages/AuthPage';
import DashboardPage from '@/pages/DashboardPage';
import IpLibraryPage from '@/pages/IpLibraryPage';
import CharactersPage from '@/pages/CharactersPage';
import PromptsPage from '@/pages/PromptsPage';
import ProjectsPage from '@/pages/ProjectsPage';
import TrendsPage from '@/pages/TrendsPage';
import InsightsPage from '@/pages/InsightsPage';
import SettingsPage from '@/pages/SettingsPage';
import ScriptWorkspacePage from '@/pages/ScriptWorkspacePage';
import MediaLibraryPage from '@/pages/MediaLibraryPage';
import AIGenerationPage from '@/pages/AIGenerationPage';
import { UnsavedChangesProvider } from '@/context/UnsavedChangesContext';
function AppRoutes() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-ink-950">
        <Spinner />
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/signin" element={<AuthPage mode="signin" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="*" element={<Navigate to="/signin" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell key={session.user.id} />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/ips" element={<IpLibraryPage />} />
        <Route path="/characters" element={<CharactersPage />} />
        <Route path="/prompts" element={<PromptsPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<ScriptWorkspacePage />} />
        <Route path="/media" element={<MediaLibraryPage />} />
<Route path="/ai-generation" element={<AIGenerationPage />} />
        <Route path="/trends" element={<TrendsPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}


export default function App() {
  return (
    <AuthProvider>
      <UnsavedChangesProvider>
        <AppRoutes />
      </UnsavedChangesProvider>
    </AuthProvider>
  );
}

