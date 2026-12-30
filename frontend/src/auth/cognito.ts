import { Amplify } from "aws-amplify";
import {
  confirmResetPassword,
  fetchAuthSession,
  resetPassword,
  signIn,
  signOut,
} from "aws-amplify/auth";
import { appConfig } from "./config";

const LOCAL_TOKEN_KEY = "continuityos.local.token";

let amplifyConfigured = false;

function purgeLegacyLocalStorageToken(): void {
  try {
    localStorage.removeItem(LOCAL_TOKEN_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

function ensureAmplifyConfigured() {
  if (amplifyConfigured) return;
  if (!appConfig.cognitoUserPoolId || !appConfig.cognitoClientId) {
    throw new Error(
      "AWS Cognito User Pool ID and Client ID are required in AWS mode."
    );
  }
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: appConfig.cognitoUserPoolId,
        userPoolClientId: appConfig.cognitoClientId,
      },
    },
  });
  amplifyConfigured = true;
}

export function getLocalToken(): string | null {
  purgeLegacyLocalStorageToken();
  if (appConfig.mode === "aws") {
    try {
      sessionStorage.removeItem(LOCAL_TOKEN_KEY);
    } catch {
      // Ignore
    }
    return null;
  }
  return sessionStorage.getItem(LOCAL_TOKEN_KEY);
}

export function setLocalToken(token: string | null): void {
  purgeLegacyLocalStorageToken();
  if (appConfig.mode === "aws") {
    try {
      sessionStorage.removeItem(LOCAL_TOKEN_KEY);
    } catch {
      // Ignore
    }
    return;
  }
  if (token) {
    sessionStorage.setItem(LOCAL_TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(LOCAL_TOKEN_KEY);
  }
}

export async function signInCognitoSrp(
  email: string,
  password: string
): Promise<void> {
  ensureAmplifyConfigured();
  const res = await signIn({
    username: email.trim(),
    password,
    options: { authFlowType: "USER_SRP_AUTH" },
  });
  if (!res.isSignedIn) {
    throw new Error(
      `Additional Cognito challenge required (${res.nextStep.signInStep}).`
    );
  }
}

export async function getAuthToken(modeOverride?: "local" | "aws"): Promise<string | null> {
  const mode = modeOverride ?? appConfig.mode;
  if (mode === "local") {
    return getLocalToken();
  }
  setLocalToken(null);
  ensureAmplifyConfigured();
  const session = await fetchAuthSession();
  return session.tokens?.accessToken?.toString() ?? null;
}

export async function signOutSession(modeOverride?: "local" | "aws"): Promise<void> {
  setLocalToken(null);
  const mode = modeOverride ?? appConfig.mode;
  if (mode === "local") {
    return;
  }
  ensureAmplifyConfigured();
  await signOut();
}

export async function requestCognitoPasswordReset(email: string): Promise<void> {
  ensureAmplifyConfigured();
  await resetPassword({ username: email.trim() });
}

export async function confirmCognitoPasswordReset(
  email: string,
  confirmationCode: string,
  newPassword: string
): Promise<void> {
  ensureAmplifyConfigured();
  await confirmResetPassword({
    username: email.trim(),
    confirmationCode: confirmationCode.trim(),
    newPassword,
  });
}
