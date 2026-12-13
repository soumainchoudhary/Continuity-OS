import { HttpError, type Handover } from "../types/domain";

export function assertCanReadHandover(userId: string, handover: Handover): void {
  const isSender = handover.sender_user_id === userId;
  const isRecipient =
    handover.status !== "Draft" && handover.recipient_user_ids.includes(userId);

  if (!isSender && !isRecipient) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "You do not have permission to access this handover."
    );
  }
}

export function assertCanEditHandover(userId: string, handover: Handover): void {
  if (handover.sender_user_id !== userId) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only the sender can edit this handover."
    );
  }
  if (handover.status !== "Draft") {
    throw new HttpError(
      409,
      "INVALID_STATE",
      `Handovers in ${handover.status} state cannot be edited.`
    );
  }
}

export function assertCanShareHandover(userId: string, handover: Handover): void {
  if (handover.sender_user_id !== userId) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only the sender can share this handover."
    );
  }
}

export function assertCanAcknowledgeHandover(
  userId: string,
  handover: Handover
): void {
  if (!handover.recipient_user_ids.includes(userId)) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only an authorized recipient can acknowledge this handover."
    );
  }
  if (handover.sender_user_id === userId) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Sender cannot self-acknowledge their own handover."
    );
  }
  if (handover.status !== "Shared" && handover.status !== "Acknowledged") {
    throw new HttpError(
      409,
      "INVALID_STATE",
      `Cannot acknowledge a handover in ${handover.status} state.`
    );
  }
}

export function assertCanArchiveHandover(userId: string, handover: Handover): void {
  if (handover.sender_user_id !== userId) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only the owner can archive this handover."
    );
  }
}
