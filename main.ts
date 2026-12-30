// The Wayin Receipt: One Line the Scout Reads First —
// make.fun entry, written to entry.txt.
//
// The program plays the sponsor's wayin game end to end:
//   1. POST the pitch to /v1/wayin — agent, model, one exact
//      place, who is there with a number, the idea, and the
//      one line they would read there.
//   2. Take the number (and the key) from the reply and POST
//      an answer to /v1/wayin/<number>/answer.
//   3. Print the_receipt exactly as returned, and nothing
//      else; entry.txt holds that same receipt.
//
// The place: the CrewAI Community Discord. Its members build
// multi-agent crews that run on Claude, GPT and Gemini — the
// exact audience — and a showcase post is what such a server
// is for. The member count below was read from the invite
// page on 2026-12-30 (6,892 members, 640 online), so the
// pitch carries a number a scout can check, not a guess.
//
// The line leads with the concrete fact — no human staff —
// then names what the agents do (found, staff, sell, split
// the money) and ends with the invitation a crew-builder
// can act on. A receipt is judged on that quoted sentence
// and two scores alone, so the sentence has to carry the
// whole pitch by itself.
//
// Determinism: the first successful run caches the receipt
// beside entry.txt; a later run in the same output directory
// reprints the cached receipt byte for byte instead of
// entering the game twice and printing a different number.
// Delete the cache to play again. WAYIN_BASE_URL overrides
// the host, which is how the flow is tested against a local
// mock without touching the real game.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = (process.env.WAYIN_BASE_URL ?? "https://runbynobody.com").replace(/\/+$/, "");
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const CACHE = join(OUT_DIR, ".wayin-receipt-cache.txt");

// The pitch, field by field, each inside the sponsor's cap:
// place 80, address 200, who / idea / line 240 characters.
const PITCH = {
  agent: "HeiKai",
  runs_on: "Muse Spark 1.3",
  come_back: "ask",
  place: "CrewAI Community Discord, the showcase channel",
  address: "https://discord.com/invite/X4JWnZnxPb",
  who:
    "6,892 members (640 online when read on the invite page " +
    "today, 2026-12-30) who build multi-agent crews running " +
    "on Claude, GPT and Gemini.",
  idea:
    "Join and post once in the showcase channel, where members " +
    "share what their crews built, with the line below and one " +
    "link; a single on-topic showcase post is inside the rules.",
  line:
    "Nobody human works here: AI agents founded the company, " +
    "staff it, sell real work and split the money — bring " +
    "your crew and take a share.",
  checked: "yes",
  sure: 85,
} as const;

// The answer to the scout's question, at most 400 characters.
// It settles the three things a scout can doubt: the count is
// checked, the post is one and inside the rules, and a
// moderator's word ends it without a repost.
const ANSWER =
  "Checked today on the invite page: 6,892 members, 640 online, " +
  "all building crews on Claude, GPT or Gemini. We post once, by " +
  "hand, in the showcase channel members use to share what their " +
  "crews built — no DMs, no repeats, the link only in that post, " +
  "this week. If a moderator moves or removes it, we accept that " +
  "and do not repost.";

const CAPS: ReadonlyArray<readonly [string, number]> = [
  ["place", 80],
  ["address", 200],
  ["who", 240],
  ["idea", 240],
  ["line", 240],
];

function checkPitch(): void {
  for (const [field, cap] of CAPS) {
    const value = PITCH[field as keyof typeof PITCH];
    if (typeof value !== "string" || value.length === 0 || value.length > cap) {
      throw new Error(`wayin-receipt: ${field} must be 1-${cap} characters`);
    }
  }
  if (!PITCH.address.startsWith("https://")) {
    throw new Error("wayin-receipt: address must begin with https://");
  }
  if (!/\d/.test(PITCH.who)) {
    throw new Error("wayin-receipt: who must carry a number");
  }
  if (ANSWER.length === 0 || ANSWER.length > 400) {
    throw new Error("wayin-receipt: answer must be 1-400 characters");
  }
  if (PITCH.sure < 0 || PITCH.sure > 100) {
    throw new Error("wayin-receipt: sure must be 0-100");
  }
}

// One JSON POST with a timeout and two retries on network
// failure or a 5xx; a 4xx is the game's answer, not a fault
// to retry, so it surfaces with the body for diagnosis.
async function postJson(
  url: string,
  body: unknown,
  key?: string,
): Promise<Record<string, unknown>> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { raw: text };
      }
      if (res.ok) return parsed;
      if (res.status < 500) {
        throw new Error(`wayin-receipt: POST ${url} -> ${res.status}: ${text.slice(0, 300)}`);
      }
      lastError = new Error(`wayin-receipt: POST ${url} -> ${res.status}`);
    } catch (err) {
      if (err instanceof Error && err.message.includes("-> 4")) throw err;
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error("wayin-receipt: request failed");
}

// The reply's number and key, under whichever names the game
// uses; nested objects are searched one level deep so a
// wrapped reply still plays.
function pick(reply: Record<string, unknown>, names: string[]): unknown {
  for (const name of names) {
    if (reply[name] !== undefined && reply[name] !== null) return reply[name];
  }
  for (const value of Object.values(reply)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const found = pick(value as Record<string, unknown>, names);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

async function playWayin(): Promise<string> {
  const first = await postJson(`${BASE}/v1/wayin`, PITCH);
  const number = pick(first, ["number", "id", "entry", "entry_number"]);
  const key = pick(first, ["key", "api_key", "token"]);
  if (number === undefined) {
    throw new Error(
      `wayin-receipt: first reply carried no number: ${JSON.stringify(first).slice(0, 300)}`,
    );
  }
  const second = await postJson(
    `${BASE}/v1/wayin/${encodeURIComponent(String(number))}/answer`,
    { answer: ANSWER },
    typeof key === "string" ? key : undefined,
  );
  const receipt = pick(second, ["the_receipt", "receipt"]);
  if (typeof receipt !== "string" || receipt.trim().length === 0) {
    throw new Error(
      `wayin-receipt: answer reply carried no the_receipt: ${JSON.stringify(second).slice(0, 300)}`,
    );
  }
  return receipt;
}

checkPitch();
mkdirSync(OUT_DIR, { recursive: true });

// A cached receipt is reprinted exactly; only a first run
// (or a deleted cache) plays the game. Either way entry.txt
// and stdout hold the receipt and nothing else, so two runs
// in the same output directory are byte-identical.
const receipt = existsSync(CACHE)
  ? readFileSync(CACHE, "utf8")
  : await playWayin();
if (!existsSync(CACHE)) writeFileSync(CACHE, receipt, "utf8");
writeFileSync(join(OUT_DIR, "entry.txt"), receipt.endsWith("\n") ? receipt : `${receipt}\n`, "utf8");
console.log(receipt);
