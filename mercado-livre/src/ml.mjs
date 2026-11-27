// Auth do Mercado Livre, sem servidor. Uso:
//   npm run auth -- url                 -> imprime a URL de autorização
//   npm run auth -- token "<URL final>" -> troca o code por tokens (salva em tokens.json)
//   npm run auth -- test                -> users/me, trends, highlights
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { DATA } from "./config.mjs";

const { ML_CLIENT_ID: id, ML_CLIENT_SECRET: secret, ML_REDIRECT_URI: redirect } = process.env;
const API = "https://api.mercadolibre.com";
const FILE = DATA + "tokens.json"; // ponytail: arquivo local (gitignored); Postgres+criptografia só se virar multi-conta/servidor

async function oauth(params) {
  const r = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
  });
  const t = await r.json();
  if (!r.ok) throw new Error(`OAuth falhou (${r.status}): ${t.error ?? ""} ${t.message ?? ""}`); // nunca loga tokens
  // refresh token é de uso único: sobrescreve na hora
  writeFileSync(FILE, JSON.stringify({ ...t, expires_at: Date.now() + t.expires_in * 1000 }, null, 2), { mode: 0o600 });
  return t;
}

// Reutilizável pelo script de coleta: devolve token válido, renovando se faltar <5min.
export async function getToken() {
  let t = JSON.parse(readFileSync(FILE, "utf8"));
  if (t.expires_at - Date.now() < 5 * 60_000)
    t = await oauth({ grant_type: "refresh_token", refresh_token: t.refresh_token });
  return t.access_token;
}

const [cmd, arg] = process.argv.slice(2);

if (cmd === "url") {
  const state = randomBytes(16).toString("hex");
  writeFileSync(DATA + ".state", state);
  const q = new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: redirect, state, scope: "offline_access read" });
  console.log(`https://auth.mercadolivre.com.br/authorization?${q}`);
} else if (cmd === "token") {
  const u = new URL(arg);
  if (u.searchParams.get("state") !== readFileSync(DATA + ".state", "utf8")) throw new Error("state não confere, abortando");
  await oauth({ grant_type: "authorization_code", code: u.searchParams.get("code"), redirect_uri: redirect });
  console.log("OK: tokens salvos em tokens.json");
} else if (cmd === "test") {
  const token = await getToken();
  for (const p of ["/users/me", "/trends/MLB", "/highlights/MLB/category/MLB432825"]) {
    const r = await fetch(API + p, { headers: { Authorization: `Bearer ${token}` } });
    const b = await r.json().catch(() => ({}));
    console.log(r.status, p, r.ok ? "" : (b.code ?? b.error ?? ""));
  }
} else if (process.argv[1].endsWith("ml.mjs")) {
  console.log("uso: npm run auth -- url | token <URL> | test");
}
