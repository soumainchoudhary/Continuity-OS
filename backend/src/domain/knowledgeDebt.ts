import type {
  Department,
  DepartmentReadiness,
  Handover,
  KnowledgeRequirement,
  KnowledgeRequirementView,
  ReadinessReport,
  RecommendedAction,
  RequirementLifecycleStatus,
  RiskLevel,
} from "../types/domain";

export function classifyRiskLevel(score: number | null): RiskLevel {
  if (score === null || !Number.isFinite(score)) {
    return "not_configured";
  }
  if (score < 40) return "critical";
  if (score < 60) return "high";
  if (score < 80) return "moderate";
  return "ready";
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

const STATUS_PRIORITY: Record<RequirementLifecycleStatus, number> = {
  Missing: 0,
  Draft: 1,
  Stale: 2,
  Shared: 3,
  "Pending Approval": 4,
  Archived: 5,
  Acknowledged: 6,
};

export function isHandoverAcknowledged(handover: Handover): boolean {
  if (handover.status === "Acknowledged") return true;
  if (handover.status === "Archived" && Boolean(handover.acknowledged_at)) {
    return true;
  }
  return false;
}

const MS_PER_DAY = 86_400_000;

export function resolveRequirementViews(params: {
  departments: Department[];
  requirements: KnowledgeRequirement[];
  handovers: Handover[];
  asOf?: string;
}): KnowledgeRequirementView[] {
  const { departments, requirements, handovers, asOf } = params;
  const parsedAsOf = asOf ? Date.parse(asOf) : Date.now();
  const asOfMs = Number.isFinite(parsedAsOf) ? parsedAsOf : Date.now();
  const deptMap = new Map(departments.map((d) => [d.department_id, d.name]));
  const handoverById = new Map(handovers.map((h) => [h.handover_id, h]));

  const seenReqIds = new Set<string>();
  const views: KnowledgeRequirementView[] = [];

  for (const req of requirements) {
    if (!Number.isFinite(req.weight) || req.weight <= 0) continue;
    if (seenReqIds.has(req.requirement_id)) continue;
    seenReqIds.add(req.requirement_id);

    const candidates: Handover[] = [];
    if (req.handover_id && handoverById.has(req.handover_id)) {
      candidates.push(handoverById.get(req.handover_id)!);
    }
    for (const h of handovers) {
      if (
        h.requirement_ids?.includes(req.requirement_id) &&
        !candidates.some((c) => c.handover_id === h.handover_id)
      ) {
        candidates.push(h);
      }
    }

    let bestStatus: RequirementLifecycleStatus = "Missing";
    let acknowledged = false;
    let resolvedHandoverId: string | null = req.handover_id;
    let lastAcknowledgedAt: string | null = null;
    let expiresAt: string | null = null;
    let isStale = false;
    let awaitingCoordinatorApproval = false;

    const reviewDays =
      typeof req.review_interval_days === "number" &&
      Number.isFinite(req.review_interval_days) &&
      req.review_interval_days > 0
        ? req.review_interval_days
        : null;

    for (const candidate of candidates) {
      const ack = isHandoverAcknowledged(candidate);
      const pendingApproval =
        ack &&
        Boolean(req.requires_coordinator_approval) &&
        !candidate.coordinator_approved_at;
      let effectiveStatus: RequirementLifecycleStatus = pendingApproval
        ? "Pending Approval"
        : ack
          ? "Acknowledged"
          : candidate.status;
      let candidateLastAck: string | null = null;
      let candidateExpiresAt: string | null = null;
      let candidateStale = false;

      if (ack && !pendingApproval) {
        candidateLastAck = candidate.acknowledged_at ?? candidate.updated_at;
        if (reviewDays !== null) {
          const ackMs = Date.parse(candidateLastAck);
          if (Number.isFinite(ackMs)) {
            const expMs = ackMs + reviewDays * MS_PER_DAY;
            candidateExpiresAt = new Date(expMs).toISOString();
            if (expMs <= asOfMs) {
              candidateStale = true;
              effectiveStatus = "Stale";
            }
          }
        }
      }

      if (STATUS_PRIORITY[effectiveStatus] >= STATUS_PRIORITY[bestStatus]) {
        bestStatus = effectiveStatus;
        resolvedHandoverId = candidate.handover_id;
        acknowledged = ack && !pendingApproval && !candidateStale;
        lastAcknowledgedAt = candidateLastAck;
        expiresAt = candidateExpiresAt;
        isStale = candidateStale;
        awaitingCoordinatorApproval = pendingApproval;
      }
    }

    views.push({
      ...req,
      department_name: deptMap.get(req.department_id) ?? req.department_id,
      status: bestStatus,
      acknowledged,
      resolved_handover_id: resolvedHandoverId,
      last_acknowledged_at: lastAcknowledgedAt,
      expires_at: expiresAt,
      is_stale: isStale,
      awaiting_coordinator_approval: awaitingCoordinatorApproval,
    });
  }

  return views;
}

export function calculateReadinessReport(input: {
  organisationId: string;
  organisationName: string;
  departments: Department[];
  requirements: KnowledgeRequirement[];
  handovers: Handover[];
  calculatedAt?: string;
}): ReadinessReport {
  const calculatedAt = input.calculatedAt ?? new Date().toISOString();
  const requirementViews = resolveRequirementViews({
    departments: input.departments,
    requirements: input.requirements,
    handovers: input.handovers,
    asOf: calculatedAt,
  });

  const departmentSummaries: DepartmentReadiness[] = input.departments.map(
    (dept) => {
      const deptReqs = requirementViews.filter(
        (r) => r.department_id === dept.department_id
      );
      const totalWeight = deptReqs.reduce((sum, r) => sum + r.weight, 0);

      if (deptReqs.length === 0 || totalWeight <= 0) {
        return {
          department_id: dept.department_id,
          department_name: dept.name,
          configured: false,
          total_weight: 0,
          acknowledged_weight: 0,
          readiness_score: null,
          knowledge_debt: null,
          risk_level: "not_configured",
          requirement_count: 0,
          acknowledged_count: 0,
          missing_critical_count: 0,
        };
      }

      const acknowledgedReqs = deptReqs.filter((r) => r.acknowledged);
      const acknowledgedWeight = acknowledgedReqs.reduce(
        (sum, r) => sum + r.weight,
        0
      );
      const readinessScore = roundTwo((acknowledgedWeight / totalWeight) * 100);
      const knowledgeDebt = roundTwo(100 - readinessScore);
      const missingCriticalCount = deptReqs.filter(
        (r) => r.critical && !r.acknowledged
      ).length;

      return {
        department_id: dept.department_id,
        department_name: dept.name,
        configured: true,
        total_weight: totalWeight,
        acknowledged_weight: acknowledgedWeight,
        readiness_score: readinessScore,
        knowledge_debt: knowledgeDebt,
        risk_level: classifyRiskLevel(readinessScore),
        requirement_count: deptReqs.length,
        acknowledged_count: acknowledgedReqs.length,
        missing_critical_count: missingCriticalCount,
      };
    }
  );

  const configuredDepts = departmentSummaries.filter((d) => d.configured);
  const totalWeight = configuredDepts.reduce(
    (sum, d) => sum + d.total_weight,
    0
  );
  const acknowledgedWeight = configuredDepts.reduce(
    (sum, d) => sum + d.acknowledged_weight,
    0
  );

  const configured = totalWeight > 0;
  const overallReadiness = configured
    ? roundTwo((acknowledgedWeight / totalWeight) * 100)
    : null;
  const knowledgeDebt =
    overallReadiness !== null ? roundTwo(100 - overallReadiness) : null;

  const missingCriticalRequirements = requirementViews
    .filter((r) => r.critical && !r.acknowledged)
    .sort((a, b) => b.weight - a.weight || a.title.localeCompare(b.title));

  const recommendedNextActions: RecommendedAction[] =
    missingCriticalRequirements.map((req) => ({
      action_id: `action-${req.requirement_id}`,
      priority:
        req.status === "Missing" || req.status === "Stale" ? "critical" : "high",
      title:
        req.status === "Missing"
          ? `Document missing critical requirement: ${req.title}`
          : req.status === "Stale"
            ? `Re-verify expired requirement: ${req.title}`
            : req.status === "Pending Approval"
              ? `Grant coordinator sign-off: ${req.title}`
              : req.status === "Shared"
                ? `Acknowledge transferred requirement: ${req.title}`
                : `Share draft for critical requirement: ${req.title}`,
      description: `${req.department_name} (${req.weight} weight pts) is currently "${req.status}".`,
      department_id: req.department_id,
      requirement_id: req.requirement_id,
      handover_id: req.resolved_handover_id,
    }));

  for (const dept of departmentSummaries) {
    if (
      dept.configured &&
      (dept.risk_level === "critical" || dept.risk_level === "high") &&
      !recommendedNextActions.some((a) => a.department_id === dept.department_id)
    ) {
      recommendedNextActions.push({
        action_id: `action-dept-${dept.department_id}`,
        priority: dept.risk_level === "critical" ? "critical" : "high",
        title: `Reduce Knowledge Debt in ${dept.department_name}`,
        description: `Readiness is ${dept.readiness_score}% (${dept.knowledge_debt}% Knowledge Debt).`,
        department_id: dept.department_id,
      });
    }
  }

  return {
    organisation_id: input.organisationId,
    organisation_name: input.organisationName,
    configured,
    overall_readiness: overallReadiness,
    knowledge_debt: knowledgeDebt,
    risk_level: classifyRiskLevel(overallReadiness),
    total_weight: totalWeight,
    acknowledged_weight: acknowledgedWeight,
    formula:
      "Readiness = Sum(acknowledged requirement weights) / Sum(all required weights) × 100; Knowledge Debt = 100 − Readiness",
    departments: departmentSummaries,
    missing_critical_requirements: missingCriticalRequirements,
    recommended_next_actions: recommendedNextActions.slice(0, 8),
    calculated_at: calculatedAt,
  };
}
