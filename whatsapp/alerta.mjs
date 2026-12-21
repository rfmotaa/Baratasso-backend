// Avisa no seu WhatsApp pessoal quando algo falha (rotina diária ou envio). Nunca lança erro.
//   .env: ALERTA_WPP = seu número com DDI+DDD, só dígitos (ex.: 5511999999999)
//   node whatsapp/alerta.mjs "texto"    -> manda um aviso de teste
// Usa o próprio WAHA: se for o WAHA/WhatsApp que caiu, o aviso não sai (o erro fica no log/journalctl).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { TEMP } from "../mercado-livre/src/config.mjs";

const ARQ = TEMP + "alertas.json"; // quando cada origem avisou pela última vez (evita spam se falhar a cada 10 min)

export async function alertar(origem, erro, { cooldownMin = 60 } = {}) {
  const { ALERTA_WPP, WAHA_API_KEY, WAHA_URL = "http://localhost:3000", WAHA_SESSION = "default" } = process.env;
  try {
    if (!ALERTA_WPP) throw new Error("ALERTA_WPP não configurado no .env");
    let vistos = {};
    try { vistos = JSON.parse(readFileSync(ARQ, "utf8")); } catch { /* primeira vez */ }
    if (Date.now() - (vistos[origem] ?? 0) < cooldownMin * 60_000) return false;
    const detalhe = (erro instanceof Error ? erro.message : String(erro)).trim().slice(-700);
    const text = `⚠️ *Baratasso: erro em ${origem}*\n${new Date().toLocaleString("pt-BR")}\n\n${detalhe}`;
    const r = await fetch(WAHA_URL + "/api/sendText", {
      method: "POST",
      headers: { "X-Api-Key": WAHA_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ session: WAHA_SESSION, chatId: `${ALERTA_WPP}@c.us`, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`WAHA HTTP ${r.status}`);
    vistos[origem] = Date.now();
    mkdirSync(TEMP, { recursive: true });
    writeFileSync(ARQ, JSON.stringify(vistos));
    return true;
  } catch (e) { console.error("alerta não enviado:", e.message); return false; }
}

if (import.meta.main) console.log((await alertar("teste", process.argv[2] ?? "mensagem de teste", { cooldownMin: 0 })) ? "alerta enviado" : "alerta NÃO enviado");
