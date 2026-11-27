// Etapa 2: lê preço de cada produto (Playwright) e grava no SQLite; gera para-encurtar.txt.
//   npm run scrape -- <nicho> [N]      -> raspa os N primeiros ainda sem preço (padrão 20)
//   npm run scrape -- <nicho> links    -> só regera a lista para o encurtador a partir do banco
//   npm run scrape -- <nicho> importar -> casa a lista de afiliados com a do encurtador (linha a linha) e grava no banco
// <nicho> = chave de nichos.mjs (ex.: saude_beleza). Listas em temp/<nicho>.para-encurtar.txt e temp/<nicho>.afiliados.txt
import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { DATA, TEMP } from "./config.mjs";
import { NICHOS } from "./nichos.mjs";

const T = process.argv[2], modo = process.argv[3];
if (!NICHOS[T]) throw new Error(`uso: npm run scrape -- <nicho> [N|links|importar]. Nichos: ${Object.keys(NICHOS).join(", ")}`);
const PARA = TEMP + `${T}.para-encurtar.txt`, AFIL = TEMP + `${T}.afiliados.txt`;
const db = new DatabaseSync(DATA + NICHOS[T].banco);
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").map((s) => s.trim()).filter(Boolean) : []);

if (modo === "importar") {
  const urls = lines(PARA), aff = lines(AFIL);
  if (urls.length !== aff.length) throw new Error(`para-encurtar.txt tem ${urls.length} linhas e afiliados.txt tem ${aff.length}; precisam ser iguais`);
  if (aff.some((a) => !a.startsWith("https://"))) throw new Error("afiliados.txt tem linha que não começa com https://");
  const up = db.prepare(`UPDATE products SET affiliate_url=? WHERE url=?`);
  urls.forEach((u, i) => up.run(aff[i], u));
  writeFileSync(AFIL, "");
  console.log(`${aff.length} links de afiliado gravados`);
  process.exit();
}

// links prontos para o encurtador: raspados, com preço, sem afiliado. Não regrava se você já começou a colar afiliados.txt.
function gerarLinks() {
  if (lines(AFIL).length) return console.log("afiliados.txt já tem conteúdo: rode `npm run scrape -- " + T + " importar` antes de gerar nova lista.");
  const rows = db.prepare(`SELECT url FROM products WHERE scraped_at IS NOT NULL AND price IS NOT NULL AND affiliate_url IS NULL ORDER BY rowid`).all();
  writeFileSync(PARA, rows.map((r) => r.url).join("\n") + (rows.length ? "\n" : ""));
  if (!existsSync(AFIL)) writeFileSync(AFIL, "");
  console.log(`${rows.length} links em para-encurtar.txt`);
}
if (modo === "links") { gerarLinks(); process.exit(); }

const N = Number(modo) || 20;
const todo = db.prepare(`SELECT id,url FROM products WHERE scraped_at IS NULL ORDER BY rowid LIMIT ?`).all(N);

// ponytail: usa o Chromium já em cache do Playwright; se faltar, `npx playwright install chromium` e remova executablePath
const cache = `${homedir()}/.cache/ms-playwright`;
const dir = existsSync(cache) && readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().pop();
const executablePath = dir && `${cache}/${dir}/chrome-linux64/chrome`;

// Janela visível e perfil persistente (a verificação do ML, se pedida, fica registrada). Nada de disfarce de automação.
const ctx = await chromium.launchPersistentContext(DATA + "browser-profile", { headless: false, locale: "pt-BR", ...(executablePath && existsSync(executablePath) ? { executablePath } : {}) });
const page = ctx.pages()[0] ?? (await ctx.newPage());

const brl = (s) => { const m = s?.match(/([\d.]+) reais?(?: com (\d+) centavos?)?/); return m ? Number(m[1].replace(/\./g, "")) + Number(m[2] ?? 0) / 100 : null; };
const upd = db.prepare(`UPDATE products SET price_old=?, price=?, coupon=?, discount=?, scraped_at=? WHERE id=?`);
let ok = 0;
for (const { id, url } of todo) {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {}); // /p/ID redireciona para o slug
  if (/\/login|lgz/.test(page.url())) { console.log("O ML mandou para o login (sessão recusada). Parando; tente mais tarde, em lotes menores."); break; }
  const wall = (u) => /account-verification|captcha/.test(u);
  if (wall(page.url())) {
    console.log("O ML pediu verificação/captcha. Resolva você na janela (aguardo até 3 min)...");
    await page.waitForURL((u) => !wall(u.href), { timeout: 180_000 }).catch(() => {});
    if (wall(page.url())) { console.log("Verificação não concluída, parando."); break; }
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  }
  await page.waitForSelector(".ui-pdp-price", { timeout: 15_000 }).catch(() => {});
  const d = await page.evaluate(() => {
    const lab = (e) => e?.getAttribute("aria-label");
    const cur = document.querySelector(".ui-pdp-price__second-line .andes-money-amount:not(.andes-money-amount--previous)");
    return {
      old: lab(document.querySelector(".ui-pdp-price__main-container .andes-money-amount--previous")),
      cur: lab(cur),
      off: document.querySelector(".ui-pdp-price__second-line__label")?.innerText.replace(/\s+/g, " ").trim() ?? null,
    };
  });
  const price = brl(d.cur);
  if (price == null) { console.log("sem preço:", id, "| parou em:", page.url().slice(0, 90), "|", await page.title()); continue; } // fica sem scraped_at, tenta de novo na próxima
  upd.run(brl(d.old), price, /cupom/i.test(d.off ?? "") ? d.off : null, d.off, new Date().toISOString(), id);
  console.log(id, "R$", price, d.old ? `(antes ${brl(d.old)})` : "", d.off ?? "");
  ok++;
  gerarLinks();
  await page.waitForTimeout(4000 + Math.random() * 6000); // ritmo humano
}
await ctx.close();

console.log(`${ok} raspados agora`);
gerarLinks();
