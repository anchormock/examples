# AnchorMock Examples

A runnable **wallet harness** in TypeScript that drives the real SEP-1 /
SEP-10 / SEP-24 flows against an [AnchorMock](https://github.com/anchormock/server)
mock Stellar anchor. It's both a worked example of how to talk to the anchor
and an end-to-end test suite that proves the mock behaves — including failure
paths.

The SEP-10 handshake is genuine: the challenge is parsed and signed with the
Stellar SDK (`@stellar/stellar-sdk`), so this exercises the same signing path a
real wallet uses.

## Run it

Start a mock (see [anchormock/server](https://github.com/anchormock/server)):

```sh
go install github.com/anchormock/server/cmd/anchormock@latest
anchormock                      # listening on :8080
```

Then, in this repo:

```sh
npm install
npm run harness                 # walk a deposit + a failure path, with logs
npm test                        # assert happy-path, auth_rejected, deposit_expired
```

Point at a different mock with `ANCHOR_BASE_URL=https://my-mock npm run harness`.

## What the harness does

```
▶ Happy-path deposit
  SEP-1 stellar.toml           signing GB4MZ2ON…
  SEP-10 authenticated         token eyJhbGciOiJI…
  SEP-24 deposit started       id 7255873e58…
  initial status               incomplete
  advanced                     pending_user_transfer_start
  advanced                     pending_anchor
  advanced                     completed
✔ Deposit completed

▶ Failure path: auth_rejected
  SEP-10 rejected              403 (as expected)
```

Transitions are driven through the mock's **control API**
(`POST /control/transactions/{id}/advance`) rather than timers, so the flow is
deterministic in CI — no waiting, no flakiness.

## Layout

- [`src/anchor.ts`](src/anchor.ts) — a small anchor client: `fetchToml`,
  `authenticate` (SEP-10), `startDeposit` / `getTransaction` (SEP-24), and the
  control-API helpers `setScenario` / `advance`.
- [`src/harness.ts`](src/harness.ts) — a runnable script that walks a deposit
  and a failure path with readable output.
- [`src/harness.test.ts`](src/harness.test.ts) — the same flows as assertions
  (`node:test`).

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) installs the server with
`go install`, starts it, then runs `npm run harness` and `npm test` against it —
so every push verifies the two repos work together.

## License

Apache-2.0. See [LICENSE](LICENSE).
