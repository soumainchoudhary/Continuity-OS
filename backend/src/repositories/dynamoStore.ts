import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  HttpError,
  type ActivityEvent,
  type Attachment,
  type AuthenticatedUser,
  type Department,
  type Handover,
  type HandoverStatus,
  type KnowledgeRequirement,
  type OperationalProcess,
  type SuccessionMember,
  type WorkspaceDomain,
  type WorkspaceMetadata,
  type WorkspacePresetId,
} from "../types/domain";
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
} from "./fixtures";
import { buildWorkspacePreset } from "./presets";
import {
  filterHandoversForOrganisation,
  matchProductionCognitoMember,
} from "./memoryStore";
import type { ContinuityDataStore, SuccessionSnapshot } from "./store";

function createDocClient(region?: string): DynamoDBDocumentClient {
  const client = new DynamoDBClient(region ? { region } : {});
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true },
  });
}

function getTables() {
  return {
    handoversTable: process.env.HANDOVERS_TABLE?.trim() || "",
    attachmentsTable: process.env.ATTACHMENTS_TABLE?.trim() || "",
    activityTable: process.env.ACTIVITY_TABLE?.trim() || "",
    successionTable: process.env.SUCCESSION_TABLE?.trim() || "",
  };
}

function getOrgMetaFromEnv(): WorkspaceMetadata {
  const domainRaw = process.env.DEFAULT_WORKSPACE_DOMAIN?.trim();
  const domain: WorkspaceDomain =
    domainRaw === "engineering" ||
    domainRaw === "agency" ||
    domainRaw === "compliance" ||
    domainRaw === "society"
      ? domainRaw
      : "society";
  return {
    organisation_id: process.env.DEFAULT_ORGANISATION_ID?.trim() || ORGANISATION_ID,
    organisation_name:
      process.env.DEFAULT_ORGANISATION_NAME?.trim() || ORGANISATION_NAME,
    domain,
  };
}

export class DynamoDataStore implements ContinuityDataStore {
  private readonly doc = createDocClient();

  async getWorkspaceMeta(): Promise<WorkspaceMetadata> {
    return getOrgMetaFromEnv();
  }

  async authorizeMember(user: AuthenticatedUser): Promise<SuccessionMember> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    if (!successionTable) {
      throw new HttpError(500, "CONFIGURATION_ERROR", "SUCCESSION_TABLE not configured.");
    }
    const items = await this.queryOrgItems(
      successionTable,
      `ORG#${organisation_id}`,
      "MEMBER#"
    );
    const members = items.map((i) => i as unknown as SuccessionMember);
    return matchProductionCognitoMember(members, user, organisation_id);
  }

  async listMembers(): Promise<SuccessionMember[]> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    if (!successionTable) return [];
    const items = await this.queryOrgItems(
      successionTable,
      `ORG#${organisation_id}`,
      "MEMBER#"
    );
    return items.map((i) => i as unknown as SuccessionMember);
  }

  async getHandoverById(handoverId: string): Promise<Handover | null> {
    const { handoversTable } = getTables();
    const res = await this.doc.send(
      new GetCommand({
        TableName: handoversTable,
        Key: { handover_id: handoverId },
      })
    );
    return (res.Item as Handover | undefined) ?? null;
  }

  async listHandoversBySender(
    senderUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]> {
    const { handoversTable } = getTables();
    return this.queryAllPages<Handover>({
      TableName: handoversTable,
      IndexName: "SenderIndex",
      KeyConditionExpression: "sender_user_id = :sender",
      ExpressionAttributeValues: {
        ":sender": senderUserId,
        ...(status ? { ":status": status } : {}),
      },
      ...(status
        ? {
            FilterExpression: "#st = :status",
            ExpressionAttributeNames: { "#st": "status" },
          }
        : {}),
    });
  }

  async listHandoversByRecipient(
    recipientUserId: string,
    status?: HandoverStatus
  ): Promise<Handover[]> {
    const { handoversTable } = getTables();
    return this.queryAllPages<Handover>({
      TableName: handoversTable,
      IndexName: "StatusIndex",
      KeyConditionExpression: "#st = :status",
      FilterExpression: "contains(recipient_user_ids, :recipient)",
      ExpressionAttributeNames: { "#st": "status" },
      ExpressionAttributeValues: {
        ":status": status ?? "Shared",
        ":recipient": recipientUserId,
      },
    });
  }

  async listHandoversByStatus(status: HandoverStatus): Promise<Handover[]> {
    const { handoversTable } = getTables();
    const items = await this.queryAllPages<Handover>({
      TableName: handoversTable,
      IndexName: "StatusIndex",
      KeyConditionExpression: "#st = :status",
      ExpressionAttributeNames: { "#st": "status" },
      ExpressionAttributeValues: { ":status": status },
    });
    const members = await this.listMembers();
    const { organisation_id } = getOrgMetaFromEnv();
    return filterHandoversForOrganisation(items, members, organisation_id);
  }

  async putHandover(handover: Handover): Promise<void> {
    const { handoversTable } = getTables();
    await this.doc.send(
      new PutCommand({
        TableName: handoversTable,
        Item: handover,
      })
    );
  }

  async updateHandoverRecord(
    handoverId: string,
    updates: Partial<Handover>,
    expectedUpdatedAt: string
  ): Promise<Handover> {
    const { handoversTable } = getTables();
    const entries = Object.entries(updates).filter(
      ([k, v]) => k !== "handover_id" && v !== undefined
    );
    if (entries.length === 0) {
      const existing = await this.getHandoverById(handoverId);
      if (!existing) throw new HttpError(404, "NOT_FOUND", "Handover not found.");
      return existing;
    }

    const exprNames: Record<string, string> = { "#updated_at": "updated_at" };
    const exprValues: Record<string, unknown> = {
      ":expected_updated_at": expectedUpdatedAt,
    };
    const sets: string[] = [];

    entries.forEach(([key, value], idx) => {
      exprNames[`#f${idx}`] = key;
      exprValues[`:v${idx}`] = value;
      sets.push(`#f${idx} = :v${idx}`);
    });

    try {
      const res = await this.doc.send(
        new UpdateCommand({
          TableName: handoversTable,
          Key: { handover_id: handoverId },
          UpdateExpression: `SET ${sets.join(", ")}`,
          ConditionExpression:
            "attribute_exists(handover_id) AND #updated_at = :expected_updated_at",
          ExpressionAttributeNames: exprNames,
          ExpressionAttributeValues: exprValues,
          ReturnValues: "ALL_NEW",
        })
      );
      return res.Attributes as Handover;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        throw new HttpError(
          409,
          "CONFLICT",
          "Handover was modified concurrently. Refresh and retry."
        );
      }
      throw err;
    }
  }

  async deleteHandover(handoverId: string): Promise<void> {
    const { handoversTable } = getTables();
    await this.doc.send(
      new DeleteCommand({
        TableName: handoversTable,
        Key: { handover_id: handoverId },
      })
    );
  }

  async putAttachmentRecord(attachment: Attachment): Promise<void> {
    const { attachmentsTable } = getTables();
    await this.doc.send(
      new PutCommand({
        TableName: attachmentsTable,
        Item: attachment,
      })
    );
  }

  async getAttachmentById(
    handoverId: string,
    attachmentId: string
  ): Promise<Attachment | null> {
    const { attachmentsTable } = getTables();
    const res = await this.doc.send(
      new GetCommand({
        TableName: attachmentsTable,
        Key: { handover_id: handoverId, attachment_id: attachmentId },
      })
    );
    return (res.Item as Attachment | undefined) ?? null;
  }

  async listAttachmentsByHandover(handoverId: string): Promise<Attachment[]> {
    const { attachmentsTable } = getTables();
    return this.queryAllPages<Attachment>({
      TableName: attachmentsTable,
      KeyConditionExpression: "handover_id = :hid",
      ExpressionAttributeValues: { ":hid": handoverId },
    });
  }

  async recordActivityEvent(
    event: Omit<ActivityEvent, "event_id" | "event_timestamp">
  ): Promise<ActivityEvent> {
    const { activityTable } = getTables();
    const full: ActivityEvent = {
      ...event,
      event_id: randomUUID(),
      event_timestamp: new Date().toISOString(),
    };
    await this.doc.send(
      new PutCommand({
        TableName: activityTable,
        Item: full,
      })
    );
    return full;
  }

  async listActivityByHandover(handoverId: string): Promise<ActivityEvent[]> {
    const { activityTable } = getTables();
    return this.queryAllPages<ActivityEvent>({
      TableName: activityTable,
      KeyConditionExpression: "handover_id = :hid",
      ExpressionAttributeValues: { ":hid": handoverId },
      ScanIndexForward: true,
    });
  }

  async loadSuccessionSnapshot(
    departmentId?: string
  ): Promise<SuccessionSnapshot> {
    const { successionTable, handoversTable } = getTables();
    if (!successionTable || !handoversTable) {
      throw new HttpError(
        500,
        "CONFIGURATION_ERROR",
        "SUCCESSION_TABLE and HANDOVERS_TABLE must be configured."
      );
    }

    const meta = getOrgMetaFromEnv();
    const items = await this.queryOrgItems(
      successionTable,
      `ORG#${meta.organisation_id}`
    );
    const departments = items
      .filter((i) => String(i.SK).startsWith("DEPT#"))
      .map((i) => i as unknown as Department);
    const members = items
      .filter((i) => String(i.SK).startsWith("MEMBER#"))
      .map((i) => i as unknown as SuccessionMember);
    const requirementsAll = items
      .filter((i) => String(i.SK).startsWith("REQ#"))
      .map((i) => i as unknown as KnowledgeRequirement);
    const processesAll = items
      .filter((i) => String(i.SK).startsWith("PROC#"))
      .map((i) => i as unknown as OperationalProcess);

    const allHandovers = await this.queryAllPages<Handover>({
      TableName: handoversTable,
      IndexName: "OrganisationIndex",
      KeyConditionExpression: "organisation_id = :orgId",
      ProjectionExpression:
        "handover_id, organisation_id, #st, sender_user_id, recipient_user_ids, acknowledged_at, coordinator_approved_at, coordinator_approved_by, updated_at, requirement_ids",
      ExpressionAttributeNames: { "#st": "status" },
      ExpressionAttributeValues: { ":orgId": meta.organisation_id },
    });
    const handovers = filterHandoversForOrganisation(
      allHandovers,
      members,
      meta.organisation_id
    );

    return {
      organisationId: meta.organisation_id,
      organisationName: meta.organisation_name,
      domain: meta.domain,
      departments,
      members,
      requirements: departmentId
        ? requirementsAll.filter((r) => r.department_id === departmentId)
        : requirementsAll,
      processes: departmentId
        ? processesAll.filter((p) => p.department_id === departmentId)
        : processesAll,
      handovers,
    };
  }

  async upsertDepartment(department: Department): Promise<Department> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    await this.doc.send(
      new PutCommand({
        TableName: successionTable,
        Item: {
          PK: `ORG#${organisation_id}`,
          SK: `DEPT#${department.department_id}`,
          entity_type: "department",
          ...department,
        },
      })
    );
    return department;
  }

  async upsertMember(member: SuccessionMember): Promise<SuccessionMember> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    const clean = { ...member, organisation_id };
    await this.doc.send(
      new PutCommand({
        TableName: successionTable,
        Item: {
          PK: `ORG#${organisation_id}`,
          SK: `MEMBER#${clean.member_id}`,
          entity_type: "member",
          ...clean,
        },
      })
    );
    return clean;
  }

  async upsertRequirement(
    req: KnowledgeRequirement
  ): Promise<KnowledgeRequirement> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    await this.doc.send(
      new PutCommand({
        TableName: successionTable,
        Item: {
          PK: `ORG#${organisation_id}`,
          SK: `REQ#${req.requirement_id}`,
          entity_type: "requirement",
          ...req,
        },
      })
    );
    return req;
  }

  async upsertProcess(proc: OperationalProcess): Promise<OperationalProcess> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    await this.doc.send(
      new PutCommand({
        TableName: successionTable,
        Item: {
          PK: `ORG#${organisation_id}`,
          SK: `PROC#${proc.process_id}`,
          entity_type: "process",
          ...proc,
        },
      })
    );
    return proc;
  }

  async deleteDepartment(departmentId: string): Promise<void> {
    await this.deleteSuccessionItem(`DEPT#${departmentId}`);
  }

  async deleteMember(memberId: string): Promise<void> {
    await this.deleteSuccessionItem(`MEMBER#${memberId}`);
  }

  async deleteRequirement(requirementId: string): Promise<void> {
    await this.deleteSuccessionItem(`REQ#${requirementId}`);
  }

  async deleteProcess(processId: string): Promise<void> {
    await this.deleteSuccessionItem(`PROC#${processId}`);
  }

  private async deleteSuccessionItem(sk: string): Promise<void> {
    const { successionTable } = getTables();
    const { organisation_id } = getOrgMetaFromEnv();
    await this.doc.send(
      new DeleteCommand({
        TableName: successionTable,
        Key: { PK: `ORG#${organisation_id}`, SK: sk },
      })
    );
  }

  private async queryAllPages<T>(
    input: ConstructorParameters<typeof QueryCommand>[0]
  ): Promise<T[]> {
    const results: T[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          ...input,
          ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
        })
      );
      if (res.Items) {
        results.push(...(res.Items as T[]));
      }
      exclusiveStartKey = res.LastEvaluatedKey as
        | Record<string, unknown>
        | undefined;
    } while (exclusiveStartKey);
    return results;
  }

  private async queryOrgItems(
    tableName: string,
    pk: string,
    skPrefix?: string
  ): Promise<Array<Record<string, unknown>>> {
    return this.queryAllPages<Record<string, unknown>>({
      TableName: tableName,
      KeyConditionExpression: skPrefix
        ? "PK = :pk AND begins_with(SK, :prefix)"
        : "PK = :pk",
      ExpressionAttributeValues: skPrefix
        ? { ":pk": pk, ":prefix": skPrefix }
        : { ":pk": pk },
    });
  }
}

export function buildSeedDynamoItems(
  orgId: string = ORGANISATION_ID,
  cognitoSubs: Record<string, string | undefined> = {},
  presetId: WorkspacePresetId = "aster-society"
) {
  const preset = buildWorkspacePreset(presetId);
  const pk = `ORG#${orgId}`;
  return [
    ...preset.departments.map((d) => ({
      PK: pk,
      SK: `DEPT#${d.department_id}`,
      entity_type: "department",
      ...d,
    })),
    ...preset.members.map((m) => ({
      PK: pk,
      SK: `MEMBER#${m.member_id}`,
      entity_type: "member",
      ...m,
      organisation_id: orgId,
      cognito_sub: cognitoSubs[m.member_id] ?? m.cognito_sub ?? null,
    })),
    ...preset.requirements.map((r) => ({
      PK: pk,
      SK: `REQ#${r.requirement_id}`,
      entity_type: "requirement",
      ...r,
    })),
    ...preset.processes.map((p) => ({
      PK: pk,
      SK: `PROC#${p.process_id}`,
      entity_type: "process",
      ...p,
    })),
  ];
}

export async function seedSuccessionData(options: {
  region: string;
  successionTable: string;
  handoversTable: string;
  presetId?: WorkspacePresetId;
  organisationId?: string;
  cognitoSubs?: Record<string, string | undefined>;
  includeSampleHandovers?: boolean;
}) {
  const { region, successionTable, handoversTable } = options;
  if (!region.trim() || !successionTable.trim() || !handoversTable.trim()) {
    throw new Error("region, successionTable, and handoversTable are required.");
  }

  const presetId = options.presetId ?? "aster-society";
  const preset = buildWorkspacePreset(presetId);
  const orgId = options.organisationId?.trim() || preset.organisation_id;
  const doc = createDocClient(region);
  const cognitoSubs = options.cognitoSubs ?? {};
  const seedItems = buildSeedDynamoItems(orgId, cognitoSubs, presetId);

  let successionCreated = 0;
  let successionSkipped = 0;
  let cognitoMappingsUpdated = 0;
  let handoversCreated = 0;
  let handoversSkipped = 0;

  for (const item of seedItems) {
    try {
      await doc.send(
        new PutCommand({
          TableName: successionTable,
          Item: item,
          ConditionExpression:
            "attribute_not_exists(PK) AND attribute_not_exists(SK)",
        })
      );
      successionCreated += 1;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        successionSkipped += 1;
      } else {
        throw err;
      }
    }
  }

  for (const [memberId, sub] of Object.entries(cognitoSubs)) {
    if (!sub) continue;
    await doc.send(
      new UpdateCommand({
        TableName: successionTable,
        Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${memberId}` },
        UpdateExpression: "SET cognito_sub = :sub",
        ExpressionAttributeValues: { ":sub": sub },
      })
    );
    cognitoMappingsUpdated += 1;
  }

  if (options.includeSampleHandovers) {
    for (const handover of preset.handovers) {
      try {
        await doc.send(
          new PutCommand({
            TableName: handoversTable,
            Item: {
              ...handover,
              organisation_id: orgId,
              sender_user_id:
                cognitoSubs[handover.sender_user_id] ?? handover.sender_user_id,
              recipient_user_ids: handover.recipient_user_ids.map(
                (id) => cognitoSubs[id] ?? id
              ),
              acknowledged_by: handover.acknowledged_by
                ? cognitoSubs[handover.acknowledged_by] ?? handover.acknowledged_by
                : handover.acknowledged_by,
            },
            ConditionExpression: "attribute_not_exists(handover_id)",
          })
        );
        handoversCreated += 1;
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
          handoversSkipped += 1;
        } else {
          throw err;
        }
      }
    }
  }

  return {
    region,
    successionTable,
    handoversTable,
    successionCreated,
    successionSkipped,
    cognitoMappingsUpdated,
    handoversCreated,
    handoversSkipped,
  };
}
