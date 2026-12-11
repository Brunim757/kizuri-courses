# 🎓 Kizuri Courses

Biblioteca de **cursos gratuitos da Escola Virtual de Governo (ENAP)** no Discord. Cada curso é um **post** com a **apostila em PDF** anexada, organizado em **16 áreas**. O bot baixa o PDF, envia no post e **descarta** — nada de PDF fica guardado no servidor.

## 🗂️ Como o servidor está organizado

```
📖 Servidor
   📖・guia                 como usar + regras

🎓 Catálogo de Cursos       (um fórum por área — só o bot publica)
   🏛️ gestao-e-governanca               💰 orcamento-e-financas
   🛒 compras-e-logistica               💻 dados-e-ia
   🌐 transformacao-digital             🗄️ gestao-da-informacao
   🧭 planejamento-e-estrategia         💡 inovacao
   👥 pessoas-e-lideranca               ⚖️ direito-etica-e-controle
   🌱 sustentabilidade-e-infraestrutura 🛡️ seguranca-e-defesa
   ❤️ saude-e-assistencia-social        📚 educacao
   🤝 direitos-humanos-e-cidadania      📣 comunicacao

💬 Comunidade
   🔎・buscar · 💬・papo · 💡・pedidos
```

São **757 cursos** distribuídos nas 16 áreas — **sem categoria "Outros"**: toda temática da ENAP tem um lugar certo. Os 128 "Eixos" (módulos de programa sem material próprio) ficam de fora.

## 🤖 O que o bot faz (só isso)

1. Lê as inscrições ativas da conta na EVG (**757 cursos**; "Eixo N" é ignorado).
2. Para cada curso: abre o Moodle, acha os **PDFs** das apostilas, **baixa cada PDF inteiro** e envia no post do curso. Depois **descarta** o arquivo.
3. Se **algum** PDF passar do limite do Discord (~19 MB por arquivo), divide **só esse** em partes e nomeia `parte 1`, `parte 2`… na frente. PDFs que cabem vão com o nome normal.
4. Curso **sem PDF não vira post** — nunca publica link da EVG.
5. Responde a **`/curso`** e **`/buscar`** (o mesmo comando, dois nomes).

**Ao ligar, o bot não publica nada** — só sobe os comandos. Publicar é sempre explícito. Sem painéis, sem botões, sem progresso, sem nada fixo. A publicação é **retomável**: se cair, continua de onde parou.

## 🚀 Como rodar

```bash
npm install

# 1) montar (ou refazer) o servidor — APAGA os canais/cargos atuais
node scripts/setup.mjs

# 2) ligar o bot (só os comandos)
npm start            # ou: bash start.sh
```

Publicar (com o bot parado; retomável):

```bash
node scripts/publish-all.mjs 5     # publica só 5 (teste)
node scripts/publish-all.mjs       # publica tudo que falta
```

Publicar automaticamente ao ligar (opcional): `AUTO_PUBLISH=1 npm start`.

## 🛠️ Cargo de staff

Criado junto com o servidor: **`🛠️ Staff`**.

- **Pode:** ver tudo, responder dentro dos posts (tópicos), anexar, reagir, apagar mensagens, organizar/gerenciar tópicos.
- **Não pode:** criar posts no Catálogo, administrar o servidor, gerenciar cargos, expulsar/banir ou dar timeout.

Para recriar/reaplicar o cargo sem apagar nada: `npm run setup:staff`.

Para dar o cargo a alguém: Configurações do Servidor → Membros → escolher a pessoa → **+** no cargo `🛠️ Staff`.

## ☁️ Publicar pelo GitHub Actions (sem deixar o celular ligado)

O repositório já tem o workflow **`.github/workflows/publish.yml`**:

- Roda **a cada 6 horas** e também no botão **Run workflow**.
- Cada rodada publica até **5h30** (330 min) e para sozinha; a próxima continua de onde parou.
- **Salva o `data/catalog.json` de volta no repositório** (commit automático) — assim o estado não se perde.
- Também sobe o `catalog.json` como **artifact** do run (Actions → run → Artifacts → `catalog-N`).

No botão **Run workflow** dá para escolher: `minutos`, `limite` (nº de cursos) e `filtro` (publicar só cursos com certo texto).

Para atualizar o catálogo aqui no seu projeto, depois de uma rodada:

```bash
git pull
```

> Não rode publicação local **ao mesmo tempo** que o CI — os dois criariam posts duplicados.

Segredos usados pelo workflow (já configurados): `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `EVG_USER`, `EVG_PASS`.

## 📦 Limites do PDF

- Testado neste servidor: **~20 MB por arquivo** e **~45 MB por mensagem**.
- PDF até 19 MB vai **inteiro**, com o nome original.
- PDF maior: divide em partes com `parte 1`, `parte 2`… na frente — **só quando precisa**.
- Se uma **página sozinha** for gigante (ex.: 49 MB), o bot tenta **comprimir com Ghostscript** e, se ainda não couber, divide o comprimido. Sem Ghostscript, o curso é marcado como "página acima do limite" e não vira post quebrado. No Termux: `pkg install ghostscript` (o CI já instala).

## 🔐 `.env`

```
DISCORD_TOKEN=...
CLIENT_ID=...
GUILD_ID=...
EVG_USER=...
EVG_PASS=...
```

## 🧱 Estrutura do código

```
src/
  config.js           16 áreas + mapeamento das temáticas da ENAP
  db.js               catálogo em JSON (metadados + status; nunca PDF)
  sources/evg.js      login → Moodle → baixa os PDFs das apostilas
  discord/publish.js  cria o post e envia os PDFs (divide só os grandes)
  discord/commands.js /curso e /buscar (com autocomplete)
  index.js            bot: sobe os comandos; publica só se AUTO_PUBLISH=1
scripts/
  setup.mjs           (re)cria o servidor
  publish-all.mjs     publica em lote, retomável
```

## 📝 Notas

- **PDF não fica no bot**: é baixado, enviado ao Discord e liberado da memória. O catálogo guarda só título/área/link do post.
- **Limite do Discord neste servidor**: ~20 MB por arquivo (testado) e ~45 MB por mensagem. Por isso a divisão só dos PDFs grandes.
- **Resumível**: o `data/catalog.json` marca o que já foi publicado; rodar de novo pula o que já tem post.