# Baratasso

Objetivo é criar uma operação para ganhar dinheiro com vendas de produtos via link de afiliado no Mercado Livre. 

A operação vai contar com grupos de WhatsApp criados e gerenciados por mim, lá serão enviadas as promoções individuais a cada ~10min. Todos os produtos também vão ficar em uma vitirne virtual. Sempre com link de afiliado para o ML.

# Dados

**Conta no WhatsApp**: +55 11 926615389
**Nome**: Baratasso
**Site**: Hospedar gratuitamente na Vercel
**Repositório**: Criar no GitHub

# Arquitetura

Três partes independentes, ligadas pelo banco SQLite. **Dois repositórios git:** `frontend/` tem o seu próprio (é o que a Vercel publica, só o site); a raiz tem outro com `mercado-livre/`, `scripts/` e docs, e ignora `frontend/`.

```
mercado-livre/   busca de produtos (Apify) e links de afiliado (linkbuilder do ML); grava no SQLite
  src/           collect.mjs (coleta diária via Apify), linkbuilder.mjs (links de afiliado), export.mjs (gera o produtos.json do site), nichos.mjs (nichos e categorias),
                 config.mjs (caminhos/.env); obsoletos: scrape.mjs (Playwright) e ml.mjs (OAuth da API do ML)
  data/          saudeBeleza.db (um banco por nicho), raw/ (resposta bruta do Apify), tokens.json (OAuth antigo); fora do git
frontend/        site vitrine, REPOSITÓRIO PRÓPRIO ligado à Vercel (frontend/.git): index.html (lê produtos.json), produtos.json (gerado pela rotina), logo.png
whatsapp/        envio nos grupos via WAHA: docker-compose.yml, enviar.mjs (config no .env da raiz)
scripts/daily.mjs   rotina diária: roda os passos em sequência (npm run daily)
temp/              arquivos manuais/temporários (fora do git); hoje só legado dos testes
.env               segredos: APIFY_TOKEN, ML_SSID, ML_TAG (+ ML_CLIENT_* do OAuth antigo); fora do git, modelo em .env.example
```

## Banco: um SQLite por nicho, com tabela rotativa

Cada nicho do ML tem **o seu próprio banco** (ex.: `mercado-livre/data/saudeBeleza.db`), com uma tabela `products` de mesmo esquema em todos. A tabela é renovada **todo dia**: a coleta apaga a de ontem e grava só o que será enviado hoje. Se o Apify falhar e vierem poucos itens, a coleta aborta **sem apagar** a tabela de ontem. Um nicho que falha não derruba os outros.

| Coluna | Origem |
|---|---|
| `id`, `name`, `image_url`, `category`, `rank` | Apify (`productId`, `title`, `thumbnail`, `categoryId`, `position`) |
| `url`, `source` | `url` canônica do actor; `source` = `mais_vendidos` ou `desconto` |
| `price_old`, `price`, `discount`, `scraped_at` | Apify (`originalPrice`, `price`, `discountPct`, `scrapedAt`); `price` é o preço **sem cupom**; `coupon` fica vazio |
| `affiliate_url` | `linkbuilder.mjs` (automático, endpoint de links do ML) |
| `sent_at`, `collected_at` | envio no WhatsApp (futuro) e data da coleta |

**Abrir um nicho novo:** acrescentar uma linha em `mercado-livre/src/nichos.mjs` (a chave identifica o nicho; `categorias` é a raiz do ML seguida das subcategorias; `banco` é o arquivo SQLite) e rodar `npm run collect`. As subcategorias saem de `GET https://api.mercadolibre.com/categories/{raiz}` (campo `children_categories`).

## Comandos (na raiz do projeto)

| Comando | O que faz |
|---|---|
| `npm run collect` ou `npm run collect -- saude_beleza` | Coleta e renova o banco de todos os nichos, ou só o do nicho |
| `npm run links` ou `npm run links -- saude_beleza` | Gera o link de afiliado dos produtos que ainda não têm |
| `npm run links -- saude_beleza verificar` | Reenvia todos e só compara com o banco (não grava) |
| `npm run export` | Gera `frontend/produtos.json` a partir dos bancos (só produtos com link de afiliado) |
| `npm run publish` | Commit e push só do `frontend/produtos.json` (a Vercel redeploya); sem mudança, não faz nada |
| `npm run waha` / `npm run waha:stop` | Sobe/para o WAHA (Docker) lendo o `.env` da raiz |
| `npm run wpp -- grupos \| teste \| ensaio \| enviar \| loop` | Envio no WhatsApp via WAHA (ver seção 4): `ensaio` só imprime a mensagem, `loop` envia 1 produto a cada X-Y min aleatórios dentro do horário. Padrão 10-15 min e 8h-22h (`WPP_INTERVALO` e `WPP_HORARIO` no `.env`); opções `--intervalo=5-20 --horario=8-22 --max=N --duracao=MIN`; ex. de teste: `npm run wpp -- loop saude_beleza --intervalo=5-20 --duracao=30` |
| `npm run daily` | **Rotina diária completa**: coleta, links, exportação e publicação do site, parando no primeiro erro |
| `npm run scrape ...` | Obsoleto (Playwright/importação manual); preço vem do Apify e links do linkbuilder |

## Rotina diária (`npm run daily`)

Na raiz do projeto:

```
npm run daily
```

**Pré-requisitos**
- Node 22 ou superior (usa o `node:sqlite` embutido). A rotina não precisa de `npm install`.
- `.env` com `APIFY_TOKEN`, `ML_SSID` (cookie `ssid` da sua sessão logada no ML) e `ML_TAG` (sua etiqueta de afiliado). Modelo em `.env.example`.

**O que faz, em ordem** (para no primeiro erro; os passos seguintes não rodam):
1. `collect.mjs`: chama o Apify, escolhe os 100 produtos (30 mais vendidos + 70 maiores descontos) e **recria** a tabela `products` de cada nicho. Leva cerca de 2 minutos e custa ~US$ 0,29 (estimativa, a medir).
2. `linkbuilder.mjs`: gera o link de afiliado de cada produto, em lotes de 30.
3. `export.mjs`: grava `frontend/produtos.json` (uma categoria por aba: nome, foto, preços, desconto e link de afiliado do botão Comprar). 
4. `scripts/publicar.mjs`: faz commit e push só do `produtos.json` no repositório do site (`frontend/`); a Vercel redeploya sozinha. Outras alterações pendentes do site não entram. Exige que o `git push` do `frontend/` já funcione sem pedir senha (SSH ou credencial salva).

**Se falhar**
- Coleta falhou (Apify fora do ar, token inválido, poucos itens): o banco de ontem fica intacto e os links não rodam.
- Links falharam com 401: o `ML_SSID` expirou. Renove no `.env` e rode só `npm run links`; os produtos já coletados são mantidos.
- Para conferir os links sem gastar nada: `npm run links -- saude_beleza verificar`.

**Atenção:** rodar `npm run daily` duas vezes no mesmo dia paga o Apify duas vezes e recria o banco. Para refazer só os links, use `npm run links`.

Para rodar todo dia (`crontab -e`, computador ligado no horário; ainda **não instalado**):

```
0 7 * * * cd /home/rfmota/Desktop/2026/Produtos/Baratasso && npm run -s daily >> daily.log 2>&1
```

# Passos da operação

## 1. Obtenção de anúncios

Busco no Mercado Livre de acordo com o nicho escolhido os produtos. Para cada produto salvo seus dados + gero link de afiliado.

- `https://www.mercadolivre.com.br/mais-vendidos `
- `https://www.mercadolivre.com.br/c/beleza-e-cuidado-pessoal#menu=categories`

- `https://www.mercadolivre.com.br/afiliados/linkbuilder#hub`

> Ponto de verificação se é possível realizar possível automação para obtenção de dados, geração de link de afiliado e salvamento na nossa base de dados, por enquanto, manual. *(Resolvido abaixo: dados pelo Apify e links pelo linkbuilder.)*

### Resultado da verificação (25/11/2026)

**A API oficial do ML não serve:** o app é `not_certified`, e `/sites/MLB/search`, `/items`, `/products/{id}/items` e afins respondem 403 (`/products/{id}` e `/highlights` respondem, mas sem preço). Scraping próprio com Playwright é barrado pelo ML depois de poucas páginas (captcha e login). Detalhes dos testes ficaram no histórico do projeto.

**Solução adotada: Apify.** Actor [`gangary/mercado-livre-best-sellers-scraper`](https://apify.com/gangary/mercado-livre-best-sellers-scraper) (comunidade; primeira versão em 18/10/2026; poucos usuários). Chamada síncrona `POST https://api.apify.com/v2/acts/gangary~mercado-livre-best-sellers-scraper/run-sync-get-dataset-items` com `Authorization: Bearer $APIFY_TOKEN` (no `.env`) e teto de custo `maxTotalChargeUsd`.

| Input | Valor usado |
|---|---|
| `mode` | `best-sellers` (top 20 por categoria; o modo `deals` não filtra por categoria e não serve para o nicho) |
| `categoryIds` | raiz + 8 subcategorias do nicho (`nichos.mjs`); cortadas: Depilação, Artigos para Cabeleireiros, Barbearia, Manicure e Pedicure, Outros |
| `maxItems` | 300 (máximo do actor: 500) |

Campos devolvidos usados: `position`, `productId`/`itemId`, `title`, `url`, `price`, `originalPrice`, `discountPct`, `thumbnail`, `categoryId`, `scrapedAt`, `error`. `price` vem **sem cupom** (conferido contra a página: o cupom baixa o preço ainda mais, e o actor não traz o campo).

**Mix por nicho: 100 itens = 30% mais vendidos + 70% maiores descontos.** Do pool deduplicado de ~230 produtos (os mais vendidos das categorias do nicho; com 14 categorias foram ~230, com as 9 atuais a estimativa é ~160, a medir):
- **30 mais vendidos:** top da categoria raiz e, se faltar, revezamento pelas subcategorias.
- **70 maiores descontos:** do restante, `originalPrice > price`, ordenados por desconto. Ou seja, são produtos populares **e** com desconto.
- Trava: se vierem menos de 50 itens válidos, a coleta aborta sem apagar o banco de ontem.

**Custo e tempo:** a primeira coleta (14 categorias) trouxe 255 itens brutos em 99 s, sem erro. Preço do actor: US$ 1,50 por 1.000 itens + US$ 0,02 por execução, ou cerca de US$ 0,40 por dia. Com as 9 categorias atuais (~180 itens) a estimativa cai para **~US$ 0,29 por dia, perto de US$ 9 por mês** (ainda não medido); **conferir o gasto real no console do Apify**. A resposta bruta de cada coleta fica em `mercado-livre/data/raw/`.

**Riscos:** actor de um único mantenedor, que pode quebrar quando o ML mudar; scraping pode violar os termos de uso do ML (risco assumido); `originalPrice` é o "preço antes" mostrado pelo ML e pode estar inflado (há descontos de 70% ou mais para revisar); parte dos itens do ranking não é estritamente do nicho (papel higiênico, organizadores).

**Link de afiliado: automático (`linkbuilder.mjs`).** O gerador de links do ML usa um endpoint interno, **não documentado**: `POST https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/linkbuilder/createLink`, corpo `{"urls": [...], "tag": "<etiqueta>"}`.
- **Mínimo exigido (testado):** cookie `ssid` da sessão logada e os headers `content-type`, `origin` e `user-agent`. O token CSRF não é necessário.
- **Limite:** 30 URLs por chamada; o script envia lotes de 30 com pausa de 2 s.
- **Resposta:** `short_url` (`meli.la/...`) e `origin_url`, por onde o link é casado com o produto (não pela ordem).
- **Idempotente:** a mesma URL devolve o mesmo link, então reprocessar é seguro. Os 100 links gerados à mão foram conferidos contra o ML: 100 iguais.
- **Cuidados:** `ML_SSID` e `ML_TAG` ficam no `.env`. O `ssid` expira em prazo desconhecido; quando expirar a resposta é 401 e o script avisa para renová-lo (copiar o cookie de um navegador logado). Trate o `ssid` como senha: ele equivale à sua sessão. Cada link também entra numa lista de favoritos da conta. O uso automatizado de um endpoint não documentado pode contrariar as regras do programa de afiliados, com risco para a conta.

Um link montado à mão com `matt_tool`/`matt_word` nunca foi confirmado e não é usado.

## 2. Script de mensagem

Para cada produto, gerar um script de mensagem com base nas que já tenho:

'''
🔥 **OFERTA IMPERDÍVEL: [NOME DO PRODUTO]**

De: ~~R$ [PREÇO ORIGINAL]~~  
Por: **R$ [PREÇO ATUAL]** 💥

🎟️ **Cupom:** [INSIRA O CUPOM AQUI]

🛒 Compre aqui:  
[LINK DE AFILIADO]

💻 Confira todas as promoções no site!
[LINK DO SITE]
'''

'''
🚨 **[NOME DO PRODUTO] COM DESCONTO!**

💰 De: ~~R$ [PREÇO ORIGINAL]~~  
🔥 Por apenas: **R$ [PREÇO ATUAL]**

🏷️ Cupom de desconto: **[CÓDIGO DO CUPOM]**

👉 Aplique o cupom antes de finalizar a compra!

🛒 Garanta o seu:  
[LINK DE AFILIADO]

💻 Confira todas as promoções no site!
[LINK DO SITE]
'''

'''
⚡ **OFERTA RELÂMPAGO: [NOME DO PRODUTO]**

O preço caiu! 👀

❌ De: ~~R$ [PREÇO ORIGINAL]~~  
✅ Por: **R$ [PREÇO ATUAL]**

🎟️ Cupom: [CÓDIGO DO CUPOM]

⏳ Aproveite enquanto o preço estiver disponível!

🛒 Comprar agora:  
[LINK DE AFILIADO]

💻 Confira todas as promoções no site!
[LINK DO SITE]
'''

'''
👀 **ACHADINHO DO DIA: [NOME DO PRODUTO]**

Olha esse preço! 🔥

💸 De: ~~R$ [PREÇO ORIGINAL]~~  
💥 Por: **R$ [PREÇO ATUAL]**

🎫 Cupom disponível: [CÓDIGO DO CUPOM]

Vale conferir antes que o preço mude!

🛍️ Link da oferta:  
[LINK DE AFILIADO]

💻 Confira todas as promoções no site!
[LINK DO SITE]
'''

Ao fim, com todos os produtos + mensagem, começar a mandar a cada 10min, e colocar todos no website vitrine. Dados salvos em sqlite. Apagados posteriormente com a rotação do website, fica apenas na máquina.

## 3. Website

- `https://baratasso.vercel.app/`

O site (`frontend/`) é uma página estática única, sem framework: o `index.html` lê o `produtos.json` e monta uma aba por categoria (hoje só Beleza e Cuidado Pessoal). Nova categoria = novo nicho em `nichos.mjs`; a aba aparece sozinha. **Na Vercel, o Root Directory fica vazio** (o repositório do site é a própria pasta `frontend/`).html`. O site não tem backend: os dados chegam por esse JSON, versionado no repositório.

Será um website vitrine, sem backend, armazena apenas os links dos produtos + dados, deve mostrar a foto do produto e informar a promoção.

Os produtos do site são rotativos, podemos colocar um limite de 150 itens por categoria, estilo Queue, quando chegar a 150, excluir o primeiro adicionado.

O site terá categorias de itens, de acordo com as categorias do ML, mas vamos começar com apenas uma categoria (Beleza e Cuidado Pessoal) por enquanto.

| Categoria do Mercado Livre | Venda direta | Venda indireta |
| -------------------------- | ------------ | -------------- |
| Beleza e Cuidado Pessoal   | **16%**      | 8%             |
| Calçados, Roupas e Bolsas  | **16%**      | 8%             |
| Esportes e Fitness         | **16%**      | 8%             |
| Acessórios para Veículos   | 12%          | 6%             |
| Bebês                      | 12%          | 6%             |
| Brinquedos e Hobbies       | 12%          | 6%             |
| Casa, Móveis e Decoração   | 12%          | 6%             |
| Construção                 | 12%          | 6%             |
| Ferramentas                | 12%          | 6%             |
| Games                      | 12%          | 6%             |
| Joias e Relógios           | 12%          | 6%             |
| Livros, Revistas e Comics  | 12%          | 6%             |
| Mais Categorias            | 12%          | 6%             |
| Câmeras e Acessórios       | 5%           | 2,5%           |
| Celulares e Telefones      | 5%           | 2,5%           |
| Eletrodomésticos           | 5%           | 2,5%           |
| Eletrônicos, Áudio e Vídeo | 5%           | 2,5%           |
| Informática                | 5%           | 2,5%           |
| Alimentos e Bebidas        | **0%**       | **0%**         |

## 4. Grupos de WhatsApp

Vou criar e administrar diversos grupos com a conta de WhatsApp Business, cada grupo será de um nicho de produtos, o objetivo é mandar cada produto prospectado a cada 10-15min como mensagem indivídual aqui.
Caso o grupo fique grande, é necessário e possível que haja mais de um grupo por categoria.

> Ponto de verificação se é possível automatizar o envio de mensagens em determinados grupos. Por enquanto, manual.

### Resultado da pesquisa e solução escolhida: WAHA

- **API oficial da Meta não serve:** grupos limitados a 8 participantes, exige elegibilidade alta (100 mil conversas e/ou conta oficial com selo) e marketing exige templates aprovados. (Fontes de integradores; conferir na documentação da Meta.)
- **Bibliotecas não oficiais violam os termos do WhatsApp** e podem banir o número sem aviso; o risco depende do comportamento (volume, conteúdo repetido, denúncias, número novo). Usar **número secundário**, nunca o da marca.
- **WAHA** ([waha.devlike.pro](https://waha.devlike.pro/)): servidor em Docker que o nosso script chama por HTTP. Desde a versão 2026.6.1 o antigo plano Plus virou parte do Core gratuito (sessões ilimitadas, mídia), segundo o site. A própria documentação avisa que não é totalmente seguro e que spam leva a banimento, mesmo em grupo.
- **Detalhes confirmados na documentação (nada testado ao vivo ainda):** envio por `POST /api/sendImage` (foto + legenda) e `/api/sendText`; id de grupo `...@g.us` pela lista `GET /api/{sessão}/groups`; "digitando" por `POST /api/{sessão}/presence`; a foto **precisa ser JPEG** (o WAHA não converte; o script converte o webp do ML com ffmpeg); chave de API no header `X-Api-Key`.
- **Não confirmado:** formato exato da resposta de `/groups` (depende da engine; o script lê `id`/`subject` e tenta alternativas), se o número precisa ser membro do grupo (provavelmente sim), qual engine é melhor (padrão WEBJS; a doc sugere GOWS para automação confiável, testar).

### Como usar (primeira vez)

Tudo fica no `.env` da raiz (fora do git; modelo em `.env.example`).

1. **Preencher o `.env`** (bloco WhatsApp):
   - `WAHA_API_KEY`, `WAHA_DASHBOARD_PASSWORD` e `WHATSAPP_SWAGGER_PASSWORD`: valores longos e diferentes de `troque`. Gere com `uuidgen | tr -d '-'`.
   - `WAHA_DASHBOARD_USERNAME` e `WHATSAPP_SWAGGER_USERNAME`: `admin` serve.
   - `WHATSAPP_DEFAULT_ENGINE=WEBJS`, `WAHA_URL=http://localhost:3000`, `WAHA_SESSION=default`, `SITE_URL=https://baratasso.vercel.app/`: deixar como no exemplo.
   - `GRUPOS_SAUDE_BELEZA`: ficará vazio até o passo 4.
2. **Subir o WAHA:** `npm run waha` (o compose lê o `.env` da raiz e repassa ao contêiner só as variáveis do WAHA; parar com `npm run waha:stop`). Abrir http://localhost:3000/dashboard, entrar com `WAHA_DASHBOARD_USERNAME`/`PASSWORD`, iniciar a sessão `default` e ler o QR com o **número secundário** (WhatsApp → Aparelhos conectados).
3. **Criar um grupo de teste** com você e um amigo, tendo o número secundário como membro.
4. `npm run wpp -- grupos` lista os grupos (`id | nome`); copiar o id `...@g.us` para `GRUPOS_SAUDE_BELEZA` (vários ids separados por vírgula).
5. `npm run wpp -- teste`, depois `npm run wpp -- enviar`. Só então `npm run wpp -- loop`.
6. Se o `/groups` ou o envio falharem, o erro impresso traz o HTTP e o corpo da resposta; a engine está em `WHATSAPP_DEFAULT_ENGINE`.

**Comportamento do envio:** produto aleatório com `sent_at` vazio e link de afiliado; um dos 4 templates (no formato do WhatsApp: `*negrito*`, `~riscado~`; sem linha de cupom, o Apify não traz); foto + legenda; "digitando" antes; vários grupos do nicho em sequência com pausa; `sent_at` marcado só após o envio; `loop` respeita 8h-22h. A rotina das 7h recria o banco (e zera `sent_at`) todo dia.

### Alertas de erro no seu WhatsApp

Se a rotina diária (`daily`) falhar em qualquer passo, ou o `loop` de envio der erro, o número em `ALERTA_WPP` (`.env`, DDI+DDD, só dígitos) recebe uma mensagem com a origem, a hora e o trecho final do erro. Cada origem avisa no máximo 1x por hora (`temp/alertas.json`).
- Teste: `node whatsapp/alerta.mjs "texto"`.
- Limite: o aviso sai pelo próprio WAHA. Se o WAHA ou o WhatsApp for o que caiu, não chega nada; olhe `journalctl -u baratasso-loop` e `daily.log`.
- Não avisa se o `cron` não rodar de todo, nem quando o cookie do ML estiver prestes a expirar (só quando já falhou).

## Estado atual e pendências (26/11/2026)

**Pronto**
- Rotina diária `npm run daily`: coleta via Apify (100 produtos: 30 mais vendidos + 70 maiores descontos, com preço, preço original e foto) e depois links de afiliado automáticos. Para no primeiro passo que falhar; se a coleta falha, o banco de ontem fica intacto.
- Banco por nicho com tabela rotativa; categorias do nicho cortadas para 9 (custo estimado ~US$ 0,29 por dia, a medir).
- Linkbuilder validado: 100 de 100 links conferem com o ML; lotes de 30 funcionam; geração e verificação testadas.
- Site de preview no ar; estrutura em três apps.

**Pendente**
- **Cron diário:** não instalado (linha em "Comandos").
- **Sessão do ML:** renovar `ML_SSID` quando expirar. Apagar `temp/curl-teste.txt` (tem a sessão inteira) e, depois dos testes, sair e entrar de novo no ML para invalidá-la.
- **Qualidade da seleção:** revisar descontos muito altos (podem ser "preço antes" inflado), itens fora do nicho e um teto de desconto.
- **Cupom:** o actor não traz; mensagens usam o preço sem cupom.
- **Mensagens** (templates da seção 2), **WhatsApp:** pareamento, lista de grupos e envio de texto testados ao vivo (28/11/2026, engine WEBJS, sessão `Baratasso`). Falta testar ao vivo o envio de foto com legenda (`enviar`) e o `loop`; usar número secundário para o volume. O `loop` é um processo separado, que fica rodando; não entra no `daily` (que termina). Decidir como mantê-lo ligado (terminal, systemd ou VPS).
- **Publicar o site:** a rotina faz o push do `produtos.json`, mas o `index.html` novo (vitrine dinâmica) ainda precisa ser commitado uma vez à mão no `frontend/`. A Vercel usa a raiz do repositório do site, então o Root Directory deve ficar vazio.
- **Limpeza:** remover `ml.mjs` (OAuth da API do ML), `scrape.mjs`, o Playwright do `package.json` e `ML_CLIENT_*` do `.env`.
- **Repositórios:** o da raiz (`mercado-livre/`, `scripts/`, docs) acabou de ser criado, sem commits nem remoto no GitHub; no `frontend/` há alterações por commitar.
