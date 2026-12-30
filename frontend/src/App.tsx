import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { apiClient, setActiveApiMode, setUnauthorizedHandler } from "./api/client";
import { getAuthToken, signOutSession } from "./auth/cognito";
import { appConfig } from "./auth/config";
import { AppShell } from "./components/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { HandoverDetailPage } from "./pages/HandoverDetailPage";
import { HandoverFormPage } from "./pages/HandoverFormPage";
import { KnowledgeVaultPage } from "./pages/KnowledgeVaultPage";
import { PrivacyPage, TermsPage } from "./pages/LegalPages";
import { SignInPage } from "./pages/SignInPage";
import { SimulatorPage } from "./pages/SimulatorPage";
import { WorkspaceSetupPage } from "./pages/WorkspaceSetupPage";
import type {
  AppMode,
  SuccessionMember,
  WorkspaceMetadata,
} from "./types/api";

export function App() {
  const [mode, setMode] = useState<AppMode>(appConfig.mode);
  const [bedrockEnabled, setBedrockEnabled] = useState(false);
  const [user, setUser] = useState<(SuccessionMember & { userId: string }) | null>(
    null
  );
  const [members, setMembers] = useState<SuccessionMember[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceMetadata>({
    organisation_id: "aster-robotics-society",
    organisation_name: "Aster Robotics Society",
    domain: "society",
  });
  const [booting, setBooting] = useState(true);

  const loadSession = useCallback(async () => {
    let detectedMode: AppMode = import.meta.env.PROD ? "aws" : appConfig.mode;
    try {
      const health = await apiClient.health();
      detectedMode = import.meta.env.PROD ? "aws" : health.mode;
      setMode(detectedMode);
      setActiveApiMode(detectedMode);
      setBedrockEnabled(health.bedrockEnabled);
    } catch {
      // Keep configured VITE_APP_MODE when health is unreachable
    }

    const token = await getAuthToken(detectedMode).catch(() => null);
    if (!token) {
      setUser(null);
      setBooting(false);
      return;
    }

    try {
      const me = await apiClient.me();
      setUser(me.user);
      setMembers(me.members);
      if (me.workspace) setWorkspace(me.workspace);
      setMode(me.mode);
      setActiveApiMode(me.mode);
    } catch {
      await signOutSession(detectedMode).catch(() => undefined);
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  async function handleSignOut() {
    await signOutSession(mode);
    setUser(null);
  }

  if (booting) {
    return (
      <div className="signin-wrap">
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return <SignInPage mode={mode} onSignedIn={loadSession} />;
  }

  return (
    <BrowserRouter>
      <AppShell
        user={user}
        workspace={workspace}
        bedrockEnabled={bedrockEnabled}
        onSignOut={() => void handleSignOut()}
      >
        <Routes>
          <Route
            path="/"
            element={
              <DashboardPage
                key={workspace.organisation_id}
                currentUserDesignation={user.designation}
              />
            }
          />
          <Route
            path="/vault"
            element={
              <KnowledgeVaultPage
                key={workspace.organisation_id}
                members={members}
                currentUserDesignation={user.designation}
              />
            }
          />
          <Route
            path="/handovers/new"
            element={
              <HandoverFormPage
                key={`${workspace.organisation_id}-new`}
                currentUserId={user.userId}
                members={members}
              />
            }
          />
          <Route
            path="/handovers/:handoverId/edit"
            element={
              <HandoverFormPage
                currentUserId={user.userId}
                members={members}
              />
            }
          />
          <Route
            path="/handovers/:handoverId"
            element={
              <HandoverDetailPage
                currentUserId={user.userId}
                currentUserDesignation={user.designation}
                members={members}
              />
            }
          />
          <Route
            path="/simulator"
            element={<SimulatorPage key={workspace.organisation_id} />}
          />
          <Route
            path="/setup"
            element={
              <WorkspaceSetupPage
                currentUser={user}
                workspace={workspace}
                onWorkspaceMutated={loadSession}
              />
            }
          />
          <Route path="/terms" element={<TermsPage />} />
          <Route
            path="/privacy"
            element={<PrivacyPage onErased={handleSignOut} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}

export default App;
