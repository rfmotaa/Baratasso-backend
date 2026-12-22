// Coleta diária via Apify: para cada nicho, grava no banco do nicho a lista do dia (preço incluso), substituindo a de ontem.
//   npm run collect                 -> todos os nichos de nichos.mjs
//   npm run collect -- saude_beleza -> só um nicho
// Mix por nicho: 100 itens = 30% mais vendidos + 70% maiores descontos entre os mais vendidos das subcategorias.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { DATA } from "./config.mjs";
import { NICHOS, proibido } from "./nichos.mjs";

const BEST = 30, DEAL = 70, MAX_ITEMS = 300, MAX_USD = 1; // MAX_USD: teto de custo por execução no Apify
const ACTOR = "gangary~mercado-livre-best-sellers-scraper";
if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN ausente no .env");

// Chamada síncrona (o Apify espera até 300 s). ponytail: se estourar, trocar por run assíncrono + polling.
async function apify(input) {
  const r = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?maxTotalChargeUsd=${MAX_USD}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!r.ok) throw new Error(`Apify HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
const desconto = (i) => (i.originalPrice > i.price ? Math.round(100 * (1 - i.price / i.originalPrice)) : 0);

const alvo = process.argv[2];
if (alvo && !NICHOS[alvo]) throw new Error(`nicho "${alvo}" não existe em nichos.mjs (${Object.keys(NICHOS).join(", ")})`);

async function coletar(chave, { categorias, banco }) {
  const items = await apify({ mode: "best-sellers", categoryIds: categorias, maxItems: MAX_ITEMS });
  if (!Array.isArray(items)) throw new Error("resposta inesperada do Apify");
  // guarda o bruto (já pago) para analisar/ajustar a seleção sem gastar de novo
  mkdirSync(DATA + "raw", { recursive: true });
  writeFileSync(`${DATA}raw/${chave}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(items));
  const erros = items.filter((i) => i.error).length;

  // Pool sem repetição (o mesmo produto aparece no ranking da raiz e da subcategoria); a raiz entra primeiro.
  const pool = new Map();
  const vetados = items.filter((i) => !i.error && proibido(i.title)).length;
  const validos = items.filter((i) => !i.error && i.price != null && !proibido(i.title)).sort((a, b) => (b.categoryId === categorias[0]) - (a.categoryId === categorias[0]) || a.position - b.position);
  for (const i of validos) { const k = i.productId ?? i.itemId; if (!pool.has(k)) pool.set(k, i); }
  // trava: se o actor falhou/bloqueou e veio pouco, NÃO apaga o banco de ontem
  if (pool.size < (BEST + DEAL) / 2) throw new Error(`só ${pool.size} itens válidos (${erros} com erro); banco de ontem mantido`);

  // 30%: mais vendidos (top da raiz, depois revezando pelas subcategorias)
  const porCat = {};
  for (const i of pool.values()) (porCat[i.categoryId] ??= []).push(i);
  const best = (porCat[categorias[0]] ?? []).slice(0, BEST);
  for (let n = 0; best.length < BEST && n < 20; n++)
    for (const c of categorias.slice(1)) { const i = porCat[c]?.[n]; if (i && best.length < BEST && !best.includes(i)) best.push(i); }
  // 70%: maiores descontos do que sobrou (preço original > preço atual)
  const deals = [...pool.values()].filter((i) => !best.includes(i) && desconto(i) > 0)
    .sort((a, b) => desconto(b) - desconto(a) || a.position - b.position).slice(0, DEAL);
  const rows = [...best.map((i) => ({ i, src: "mais_vendidos" })), ...deals.map((i) => ({ i, src: "desconto" }))];

  // Renovação diária: o banco do nicho guarda só o que será enviado hoje.
  const db = new DatabaseSync(DATA + banco);
  db.exec("BEGIN");
  try {
    db.exec("DROP TABLE IF EXISTS products");
    db.exec(`CREATE TABLE products (
      id TEXT PRIMARY KEY, name TEXT, image_url TEXT, url TEXT, source TEXT, category TEXT, rank INTEGER,
      price_old REAL, price REAL, coupon TEXT, discount TEXT,   -- price = preço sem cupom (como vem do actor)
      affiliate_url TEXT, scraped_at TEXT, sent_at TEXT, collected_at TEXT)`);
    const ins = db.prepare("INSERT INTO products (id,name,image_url,url,source,category,rank,price_old,price,discount,scraped_at,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
    const now = new Date().toISOString();
    for (const { i, src } of rows) {
      const d = desconto(i);
      ins.run(i.productId ?? i.itemId, i.title, i.thumbnail, i.url, src, i.categoryId, i.position, d ? i.originalPrice : null, i.price, d ? `${d}% OFF` : null, i.scrapedAt ?? now, now);
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; } finally { db.close(); }
  console.log(`${chave}: ${best.length} mais vendidos + ${deals.length} maiores descontos = ${rows.length}/${BEST + DEAL} | pool ${pool.size} (${items.length} brutos, ${erros} com erro, ${vetados} vetados)`);
}

for (const [chave, nicho] of Object.entries(NICHOS)) {
  if (alvo && alvo !== chave) continue;
  try { await coletar(chave, nicho); } // um nicho que falha não derruba os outros
  catch (e) { console.error(`${chave}: ERRO ${e.message}`); process.exitCode = 1; }
}
