import { Amplify } from "aws-amplify";
import {
  fetchAuthSession,
  signIn,
  signOut,
} from "aws-amplify/auth";
import { appConfig } from "./config";

const LOCAL_TOKEN_KEY = "continuityos.local.token";

let amplifyConfigured = false;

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
  return localStorage.getItem(LOCAL_TOKEN_KEY);
}

export function setLocalToken(token: string | null): void {
  if (token) {
    localStorage.setItem(LOCAL_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(LOCAL_TOKEN_KEY);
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
  ensureAmplifyConfigured();
  const session = await fetchAuthSession();
  return session.tokens?.accessToken?.toString() ?? null;
}

export async function signOutSession(modeOverride?: "local" | "aws"): Promise<void> {
  const mode = modeOverride ?? appConfig.mode;
  if (mode === "local") {
    setLocalToken(null);
    return;
  }
  ensureAmplifyConfigured();
  await signOut();
}
