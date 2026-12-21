// Envia produtos do banco para os grupos de WhatsApp via WAHA (https://waha.devlike.pro), com foto + legenda.
//   npm run wpp -- sessao                cria/inicia a sessão no WAHA e salva o QR em temp/qr.png para parear
//   npm run wpp -- grupos                 lista os grupos do número pareado (para pegar os ids @g.us)
//   npm run wpp -- teste                  envia uma mensagem simples ao 1º grupo configurado (confere se tudo funciona)
//   npm run wpp -- ensaio [nicho]         só imprime a próxima mensagem; não envia nem marca (fase 1: copiar e colar)
//   npm run wpp -- enviar [nicho]         envia 1 produto aos grupos do nicho e marca sent_at
//   npm run wpp -- loop [nicho]           envia um a cada X-Y min (aleatório), só dentro do horário, até acabar o dia
//     opções: --intervalo=5-20 (min)  --horario=8-22 (h)  --max=N (para após N envios)  --duracao=30 (para após N min)
//     padrões no .env: WPP_INTERVALO=10-15, WPP_HORARIO=8-22 (a opção na linha de comando vence)
// Config no .env da raiz (carregado por config.mjs). Biblioteca não oficial = risco de banimento: use número secundário (ver GUIDE.md).
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { DATA, TEMP } from "../mercado-livre/src/config.mjs";
import { NICHOS } from "../mercado-livre/src/nichos.mjs";
import { alertar } from "./alerta.mjs";

const { WAHA_API_KEY, WAHA_URL = "http://localhost:3000", WAHA_SESSION = "default", SITE_URL = "" } = process.env;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

async function waha(path, body) {
  const r = await fetch(WAHA_URL + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Api-Key": WAHA_API_KEY, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`WAHA ${path} -> HTTP ${r.status}: ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

const brl = (v) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2 });
// Formato do WhatsApp: *negrito*, ~riscado~. Sem linha de cupom (o Apify não traz cupom).
const TEMPLATES = [
  (p, n, l) => `🔥 *OFERTA IMPERDÍVEL: ${n}*\n\n${de(p)}Por: *${brl(p.price)}* 💥\n\n🛒 Compre aqui:\n${l}\n\n💻 Mais promoções no site:\n${SITE_URL}`,
  (p, n, l) => `🚨 *${n} COM DESCONTO!*\n\n${de(p)}🔥 Por apenas: *${brl(p.price)}*\n\n🛒 Garanta o seu:\n${l}\n\n💻 Confira todas as promoções no site!\n${SITE_URL}`,
  (p, n, l) => `⚡ *OFERTA RELÂMPAGO: ${n}*\n\nO preço caiu! 👀\n\n${de(p)}✅ Por: *${brl(p.price)}*\n\n⏳ Aproveite enquanto o preço estiver disponível!\n\n🛒 Comprar agora:\n${l}\n\n💻 Confira todas as promoções no site!\n${SITE_URL}`,
  (p, n, l) => `👀 *ACHADINHO DO DIA: ${n}*\n\nOlha esse preço! 🔥\n\n${de(p)}💥 Por: *${brl(p.price)}*\n\nVale conferir antes que o preço mude!\n\n🛍️ Link da oferta:\n${l}\n\n💻 Confira todas as promoções no site!\n${SITE_URL}`,
];
const de = (p) => (p.price_old ? `De: ~${brl(p.price_old)}~\n` : "");
export const mensagem = (p) => {
  const nome = p.name.length > 80 ? p.name.slice(0, 77).trimEnd() + "..." : p.name;
  return TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)](p, nome, p.affiliate_url);
};

// A foto do ML vem em webp e o WAHA exige JPEG (sem conversão automática): converte com ffmpeg.
async function fotoJpeg(url) {
  const webp = Buffer.from(await (await fetch(url)).arrayBuffer());
  const jpg = execFileSync("ffmpeg", ["-loglevel", "error", "-i", "pipe:0", "-q:v", "2", "-f", "mjpeg", "pipe:1"], { input: webp, maxBuffer: 20e6 });
  return jpg.toString("base64");
}

const grupos = (chave) => (process.env["GRUPOS_" + chave.toUpperCase()] ?? "").split(",").map((s) => s.trim()).filter(Boolean);

// Escolhe um produto ainda não enviado (aleatório, para misturar mais vendidos e descontos) com link de afiliado.
function proximo(chave) {
  const db = new DatabaseSync(DATA + NICHOS[chave].banco);
  const p = db.prepare("SELECT * FROM products WHERE sent_at IS NULL AND affiliate_url IS NOT NULL ORDER BY RANDOM() LIMIT 1").get();
  return { db, p };
}

async function enviarUm(chave, { seco = false } = {}) {
  const { db, p } = proximo(chave);
  try {
    if (!p) return false;
    const texto = mensagem(p);
    if (seco) { console.log(`--- ${p.name}\n(foto: ${p.image_url})\n\n${texto}\n`); return true; }
    const ids = grupos(chave);
    if (!ids.length) throw new Error(`nenhum grupo em GRUPOS_${chave.toUpperCase()} no .env (rode: npm run wpp -- grupos)`);
    const file = { mimetype: "image/jpeg", filename: "oferta.jpg", data: await fotoJpeg(p.image_url) };
    for (const chatId of ids) {
      await waha(`/api/${WAHA_SESSION}/presence`, { chatId, presence: "typing" }); // "digitando…" antes de enviar, como pessoa
      await sleep(rand(2000, 5000));
      await waha("/api/sendImage", { session: WAHA_SESSION, chatId, file, caption: texto });
      await waha(`/api/${WAHA_SESSION}/presence`, { chatId, presence: "paused" }).catch(() => {});
      await sleep(rand(3000, 8000)); // pausa entre grupos
    }
    db.prepare("UPDATE products SET sent_at=? WHERE id=?").run(new Date().toISOString(), p.id); // só marca depois de enviar
    console.log(`${new Date().toLocaleTimeString("pt-BR")} enviado a ${ids.length} grupo(s): ${p.name.slice(0, 60)}`);
    return true;
  } finally { db.close(); }
}

const args = process.argv.slice(2);
const [cmd] = args, alvo = args[1]?.startsWith("--") ? undefined : args[1];
const opt = (nome) => args.find((a) => a.startsWith(`--${nome}=`))?.split("=")[1];
const faixa = (txt, padrao) => { const [a, b] = (txt ?? padrao).split("-").map(Number); if (!(b >= a)) throw new Error(`faixa inválida "${txt}" (use ex.: 5-20)`); return [a, b]; };
const INTERVALO = faixa(opt("intervalo") ?? process.env.WPP_INTERVALO, "10-15"); // minutos entre envios
const HORARIO = faixa(opt("horario") ?? process.env.WPP_HORARIO, "8-22");         // janela do dia (horas)
const nichos = alvo ? [alvo] : Object.keys(NICHOS);
if (alvo && !NICHOS[alvo]) throw new Error(`nicho "${alvo}" não existe (${Object.keys(NICHOS).join(", ")})`);

if (import.meta.main) {
  if (!WAHA_API_KEY && cmd !== "ensaio") throw new Error("WAHA_API_KEY ausente: preencha o .env da raiz (modelo: .env.example)");
  if (cmd === "sessao") {
    const estado = () => waha(`/api/sessions/${WAHA_SESSION}`).catch(() => null);
    let s = await estado();
    if (!s) { await waha("/api/sessions", { name: WAHA_SESSION }); console.log(`sessão "${WAHA_SESSION}" criada`); s = await estado(); }
    if (s?.status === "STOPPED") { await waha(`/api/sessions/${WAHA_SESSION}/start`, {}); console.log("sessão iniciada"); } // nesta versão a criação não inicia sozinha
    for (let i = 0; i < 40; i++) { // até ~2 min (o QR expira e é renovado)
      s = await estado();
      if (s?.status === "WORKING") { console.log("pareado e funcionando:", s.me?.pushName ?? "", s.me?.id ?? ""); break; }
      if (s?.status === "SCAN_QR_CODE") {
        const r = await fetch(`${WAHA_URL}/api/${WAHA_SESSION}/auth/qr`, { headers: { "X-Api-Key": WAHA_API_KEY, Accept: "image/png" } });
        if (r.ok) { mkdirSync(TEMP, { recursive: true }); writeFileSync(TEMP + "qr.png", Buffer.from(await r.arrayBuffer())); console.log(`status SCAN_QR_CODE: abra ${TEMP}qr.png e leia com o WhatsApp (Aparelhos conectados)`); }
      } else console.log("status:", s?.status ?? "?");
      if (s?.status === "FAILED") throw new Error("sessão FAILED: rode `npm run waha:stop` e `npm run waha`, depois tente de novo");
      await sleep(3000);
    }
  } else if (cmd === "grupos") {
    const grupos = await waha(`/api/${WAHA_SESSION}/groups?exclude=participants`); // NOWEB devolve objeto {id: grupo}; WEBJS, lista
    for (const g of Array.isArray(grupos) ? grupos : Object.values(grupos)) console.log(g.id?._serialized ?? g.id ?? g.JID ?? JSON.stringify(g), "|", g.subject ?? g.name ?? g.Name ?? ""); // WEBJS devolve id como objeto {_serialized}
  } else if (cmd === "teste") {
    const chatId = nichos.flatMap(grupos)[0]; if (!chatId) throw new Error("configure GRUPOS_* no .env");
    await waha("/api/sendText", { session: WAHA_SESSION, chatId, text: "✅ Teste do Baratasso: automação conectada." });
    console.log("teste enviado a", chatId);
  } else if (cmd === "ensaio") {
    for (const c of nichos) if (!(await enviarUm(c, { seco: true }))) console.log(`${c}: nada a enviar`);
  } else if (cmd === "enviar") {
    for (const c of nichos) if (!(await enviarUm(c))) console.log(`${c}: todos já enviados hoje`);
  } else if (cmd === "loop") {
    const max = Number(opt("max") ?? Infinity), fim = Date.now() + Number(opt("duracao") ?? Infinity) * 60_000;
    console.log(`loop: intervalo ${INTERVALO.join("-")} min, horário ${HORARIO.join("h-")}h${max < Infinity ? `, máx ${max} envios` : ""}${fim < Infinity ? `, duração ${opt("duracao")} min` : ""}`);
    let n = 0;
    const falhou = async (e) => { await alertar("envio no WhatsApp (loop)", e); throw e; }; // avisa e deixa o systemd reiniciar o loop
    parar: for (const c of nichos) { // um nicho por vez, para o ritmo valer por grupo
      for (;;) {
        if (n >= max || Date.now() >= fim) break parar;
        const h = new Date().getHours();
        if (h < HORARIO[0] || h >= HORARIO[1]) { console.log("fora do horário; aguardando 10 min"); await sleep(Math.min(600_000, Math.max(0, fim - Date.now()))); continue; }
        if (!(await enviarUm(c).catch(falhou))) { console.log(`${c}: acabaram os produtos do dia`); break; }
        n++;
        const espera = rand(...INTERVALO) * 60_000;
        if (n >= max || Date.now() + espera >= fim) break parar; // não espera à toa se o próximo cairia fora do limite
        console.log(`próximo em ${Math.round(espera / 6000) / 10} min`);
        await sleep(espera);
      }
    }
    console.log(`loop encerrado: ${n} envio(s)`);
  } else console.log("uso: npm run wpp -- sessao | grupos | teste | ensaio [nicho] | enviar [nicho] | loop [nicho]");
}
