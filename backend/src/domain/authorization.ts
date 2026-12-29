import { HttpError, type Handover } from "../types/domain";

export function assertCanReadHandover(
  userId: string,
  handover: Handover,
  memberRole?: string
): void {
  const isSender = handover.sender_user_id === userId;
  const isRecipient =
    handover.status !== "Draft" && handover.recipient_user_ids.includes(userId);
  const isCoordinatorAudit =
    memberRole === "coordinator" && handover.status === "Acknowledged";

  if (!isSender && !isRecipient && !isCoordinatorAudit) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "You do not have permission to access this handover."
    );
  }
}

export function assertCanRequestChanges(
  userId: string,
  handover: Handover
): void {
  if (!handover.recipient_user_ids.includes(userId) || handover.sender_user_id === userId) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only the assigned recipient can return a shared handover for revisions."
    );
  }
  if (handover.status !== "Shared") {
    throw new HttpError(
      409,
      "INVALID_STATE",
      `Cannot request changes for a handover in ${handover.status} state.`
    );
  }
}

export function assertCanApproveHandover(
  userId: string,
  memberRole: string,
  handover: Handover
): void {
  if (memberRole !== "coordinator") {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only a workspace coordinator can grant compliance approval."
    );
  }
  if (
    handover.sender_user_id === userId ||
    handover.recipient_user_ids.includes(userId)
  ) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Sender or acknowledging recipient cannot grant second-line coordinator approval."
    );
  }
  if (handover.status !== "Acknowledged") {
    throw new HttpError(
      409,
      "INVALID_STATE",
      `Handover must be acknowledged by its successor before coordinator approval (current: ${handover.status}).`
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
