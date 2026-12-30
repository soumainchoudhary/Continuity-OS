import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { ContinuityDataStore } from "../repositories/store";
import {
  HttpError,
  type AppMode,
  type AuthenticatedUser,
  type SuccessionMember,
} from "../types/domain";

const EPHEMERAL_LOCAL_SECRET = randomBytes(32).toString("hex");

interface LocalTokenPayload {
  userId: string;
  organisationId: string;
  exp: number;
}

export class AuthService {
  private readonly cognitoVerifier: ReturnType<
    typeof CognitoJwtVerifier.create
  > | null;

  constructor(
    private readonly mode: AppMode,
    private readonly store: ContinuityDataStore,
    private readonly localSecret: string = process.env.LOCAL_AUTH_SECRET ||
      EPHEMERAL_LOCAL_SECRET,
    cognitoUserPoolId: string | undefined = process.env.COGNITO_USER_POOL_ID,
    cognitoClientId: string | undefined = process.env.COGNITO_CLIENT_ID
  ) {
    if (this.mode === "aws" && cognitoUserPoolId && cognitoClientId) {
      this.cognitoVerifier = CognitoJwtVerifier.create({
        userPoolId: cognitoUserPoolId,
        tokenUse: null,
        clientId: cognitoClientId,
      });
    } else {
      this.cognitoVerifier = null;
    }
  }

  signLocalToken(member: SuccessionMember): string {
    if (this.mode !== "local") {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Local login is disabled in AWS production mode."
      );
    }
    const payload: LocalTokenPayload = {
      userId: member.member_id,
      organisationId: member.organisation_id,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = createHmac("sha256", this.localSecret)
      .update(encoded)
      .digest("base64url");
    return `local.${encoded}.${sig}`;
  }

  async authenticateBearer(
    authorizationHeader: string | undefined,
    gatewayClaims?: Record<string, unknown>
  ): Promise<AuthenticatedUser> {
    if (this.mode === "aws" && gatewayClaims?.sub) {
      return {
        userId: String(gatewayClaims.sub),
        email:
          typeof gatewayClaims.email === "string"
            ? gatewayClaims.email
            : undefined,
        displayName:
          typeof gatewayClaims.name === "string"
            ? gatewayClaims.name
            : undefined,
      };
    }

    if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) {
      throw new HttpError(
        401,
        "UNAUTHORIZED",
        "Missing or invalid authentication token."
      );
    }

    const token = authorizationHeader.slice("Bearer ".length).trim();
    if (!token) {
      throw new HttpError(401, "UNAUTHORIZED", "Empty authorization token.");
    }

    if (this.mode === "aws") {
      if (token.startsWith("local.") || !this.cognitoVerifier) {
        throw new HttpError(
          401,
          "UNAUTHORIZED",
          "Valid Cognito JWT is required in AWS mode."
        );
      }
      try {
        const claims = await this.cognitoVerifier.verify(token);
        return {
          userId: claims.sub,
          email: typeof claims.email === "string" ? claims.email : undefined,
          displayName:
            typeof claims.name === "string" ? claims.name : undefined,
        };
      } catch {
        throw new HttpError(401, "UNAUTHORIZED", "Invalid or expired Cognito token.");
      }
    }

    if (!token.startsWith("local.")) {
      throw new HttpError(401, "UNAUTHORIZED", "Invalid local session token.");
    }
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new HttpError(401, "UNAUTHORIZED", "Malformed local session token.");
    }
    const [, encoded, sig] = parts;
    const expected = createHmac("sha256", this.localSecret)
      .update(encoded)
      .digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new HttpError(401, "UNAUTHORIZED", "Invalid local token signature.");
    }
    let payload: LocalTokenPayload;
    try {
      payload = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8")
      ) as LocalTokenPayload;
    } catch {
      throw new HttpError(401, "UNAUTHORIZED", "Invalid local token payload.");
    }
    if (
      typeof payload?.userId !== "string" ||
      typeof payload?.organisationId !== "string" ||
      typeof payload?.exp !== "number" ||
      !Number.isFinite(payload.exp) ||
      payload.exp < Date.now()
    ) {
      throw new HttpError(401, "UNAUTHORIZED", "Local session expired or invalid.");
    }

    const members = await this.store.listMembers();
    const member = members.find((m) => m.member_id === payload.userId);
    if (!member) {
      throw new HttpError(401, "UNAUTHORIZED", "Unknown member.");
    }
    if (member.organisation_id !== payload.organisationId) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Session token does not belong to this workspace."
      );
    }
    return {
      userId: member.member_id,
      organisationId: member.organisation_id,
      email: member.email,
      displayName: member.name,
    };
  }
}
