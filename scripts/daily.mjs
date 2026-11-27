// Rotina diária, em sequência. Para no primeiro passo que falhar (os seguintes dependem dele). Uso: npm run daily
// Cron (ver GUIDE.md): 0 7 * * * cd <projeto> && npm run -s daily >> daily.log 2>&1
import { spawnSync } from "node:child_process";

const PASSOS = [
  ["1/4 coleta de produtos e preços (Apify)", "mercado-livre/src/collect.mjs"],
  ["2/4 links de afiliado (linkbuilder)", "mercado-livre/src/linkbuilder.mjs"],
  ["3/4 exportar vitrine (frontend/produtos.json)", "mercado-livre/src/export.mjs"],
  ["4/4 publicar o site (commit + push do produtos.json)", "scripts/publicar.mjs"],
  // próximos: mensagens, envio no WhatsApp (ainda não existem)
];

const t0 = Date.now(), stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
console.log(`\n=== rotina diária ${stamp()} ===`);
for (const [nome, script] of PASSOS) {
  console.log(`\n--- ${nome} ---`);
  const r = spawnSync("node", ["--no-warnings", script], { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`\nFALHOU em "${nome}" (código ${r.status}). Passos seguintes não rodaram.`);
    process.exit(r.status ?? 1);
  }
}
console.log(`\n=== concluída em ${Math.round((Date.now() - t0) / 1000)}s ===`);
