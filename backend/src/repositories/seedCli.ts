import type { WorkspacePresetId } from "../types/domain";
import { seedSuccessionData } from "./dynamoStore";
import { buildWorkspacePreset } from "./presets";

async function main() {
  const region = process.env.AWS_REGION?.trim();
  const successionTable = process.env.SUCCESSION_TABLE?.trim();
  const handoversTable = process.env.HANDOVERS_TABLE?.trim();

  if (!region || !successionTable || !handoversTable) {
    console.error(
      "Missing required env vars: AWS_REGION, SUCCESSION_TABLE, and HANDOVERS_TABLE must match deployed SAM outputs."
    );
    process.exit(1);
  }

  const presetArg = process.argv.find((a) => a.startsWith("--preset="))?.split("=")[1];
  const rawPreset = (presetArg || process.env.WORKSPACE_PRESET || "aster-society").trim();
  const validPresets: WorkspacePresetId[] = [
    "devops-bus-factor",
    "msp-client-transitions",
    "plant-lab-compliance",
    "aster-society",
  ];
  const presetId: WorkspacePresetId = validPresets.includes(
    rawPreset as WorkspacePresetId
  )
    ? (rawPreset as WorkspacePresetId)
    : "aster-society";

  const includeSampleHandovers =
    process.argv.includes("--with-handovers") ||
    process.env.SEED_SAMPLE_HANDOVERS === "true";

  const preset = buildWorkspacePreset(presetId);
  const cognitoSubs: Record<string, string | undefined> = {
    "aster-lina": process.env.COGNITO_SUB_LINA?.trim() || undefined,
    "aster-kai": process.env.COGNITO_SUB_KAI?.trim() || undefined,
    "aster-noor": process.env.COGNITO_SUB_NOOR?.trim() || undefined,
  };
  for (const m of preset.members) {
    const envKey = `COGNITO_SUB_${m.member_id.replace(/[^a-zA-Z0-9]/g, "_").toUpperCase()}`;
    if (process.env[envKey]?.trim()) {
      cognitoSubs[m.member_id] = process.env[envKey]!.trim();
    }
  }

  if (!Object.values(cognitoSubs).some(Boolean)) {
    console.error(
      "At least one Cognito sub env var must be provided (e.g., COGNITO_SUB_LINA or COGNITO_SUB_<MEMBER_ID>)."
    );
    process.exit(1);
  }

  const res = await seedSuccessionData({
    region,
    successionTable,
    handoversTable,
    presetId,
    cognitoSubs,
    includeSampleHandovers,
  });

  console.log("Seed completed:", JSON.stringify(res));
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
