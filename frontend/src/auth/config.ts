import type { AppMode } from "../types/api";

export const appConfig = {
  mode: (import.meta.env.VITE_APP_MODE === "aws" ? "aws" : "local") as AppMode,
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, ""),
  cognitoUserPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || "",
  cognitoClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || "",
  awsRegion: import.meta.env.VITE_AWS_REGION || "us-east-1",
};
