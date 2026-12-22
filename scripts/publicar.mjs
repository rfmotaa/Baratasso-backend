// Publica o site: commit e push só do produtos.json no repositório do frontend (a Vercel redeploya sozinha).
//   npm run publish            (ou: node scripts/publicar.mjs <pasta-do-repo> para testar em outro lugar)
// Não toca em outras alterações pendentes do site (index.html etc.). Sem mudança no JSON, não faz nada.
import { execFileSync } from "node:child_process";

const repo = process.argv[2] ?? new URL("../frontend", import.meta.url).pathname;
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();

git("add", "produtos.json");
if (!git("diff", "--cached", "--name-only", "--", "produtos.json")) { console.log("produtos.json sem mudanças; nada a publicar"); process.exit(0); }
git("commit", "-m", `ofertas ${new Date().toISOString().slice(0, 10)}`, "--", "produtos.json");
git("pull", "--rebase", "--quiet", "origin", "HEAD"); // se você mexeu no site (index.html etc.) por outro lado, sem isso o push seria recusado
git("push", "origin", "HEAD");
console.log("publicado: " + git("log", "-1", "--format=%h %s"));
