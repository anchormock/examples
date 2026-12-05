// A minimal Stellar "wallet" client for driving an AnchorMock anchor through
// the real SEP-1 / SEP-10 / SEP-24 flows. It performs a genuine SEP-10
// handshake (parsing and signing the challenge with the Stellar SDK), so it
// exercises the mock exactly as a real wallet would.

import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

export interface Toml {
  signingKey: string;
  webAuthEndpoint: string;
  transferServerSep24: string;
  networkPassphrase: string;
  raw: string;
}

export interface Sep24Transaction {
  id: string;
  kind: string;
  status: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  more_info_url?: string;
  from?: string;
  [k: string]: unknown;
}

/** Pull a top-level `KEY = "value"` out of a stellar.toml body. */
function tomlValue(body: string, key: string): string {
  const m = body.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, "m"));
  return m ? m[1]! : "";
}

export class AnchorClient {
  constructor(
    readonly baseUrl: string,
    readonly homeDomain = new URL(baseUrl).host,
  ) {}

  /** SEP-1: fetch and parse the anchor's stellar.toml. */
  async fetchToml(): Promise<Toml> {
    const res = await fetch(this.baseUrl + "/.well-known/stellar.toml");
    if (!res.ok) throw new Error(`stellar.toml -> ${res.status}`);
    const raw = await res.text();
    return {
      signingKey: tomlValue(raw, "SIGNING_KEY"),
      webAuthEndpoint: tomlValue(raw, "WEB_AUTH_ENDPOINT"),
      transferServerSep24: tomlValue(raw, "TRANSFER_SERVER_SEP0024"),
      networkPassphrase: tomlValue(raw, "NETWORK_PASSPHRASE"),
      raw,
    };
  }

  /**
   * SEP-10: fetch a challenge for `keypair`, sign it, and exchange it for a JWT.
   * Returns the token, or throws with the anchor's status on rejection.
   */
  async authenticate(
    webAuthEndpoint: string,
    networkPassphrase: string,
    keypair: Keypair,
  ): Promise<string> {
    const chalRes = await fetch(
      `${webAuthEndpoint}?account=${keypair.publicKey()}&home_domain=${encodeURIComponent(this.homeDomain)}`,
    );
    if (!chalRes.ok) throw new Error(`GET challenge -> ${chalRes.status}`);
    const challenge = (await chalRes.json()) as {
      transaction: string;
      network_passphrase: string;
    };

    const tx = TransactionBuilder.fromXDR(
      challenge.transaction,
      challenge.network_passphrase || networkPassphrase,
    );
    tx.sign(keypair);
    const signed = tx.toXDR();

    const tokRes = await fetch(webAuthEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: signed }),
    });
    if (!tokRes.ok) {
      throw new Error(`POST token -> ${tokRes.status}`);
    }
    const { token } = (await tokRes.json()) as { token: string };
    return token;
  }

  /** SEP-24: start an interactive deposit, returning the new transaction id. */
  async startDeposit(
    transferServer: string,
    token: string,
    params: { account: string; amount: string },
  ): Promise<string> {
    const body = new URLSearchParams({
      account: params.account,
      amount: params.amount,
      asset_code: "USDC",
    });
    const res = await fetch(`${transferServer}/transactions/deposit/interactive`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Bearer ${token}`,
      },
      body,
    });
    if (!res.ok) throw new Error(`deposit/interactive -> ${res.status}`);
    const { id } = (await res.json()) as { id: string };
    return id;
  }

  /** SEP-24: fetch a single transaction's current state. */
  async getTransaction(
    transferServer: string,
    token: string,
    id: string,
  ): Promise<Sep24Transaction> {
    const res = await fetch(
      `${transferServer}/transaction?id=${encodeURIComponent(id)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`GET transaction -> ${res.status}`);
    const { transaction } = (await res.json()) as {
      transaction: Sep24Transaction;
    };
    return transaction;
  }

  // --- Control API (out-of-band; no token) ---------------------------------

  async setScenario(name: string): Promise<void> {
    const res = await fetch(this.baseUrl + "/control/scenario", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) throw new Error(`setScenario(${name}) -> ${res.status}`);
  }

  /** Nudge a transaction one step along its flow; returns the new status. */
  async advance(id: string): Promise<{ status: string; terminal: boolean }> {
    const res = await fetch(
      `${this.baseUrl}/control/transactions/${encodeURIComponent(id)}/advance`,
      { method: "POST" },
    );
    if (!res.ok) throw new Error(`advance(${id}) -> ${res.status}`);
    return (await res.json()) as { status: string; terminal: boolean };
  }
}

export { Keypair };
