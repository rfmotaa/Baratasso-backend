// Gera os links de afiliado (meli.la) pelo gerador de links do ML e grava em products.affiliate_url.
//   npm run links                       -> todos os nichos, só produtos ainda sem link
//   npm run links -- saude_beleza       -> só um nicho
//   npm run links -- saude_beleza verificar -> reenvia TODOS e só compara com o que está salvo (não grava)
// Endpoint interno, não documentado (o mesmo da página /afiliados/linkbuilder), autenticado pelo cookie `ssid` da sua sessão.
// A chamada é idempotente: a mesma URL devolve o mesmo link. Se a sessão expirar (401), renove ML_SSID no .env.
import { DatabaseSync } from "node:sqlite";
import { DATA } from "./config.mjs";
import { NICHOS } from "./nichos.mjs";

const { ML_SSID, ML_TAG } = process.env;
if (!ML_SSID || !ML_TAG) throw new Error("ML_SSID e ML_TAG precisam estar no .env");
const ENDPOINT = "https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/linkbuilder/createLink";
const LOTE = 30, PAUSA_MS = 2000; // 30 = limite por chamada; pausa entre lotes para não parecer rajada
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Mínimo que o ML exige (testado): cookie ssid + content-type, origin e user-agent.
async function criarLinks(urls) {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.mercadolivre.com.br",
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
      cookie: `ssid=${ML_SSID}`,
    },
    body: JSON.stringify({ urls, tag: ML_TAG }),
  });
  if (r.status === 401) throw new Error("401: sessão do ML expirada. Copie o cookie `ssid` de um navegador logado para ML_SSID no .env");
  const txt = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${txt.slice(0, 150).replace(/\s+/g, " ")}`);
  return JSON.parse(txt).urls ?? [];
}

const alvo = process.argv[2] && process.argv[2] !== "verificar" ? process.argv[2] : null;
const verificar = process.argv.includes("verificar");
if (alvo && !NICHOS[alvo]) throw new Error(`nicho "${alvo}" não existe em nichos.mjs (${Object.keys(NICHOS).join(", ")})`);

for (const [chave, { banco }] of Object.entries(NICHOS)) {
  if (alvo && alvo !== chave) continue;
  const db = new DatabaseSync(DATA + banco);
  const rows = db.prepare(`SELECT url, affiliate_url FROM products ${verificar ? "" : "WHERE affiliate_url IS NULL"} ORDER BY rowid`).all();
  const total = db.prepare("SELECT COUNT(*) n FROM products").get().n;
  const grava = db.prepare("UPDATE products SET affiliate_url=? WHERE url=?");
  let ok = 0, igual = 0, diferente = 0, erro = 0;
  try {
    for (let i = 0; i < rows.length; i += LOTE) {
      const lote = rows.slice(i, i + LOTE);
      const porOrigem = new Map((await criarLinks(lote.map((r) => r.url))).map((u) => [u.origin_url, u]));
      for (const r of lote) {
        const link = porOrigem.get(r.url)?.short_url; // casa pela URL enviada, não pela ordem
        if (!link) { erro++; continue; }
        if (verificar) link === r.affiliate_url ? igual++ : (diferente++, console.log("diferente:", r.url.slice(-30), r.affiliate_url, "->", link));
        else { grava.run(link, r.url); ok++; }
      }
      if (i + LOTE < rows.length) await sleep(PAUSA_MS);
    }
  } catch (e) { console.error(`${chave}: ERRO ${e.message}`); process.exitCode = 1; }
  finally { db.close(); }
  console.log(verificar
    ? `${chave}: ${rows.length} verificados | iguais ${igual} | diferentes ${diferente} | sem resposta ${erro}`
    : `${chave}: ${ok}/${rows.length} links gerados | sem resposta ${erro}`);
  // sem link = produto fora do site e do envio; só aborta se faltar muito (ex.: IP de servidor bloqueado pelo ML)
  if (erro > total * 0.2 || diferente) process.exitCode = 1;
}
