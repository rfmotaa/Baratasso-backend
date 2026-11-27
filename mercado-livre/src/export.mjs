// Exporta os bancos dos nichos para frontend/produtos.json (o site lê esse arquivo). Só campos públicos.
//   npm run export
// Produtos sem link de afiliado ficam de fora (o botão "Comprar" nunca aponta para um link sem comissão).
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, renameSync } from "node:fs";
import { DATA } from "./config.mjs";
import { NICHOS } from "./nichos.mjs";

const SAIDA = new URL("../../frontend/produtos.json", import.meta.url).pathname;
const categorias = [];
for (const [chave, { nome, banco }] of Object.entries(NICHOS)) {
  const db = new DatabaseSync(DATA + banco);
  const produtos = db.prepare(`SELECT name AS nome, image_url AS imagem, price AS preco, price_old AS preco_antigo,
    discount AS desconto, affiliate_url AS link FROM products WHERE affiliate_url IS NOT NULL
    ORDER BY (source='mais_vendidos') DESC, rank`).all().map((p) => ({ ...p }));
  db.close();
  if (!produtos.length) throw new Error(`${chave}: nenhum produto com link de afiliado; produtos.json mantido`);
  categorias.push({ id: chave, nome, produtos });
}
writeFileSync(SAIDA + ".tmp", JSON.stringify({ atualizado: new Date().toISOString(), categorias }));
renameSync(SAIDA + ".tmp", SAIDA); // troca atômica: o site nunca vê arquivo pela metade
console.log(`produtos.json: ${categorias.map((c) => `${c.nome} ${c.produtos.length}`).join(" | ")}`);
