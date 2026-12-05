// A runnable end-to-end wallet harness.
//
//   npm run harness            # against http://localhost:8080
//   ANCHOR_BASE_URL=... npm run harness
//
// It drives a full SEP-10 + SEP-24 deposit against a running AnchorMock,
// advancing the transaction deterministically through the control API and
// printing each step, then demonstrates a failure path (auth_rejected).

import { AnchorClient, Keypair } from "./anchor.js";

const BASE_URL = process.env["ANCHOR_BASE_URL"] ?? "http://localhost:8080";

function log(step: string, detail = ""): void {
  console.log(`  ${step.padEnd(28)} ${detail}`);
}

async function depositHappyPath(client: AnchorClient): Promise<void> {
  console.log("\n▶ Happy-path deposit");
  await client.setScenario("happy_path");

  const toml = await client.fetchToml();
  log("SEP-1 stellar.toml", `signing ${toml.signingKey.slice(0, 8)}…`);

  const kp = Keypair.random();
  const token = await client.authenticate(
    toml.webAuthEndpoint,
    toml.networkPassphrase,
    kp,
  );
  log("SEP-10 authenticated", `token ${token.slice(0, 12)}…`);

  const id = await client.startDeposit(toml.transferServerSep24, token, {
    account: kp.publicKey(),
    amount: "100",
  });
  log("SEP-24 deposit started", `id ${id.slice(0, 10)}…`);

  let txn = await client.getTransaction(toml.transferServerSep24, token, id);
  log("initial status", txn.status);

  // Drive the flow deterministically instead of waiting on a timer.
  for (let i = 0; i < 10; i++) {
    const r = await client.advance(id);
    txn = await client.getTransaction(toml.transferServerSep24, token, id);
    log("advanced", txn.status);
    if (r.terminal) break;
  }

  if (txn.status !== "completed") {
    throw new Error(`expected completed, got ${txn.status}`);
  }
  console.log(`✔ Deposit completed (amount_out ${txn.amount_out})`);
}

async function authRejected(client: AnchorClient): Promise<void> {
  console.log("\n▶ Failure path: auth_rejected");
  await client.setScenario("auth_rejected");

  const toml = await client.fetchToml();
  const kp = Keypair.random();
  try {
    await client.authenticate(toml.webAuthEndpoint, toml.networkPassphrase, kp);
    throw new Error("expected SEP-10 to be rejected, but it succeeded");
  } catch (e) {
    const msg = String(e);
    if (!msg.includes("403")) throw e;
    log("SEP-10 rejected", "403 (as expected)");
  }
  console.log("✔ Anchor refused the token under auth_rejected");
}

async function main(): Promise<void> {
  const client = new AnchorClient(BASE_URL);
  console.log(`AnchorMock wallet harness → ${BASE_URL}`);
  await depositHappyPath(client);
  await authRejected(client);
  // Leave the mock on the happy path.
  await client.setScenario("happy_path");
  console.log("\nAll flows passed.");
}

main().catch((e) => {
  console.error("\n✘ harness failed:", e);
  process.exit(1);
});
