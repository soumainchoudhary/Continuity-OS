import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { HttpError, type AppMode } from "../types/domain";

export interface CognitoUserProvisioner {
  ensureUser(email: string, name: string): Promise<string | null>;
  disableUser(email: string): Promise<void>;
}

export class AwsCognitoProvisioner implements CognitoUserProvisioner {
  private readonly client: CognitoIdentityProviderClient | null;

  constructor(
    private readonly mode: AppMode,
    private readonly userPoolId: string = process.env.COGNITO_USER_POOL_ID?.trim() || ""
  ) {
    this.client =
      this.mode === "aws" && this.userPoolId
        ? new CognitoIdentityProviderClient({
            region: process.env.AWS_REGION || "us-east-1",
          })
        : null;
  }

  async ensureUser(email: string, name: string): Promise<string | null> {
    if (this.mode !== "aws") return null;
    if (!this.client || !this.userPoolId) {
      throw new HttpError(
        500,
        "CONFIGURATION_ERROR",
        "COGNITO_USER_POOL_ID is required to provision members in AWS mode."
      );
    }

    try {
      const existing = await this.client.send(
        new AdminGetUserCommand({
          UserPoolId: this.userPoolId,
          Username: email,
        })
      );
      const sub = existing.UserAttributes?.find((a) => a.Name === "sub")?.Value;
      return sub ?? null;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "UserNotFoundException") {
        throw err;
      }
    }

    const created = await this.client.send(
      new AdminCreateUserCommand({
        UserPoolId: this.userPoolId,
        Username: email,
        DesiredDeliveryMediums: ["EMAIL"],
        UserAttributes: [
          { Name: "email", Value: email },
          { Name: "email_verified", Value: "true" },
          { Name: "name", Value: name },
        ],
      })
    );
    const sub = created.User?.Attributes?.find((a) => a.Name === "sub")?.Value;
    return sub ?? null;
  }

  async disableUser(email: string): Promise<void> {
    if (this.mode !== "aws" || !this.client || !this.userPoolId) return;
    await this.client
      .send(
        new AdminDisableUserCommand({
          UserPoolId: this.userPoolId,
          Username: email,
        })
      )
      .catch(() => undefined);
  }
}
