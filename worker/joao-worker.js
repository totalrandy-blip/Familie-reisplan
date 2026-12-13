// João — Cloudflare Worker that lets the Familie Reisplan app talk to Claude.
//
// The app (GitHub Pages) cannot hold the Claude API key, so it sends its question here.
// This Worker:
//   1. only accepts requests from the app's own website (CORS),
//   2. checks that the caller is signed in to the app's Firebase project (ID token),
//   3. checks that the request comes from the real app (Firebase App Check token),
//   4. forwards the conversation to the Claude API with the secret key and returns Claude's answer.
// Plan changes are not made here: Claude proposes them as tool calls, and the app applies them
// only after the user taps "Toepassen".
//
// Cloudflare settings (Worker → Settings → Variables and Secrets):
//   ANTHROPIC_API_KEY  (type Secret)  the key from the Claude Console. Never put it in this file.
//   MODEL              (optional)     defaults to claude-opus-5-5; e.g. claude-haiku-5-5 is much cheaper.
//
// Written for the Cloudflare dashboard editor: one file, no packages, so it calls the API over plain HTTP.

const PROJECT_ID = "lissabon-reisassistent";
const PROJECT_NUMBER = "897901032653";
const ALLOWED_ORIGINS = ["https://totalrandy-blip.github.io"];
const DEFAULT_MODEL = "claude-opus-5-5";

const MAX_BODY_BYTES = 300_000;
const MAX_MESSAGES = 80;
const MAX_SYSTEM_CHARS = 40_000;
const MAX_TOOLS = 12;

const ID_TOKEN_JWKS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const APP_CHECK_JWKS = "https://firebaseappcheck.googleapis.com/v1/jwks";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply({ error: "Alleen POST" }, 405, cors);
    if (!ALLOWED_ORIGINS.includes(origin)) return reply({ error: "Onbekende website" }, 403, cors);
    if (!env.ANTHROPIC_API_KEY) return reply({ error: "ANTHROPIC_API_KEY ontbreekt in de Worker" }, 500, cors);

    // Who is asking? Both checks must pass.
    try {
      const idToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      await verifyJwt(idToken, ID_TOKEN_JWKS, (p) =>
        p.aud === PROJECT_ID && p.iss === "https://securetoken.google.com/" + PROJECT_ID && !!p.sub);
      const appCheck = request.headers.get("X-Firebase-AppCheck") || "";
      await verifyJwt(appCheck, APP_CHECK_JWKS, (p) =>
        p.iss === "https://firebaseappcheck.googleapis.com/" + PROJECT_NUMBER &&
        [].concat(p.aud || []).includes("projects/" + PROJECT_NUMBER));
    } catch (e) {
      return reply({ error: "Niet toegestaan: " + e.message }, 401, cors);
    }

    // What are they asking? Only pass on the parts we expect, within size limits.
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return reply({ error: "Gesprek te lang. Begin opnieuw." }, 413, cors);
    let body;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Ongeldige vraag" }, 400, cors); }
    const { system, messages, tools } = body || {};
    if (typeof system !== "string" || system.length > MAX_SYSTEM_CHARS ||
        !Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES ||
        !Array.isArray(tools) || tools.length > MAX_TOOLS) {
      return reply({ error: "Ongeldige vraag" }, 400, cors);
    }
    const cleanTools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));

    const claudeRequest = {
      model: env.MODEL || DEFAULT_MODEL,
      max_tokens: 4000,
      system,
      messages,
      tools: cleanTools,
      output_config: { effort: "low" },     // chat: short, practical answers
      // Safety net: the app keeps the chat append-only, but if an earlier turn ever differs, drop
      // Claude's outdated reasoning from that point instead of failing the request.
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      cache_control: { type: "ephemeral" }, // re-use the (large) trip plan between questions
      fallbacks: "default",                 // if Claude declines, retry on Anthropic's recommended model
    };

    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2026-10-21",
          "anthropic-beta": "server-side-fallback-2026-07-01,thinking-binding-controls-2026-08-01",
        },
        body: JSON.stringify(claudeRequest),
      });
      if (![429, 500, 529].includes(res.status) || attempt === 1) break;
      await new Promise((ok) => setTimeout(ok, 1500)); // busy or brief hiccup: try once more
    }

    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 500);
      try { msg = JSON.parse(text).error.message || msg; } catch {}
      return reply({ error: msg, status: res.status }, res.status === 429 || res.status === 529 ? 429 : 502, cors);
    }
    return new Response(text, { status: 200, headers: { ...cors, "content-type": "application/json" } });
  },
};

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Firebase-AppCheck",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function reply(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "content-type": "application/json" } });
}

// --- JWT checks (RS256), with the public keys cached for an hour ---
const jwksCache = new Map();

async function getKeys(url) {
  const hit = jwksCache.get(url);
  if (hit && hit.until > Date.now()) return hit.keys;
  const r = await fetch(url);
  if (!r.ok) throw new Error("sleutels ophalen mislukt");
  const keys = (await r.json()).keys || [];
  jwksCache.set(url, { keys, until: Date.now() + 3600_000 });
  return keys;
}

function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function verifyJwt(token, jwksUrl, checkClaims) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("token ontbreekt");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  if (header.alg !== "RS256") throw new Error("onverwacht token");
  const jwk = (await getKeys(jwksUrl)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("onbekende sleutel");
  const key = await crypto.subtle.importKey(
    "jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("ongeldige handtekening");
  const now = Math.floor(Date.now() / 1000);
  if (!(payload.exp > now - 30) || (payload.iat && payload.iat > now + 300)) throw new Error("token verlopen");
  if (!checkClaims(payload)) throw new Error("token hoort niet bij deze app");
  return payload;
}
