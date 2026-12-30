import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { detectBlockedSecrets } from "../domain/aiValidation";
import { validateAttachmentRequest, MAX_ATTACHMENT_BYTES } from "../domain/validation";
import type { MemoryDataStore } from "../repositories/memoryStore";
import type { ContinuityDataStore } from "../repositories/store";
import {
  HttpError,
  type AppMode,
  type Attachment,
  type CreateAttachmentInput,
} from "../types/domain";

const PRESIGNED_TTL_SECONDS = 300;

export class AttachmentService {
  private readonly s3: S3Client | null;

  constructor(
    private readonly mode: AppMode,
    private readonly store: ContinuityDataStore,
    private readonly bucketName: string = process.env.ATTACHMENTS_BUCKET ?? ""
  ) {
    this.s3 =
      this.mode === "aws" && this.bucketName
        ? new S3Client({ region: process.env.AWS_REGION || "us-east-1" })
        : null;
  }

  async createPendingUpload(params: {
    handoverId: string;
    uploadedBy: string;
    input: CreateAttachmentInput;
  }): Promise<{ attachment: Attachment; upload_url: string }> {
    validateAttachmentRequest(params.input);

    const safeFileName = params.input.file_name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const attachmentId = randomUUID();
    const s3Key = `handovers/${params.handoverId}/${attachmentId}/${safeFileName}`;

    const attachment: Attachment = {
      attachment_id: attachmentId,
      handover_id: params.handoverId,
      s3_object_key: s3Key,
      file_name: safeFileName,
      content_type: params.input.content_type,
      size_bytes: params.input.size_bytes,
      uploaded_by: params.uploadedBy,
      uploaded_at: new Date().toISOString(),
      status: "PendingUpload",
    };

    let upload_url = `/handovers/${encodeURIComponent(params.handoverId)}/attachments/${encodeURIComponent(attachmentId)}/local-upload`;

    if (this.mode === "aws" && this.s3) {
      upload_url = await getSignedUrl(
        this.s3,
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: s3Key,
          ContentType: params.input.content_type,
          ContentLength: params.input.size_bytes,
        }),
        { expiresIn: PRESIGNED_TTL_SECONDS }
      );
    } else if (params.input.content_base64 && "localAttachmentBytes" in this.store) {
      const mem = this.store as MemoryDataStore;
      mem.localAttachmentBytes.set(
        s3Key,
        Buffer.from(params.input.content_base64, "base64")
      );
    }

    await this.store.putAttachmentRecord(attachment);
    return { attachment, upload_url };
  }

  async verifyAndCommitUpload(params: {
    handoverId: string;
    attachmentId: string;
    actorUserId: string;
  }): Promise<Attachment> {
    const attachment = await this.store.getAttachmentById(
      params.handoverId,
      params.attachmentId
    );
    if (!attachment) {
      throw new HttpError(404, "NOT_FOUND", "Attachment not found.");
    }
    if (attachment.status === "Committed") {
      return attachment;
    }

    let s3VersionId: string | undefined;
    if (this.mode === "aws" && this.s3) {
      try {
        const head = await this.s3.send(
          new HeadObjectCommand({
            Bucket: this.bucketName,
            Key: attachment.s3_object_key,
          })
        );
        if (
          typeof head.ContentLength !== "number" ||
          head.ContentLength <= 0 ||
          head.ContentLength > MAX_ATTACHMENT_BYTES ||
          head.ContentLength !== attachment.size_bytes
        ) {
          throw new HttpError(
            400,
            "INVALID_FILE_SIZE",
            "Uploaded S3 object size does not match signed attachment metadata."
          );
        }
        if (
          head.ContentType &&
          head.ContentType.split(";")[0].trim().toLowerCase() !==
            attachment.content_type.toLowerCase()
        ) {
          throw new HttpError(
            400,
            "CONTENT_TYPE_MISMATCH",
            "Uploaded S3 object Content-Type does not match signed metadata."
          );
        }
        s3VersionId = head.VersionId;
        const textMimeTypes = new Set([
          "text/plain",
          "text/markdown",
          "text/csv",
          "application/json",
        ]);
        if (textMimeTypes.has(attachment.content_type.toLowerCase())) {
          const obj = await this.s3.send(
            new GetObjectCommand({
              Bucket: this.bucketName,
              Key: attachment.s3_object_key,
            })
          );
          const textBody = obj.Body ? await obj.Body.transformToString("utf8") : "";
          const secretHits = detectBlockedSecrets([textBody]);
          if (secretHits.length > 0) {
            await this.s3
              .send(
                new DeleteObjectCommand({
                  Bucket: this.bucketName,
                  Key: attachment.s3_object_key,
                })
              )
              .catch(() => undefined);
            throw new HttpError(
              400,
              "SECRET_DETECTED",
              `Blocked secret content in attachment (${secretHits.join(", ")}).`
            );
          }
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(
          409,
          "UPLOAD_NOT_FOUND",
          "Attachment object has not finished uploading to S3."
        );
      }
    } else if ("localAttachmentBytes" in this.store) {
      const mem = this.store as MemoryDataStore;
      if (!mem.localAttachmentBytes.has(attachment.s3_object_key)) {
        mem.localAttachmentBytes.set(
          attachment.s3_object_key,
          Buffer.from(`Fictional attachment: ${attachment.file_name}\n`, "utf8")
        );
      }
    }

    const committed: Attachment = {
      ...attachment,
      ...(s3VersionId ? { s3_version_id: s3VersionId } : {}),
      status: "Committed",
    };
    await this.store.putAttachmentRecord(committed);
    await this.store.recordActivityEvent({
      handover_id: params.handoverId,
      actor_user_id: params.actorUserId,
      event_type: "attachment_added",
      minimal_event_metadata: { file_name: committed.file_name },
    });
    return committed;
  }

  async getDownloadInfo(attachment: Attachment): Promise<{
    download_url: string;
    attachment: Attachment;
  }> {
    if (attachment.status !== "Committed") {
      throw new HttpError(
        409,
        "ATTACHMENT_NOT_COMMITTED",
        "Attachment upload has not been verified and committed yet."
      );
    }

    if (this.mode === "aws" && this.s3) {
      const safeName = attachment.file_name.replace(/["\r\n]/g, "_");
      const download_url = await getSignedUrl(
        this.s3,
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: attachment.s3_object_key,
          ...(attachment.s3_version_id
            ? { VersionId: attachment.s3_version_id }
            : {}),
          ResponseContentDisposition: `attachment; filename="${safeName}"`,
        }),
        { expiresIn: PRESIGNED_TTL_SECONDS }
      );
      return { download_url, attachment };
    }

    return {
      download_url: `/handovers/${encodeURIComponent(attachment.handover_id)}/attachments/${encodeURIComponent(attachment.attachment_id)}/content`,
      attachment,
    };
  }
}
