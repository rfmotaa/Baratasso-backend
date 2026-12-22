// Um nicho = uma categoria raiz do ML = um banco SQLite próprio (`banco`), com a tabela rotativa `products`.
// `categorias`: raiz primeiro, depois as subcategorias cujo ranking de mais vendidos entra no sorteio (IDs de GET /categories/{raiz}).
// Cada categoria custa ~20 itens no Apify (~US$ 0,03 por coleta). Para abrir um nicho novo, acrescente uma entrada e rode `npm run collect`.
// Produtos que não divulgamos (adultos/íntimos). Casa no título sem acento e sem maiúsculas; a coleta descarta antes de montar o mix de 100.
// Para bloquear mais um termo, acrescente aqui (cuidado com falsos positivos: "íntimo" sozinho barraria sabonete íntimo).
const PROIBIDOS = /camisinha|preservativ|lubrificante(?! ocular)|excitante|vibrador|masturbador|erotic|\bsexo\b|\banal\b/;
export const proibido = (titulo = "") => PROIBIDOS.test(titulo.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());

export const NICHOS = {
  saude_beleza: {
    nome: "Beleza e Cuidado Pessoal",
    banco: "saudeBeleza.db",
    categorias: [
      "MLB1246",                                                  // raiz (dela saem os 30 mais vendidos)
      "MLB455174", "MLB199407", "MLB1263", "MLB431646",           // Artefatos p/ Cabelo, Pele, Cabelo, Farmácia
      "MLB198312", "MLB1248", "MLB6284", "MLB278194",             // Higiene Pessoal, Maquiagem, Perfumes, Tratamentos de Beleza
    ],
    // Cortados em 25/11/2026: Depilação (MLB5383), Artigos p/ Cabeleireiros (MLB264751), Barbearia (MLB264787),
    // Manicure e Pedicure (MLB29884), Outros (MLB1275).
  },
};
