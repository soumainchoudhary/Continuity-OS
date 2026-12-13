import { seedSuccessionData } from "./dynamoStore";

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

  const includeSampleHandovers =
    process.argv.includes("--with-handovers") ||
    process.env.SEED_SAMPLE_HANDOVERS === "true";

  const cognitoSubs = {
    "aster-lina": process.env.COGNITO_SUB_LINA?.trim() || undefined,
    "aster-kai": process.env.COGNITO_SUB_KAI?.trim() || undefined,
    "aster-noor": process.env.COGNITO_SUB_NOOR?.trim() || undefined,
  };

  if (
    !cognitoSubs["aster-lina"] &&
    !cognitoSubs["aster-kai"] &&
    !cognitoSubs["aster-noor"]
  ) {
    console.error(
      "At least one Cognito sub (COGNITO_SUB_LINA, COGNITO_SUB_KAI, COGNITO_SUB_NOOR) must be provided."
    );
    process.exit(1);
  }

  const res = await seedSuccessionData({
    region,
    successionTable,
    handoversTable,
    cognitoSubs,
    includeSampleHandovers,
  });

  console.log("Seed completed:", JSON.stringify(res));
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
