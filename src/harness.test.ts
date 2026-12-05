// End-to-end tests over a running AnchorMock. Start the mock first:
//
//   go install github.com/anchormock/server/cmd/anchormock@latest
//   anchormock &            # listening on :8080
//   npm test
//
// CI does exactly this (see .github/workflows/ci.yml).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { AnchorClient, Keypair } from "./anchor.js";

const BASE_URL = process.env["ANCHOR_BASE_URL"] ?? "http://localhost:8080";
const client = new AnchorClient(BASE_URL);

before(async () => {
  // Fail fast with a clear message if the mock isn't up.
  const res = await fetch(BASE_URL + "/health").catch(() => null);
  if (!res || !res.ok) {
    throw new Error(
      `AnchorMock is not reachable at ${BASE_URL}. Start it with ` +
        `"anchormock" before running the tests.`,
    );
  }
});

after(async () => {
  await client.setScenario("happy_path").catch(() => {});
});

test("happy-path deposit walks to completed", async () => {
  await client.setScenario("happy_path");
  const toml = await client.fetchToml();
  assert.ok(toml.signingKey.startsWith("G"), "toml advertises a signing key");
  assert.ok(toml.webAuthEndpoint, "toml advertises a web-auth endpoint");

  const kp = Keypair.random();
  const token = await client.authenticate(
    toml.webAuthEndpoint,
    toml.networkPassphrase,
    kp,
  );
  assert.ok(token.length > 0, "received a JWT");

  const id = await client.startDeposit(toml.transferServerSep24, token, {
    account: kp.publicKey(),
    amount: "100",
  });
  let txn = await client.getTransaction(toml.transferServerSep24, token, id);
  assert.equal(txn.status, "incomplete");

  for (let i = 0; i < 10; i++) {
    const r = await client.advance(id);
    if (r.terminal) break;
  }
  txn = await client.getTransaction(toml.transferServerSep24, token, id);
  assert.equal(txn.status, "completed");
});

test("auth_rejected makes SEP-10 return 403", async () => {
  await client.setScenario("auth_rejected");
  const toml = await client.fetchToml();
  const kp = Keypair.random();
  await assert.rejects(
    () =>
      client.authenticate(toml.webAuthEndpoint, toml.networkPassphrase, kp),
    /403/,
    "SEP-10 should be refused",
  );
});

test("deposit_expired walks to expired, not completed", async () => {
  await client.setScenario("deposit_expired");
  const toml = await client.fetchToml();
  const kp = Keypair.random();
  const token = await client.authenticate(
    toml.webAuthEndpoint,
    toml.networkPassphrase,
    kp,
  );
  const id = await client.startDeposit(toml.transferServerSep24, token, {
    account: kp.publicKey(),
    amount: "100",
  });
  for (let i = 0; i < 10; i++) {
    const r = await client.advance(id);
    if (r.terminal) break;
  }
  const txn = await client.getTransaction(toml.transferServerSep24, token, id);
  assert.equal(txn.status, "expired");
});
