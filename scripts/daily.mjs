// Rotina diária, em sequência. Para no primeiro passo que falhar (os seguintes dependem dele) e avisa no WhatsApp (ALERTA_WPP).
// Uso: npm run daily
// Cron (ver GUIDE.md): 0 7 * * * cd <projeto> && npm run -s daily >> daily.log 2>&1
import { spawn } from "node:child_process";
import { alertar } from "../whatsapp/alerta.mjs";

const PASSOS = [
  ["1/4 coleta de produtos e preços (Apify)", "mercado-livre/src/collect.mjs"],
  ["2/4 links de afiliado (linkbuilder)", "mercado-livre/src/linkbuilder.mjs"],
  ["3/4 exportar vitrine (frontend/produtos.json)", "mercado-livre/src/export.mjs"],
  ["4/4 publicar o site (commit + push do produtos.json)", "scripts/publicar.mjs"],
  // próximos: mensagens, envio no WhatsApp (ainda não existem)
];

// Roda o passo mostrando a saída ao vivo e guarda o final dela para descrever o erro no aviso.
const rodar = (script) => new Promise((ok) => {
  let fim = "";
  const f = spawn("node", ["--no-warnings", script], { stdio: ["inherit", "pipe", "pipe"] });
  for (const [origem, destino] of [[f.stdout, process.stdout], [f.stderr, process.stderr]])
    origem.on("data", (d) => { destino.write(d); fim = (fim + d).slice(-1500); });
  f.on("error", (e) => ok({ code: 1, fim: e.message }));
  f.on("close", (code) => ok({ code, fim }));
});

const t0 = Date.now(), stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
console.log(`\n=== rotina diária ${stamp()} ===`);
for (const [nome, script] of PASSOS) {
  console.log(`\n--- ${nome} ---`);
  const { code, fim } = await rodar(script);
  if (code !== 0) {
    console.error(`\nFALHOU em "${nome}" (código ${code}). Passos seguintes não rodaram.`);
    await alertar(`rotina diária, passo ${nome}`, `código ${code}\n${fim}`);
    process.exit(code ?? 1);
  }
}
console.log(`\n=== concluída em ${Math.round((Date.now() - t0) / 1000)}s ===`);
