# Appetito Totem

Casca Electron em modo quiosque do **Appetito Totem**. Exibe o cardápio web do restaurante (`app-appetito-cardapio-frontend`) em tela cheia com isolamento de segurança, retorno automático à tela inicial por inatividade (com limpeza completa de carrinho, cookies e sessão do cliente anterior), tela amigável para falta de conexão e saída administrativa protegida por senha em hash.

> **Arquitetura:** O totem **não** se conecta diretamente ao Supabase e **não** armazena segredos ou credenciais de provedores. Ele apenas exibe o cardápio web do restaurante, que se comunica com o núcleo (`app-appetito-backend`).
> A integração distribuída local com o iFood (**OC-08B**) será acoplada futuramente no processo principal modular (`src/main/`).

---

## Pré-requisitos

- **Node.js** 20+ (testado com Node 26)
- **npm** 10+

Instale as dependências:

```bash
npm install
```

---

## Configuração de URL, Slug e Variáveis

Nenhuma URL de cardápio, slug de restaurante ou senha fica fixa no código ou no repositório. A configuração é carregada nesta ordem de prioridade:

1. **Variáveis de ambiente** (em desenvolvimento, podem ser colocadas em um `.env` local — copiado de `.env.example`, nunca commitado).
2. **Arquivo JSON local fora do repositório** (`config.json` no diretório `userData` do aplicativo ou caminho customizado em `APPETITO_TOTEM_CONFIG_PATH`), usando `config.example.json` como modelo.

### Variáveis de ambiente

| Variável | Descrição | Padrão |
| --- | --- | --- |
| `APPETITO_CARDAPIO_URL` | URL base do cardápio web (ex.: `http://localhost:3001` ou `https://cardapio.seudominio.com.br`) | *(obrigatório)* |
| `APPETITO_RESTAURANT_SLUG` | Slug do restaurante no cardápio (letras minúsculas, números e hífens) | *(obrigatório)* |
| `APPETITO_TOTEM_INACTIVITY_SECONDS` | Tempo de inatividade (em segundos) antes de limpar dados do cliente e voltar ao início | `90` |
| `APPETITO_TOTEM_RETRY_SECONDS` | Intervalo (em segundos) entre tentativas automáticas quando offline ou cardápio fora do ar | `10` |
| `APPETITO_TOTEM_ADMIN_PASSWORD_HASH` | Hash `scrypt` da senha administrativa para sair do quiosque | *(vazio — saída bloqueada)* |
| `APPETITO_TOTEM_CONFIG_PATH` | Caminho opcional para o arquivo `config.json` local | `<userData>/config.json` |

### Caminho padrão do `config.json` em produção

Copie `config.example.json` para o diretório `userData` do sistema e preencha os campos locais:

- **Windows:** `%APPDATA%\Appetito Totem\config.json`
- **Linux:** `~/.config/Appetito Totem/config.json`
- **macOS:** `~/Library/Application Support/Appetito Totem/config.json`

Exemplo de conteúdo do `config.json` local (fora do repositório):

```json
{
  "cardapioUrl": "https://cardapio.seudominio.com.br",
  "restaurantSlug": "meu-restaurante",
  "inactivitySeconds": 90,
  "retrySeconds": 10,
  "adminPasswordHash": "scrypt$<salt>$<hash>"
}
```

---

## Como rodar em desenvolvimento

1. Copie `.env.example` para `.env`:
   ```bash
   cp .env.example .env
   ```
2. Gere o hash da senha administrativa (veja a seção abaixo) e preencha `APPETITO_CARDAPIO_URL`, `APPETITO_RESTAURANT_SLUG` e `APPETITO_TOTEM_ADMIN_PASSWORD_HASH` no `.env`.
3. Inicie o aplicativo:
   ```bash
   npm run dev
   ```

---

## Como sair do modo quiosque

O fechamento comum (`Alt+F4`, `Cmd+Q`, `Ctrl+W`, menu de contexto e atalhos de navegador como `F5`, `F11`, `F12`, `Ctrl+R`, `Ctrl+L`, `Ctrl+Shift+I`) é bloqueado para evitar saída acidental pelo cliente.

Para encerrar o totem administrativamente:

1. Pressione **`Ctrl + Shift + Alt + K`** (no Windows/Linux) ou **`Cmd + Option + Shift + K`** (no macOS).
2. Digite a senha administrativa configurada na janela modal e clique em **Sair do Totem**.

---

## Como configurar ou trocar a senha administrativa

A senha nunca é salva em texto puro. Apenas o hash `scrypt` (`scrypt$<saltHex>$<hashHex>`) é armazenado localmente.

1. Gere um novo hash no terminal:
   ```bash
   npm run hash-password
   ```
2. Digite a nova senha (mínimo 6 caracteres; a digitação fica oculta).
3. Copie a linha `scrypt$...` gerada e atualize:
   - em desenvolvimento: `APPETITO_TOTEM_ADMIN_PASSWORD_HASH` no arquivo `.env`;
   - em produção: a chave `"adminPasswordHash"` no `config.json` local do equipamento.
4. Reinicie o aplicativo para aplicar a nova senha.

---

## Comportamento de segurança, inatividade e offline

- **Janela isolada:** `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webSecurity: true`, bloqueio de pop-ups (`window.open`) e navegação restrita exclusivamente à origem de `APPETITO_CARDAPIO_URL`. Links externos não abrem dentro do quiosque.
- **Inatividade e limpeza:** Após o tempo configurado em `APPETITO_TOTEM_INACTIVITY_SECONDS` (padrão: `90` segundos) sem interação, o aplicativo limpa `localStorage`, `sessionStorage`, cookies, IndexedDB e cache antes de retornar à URL inicial do cardápio.
- **Reinício e recarga:** Ao iniciar o aplicativo ou recarregar a página, os dados da sessão anterior são limpos e o totem volta para a tela inicial do cardápio (sem ficar preso em tela de erro).
- **Sem internet / cardápio fora do ar:** Exibe tela amigável em português sem detalhes técnicos, com nova tentativa automática a cada `APPETITO_TOTEM_RETRY_SECONDS` (padrão: `10` segundos) e botão **Tentar novamente**. Ao restabelecer a conexão, limpa a sessão e carrega a tela inicial.

---

## Testes e lint

```bash
# Lint (ESLint)
npm run lint

# Testes unitários (configuração, hash/senha, navegação/atalhos, inatividade, reconexão)
npm run test:unit

# Teste E2E abrindo o Electron real com servidor mock local
npm run test:e2e

# Todos os testes (unitários + E2E)
npm test
```

---

## Como gerar build e instalador (Windows, Linux e macOS)

A configuração de empacotamento fica em `electron-builder.yml`. O pipeline automatizado de distribuição (**OC-14**) é o workflow `.github/workflows/instaladores.yml` do GitHub Actions, descrito ao final desta seção.

### Build empacotado sem instalador (teste local)

```bash
npm run build
```

### Gerar instaladores por plataforma

- **Windows (NSIS `.exe`):**
  ```bash
  npm run dist:win
  ```
- **Linux (`AppImage` e `.deb`) — executar em host Linux (ou CI Linux):**
  ```bash
  npm run dist:linux
  ```
- **macOS (`.dmg` x64/arm64) — executar em host macOS (ou CI macOS):**
  ```bash
  npm run dist:mac
  ```

Os artefatos gerados ficam na pasta `dist/` (ignorada pelo Git).

### Instaladores pelo GitHub Actions (OC-14)

O workflow gera os três instaladores do mesmo código, um job por sistema
(`windows-latest` → NSIS `.exe`; `ubuntu-latest` → `.AppImage` e `.deb`;
`macos-latest` → `.dmg` x64/arm64), com Node fixado, `npm ci`, lint e
testes unitários antes de empacotar. O E2E do Electron não roda no CI
(exige interface gráfica); o pulo é registrado como aviso no log e o E2E
continua obrigatório localmente antes do merge.

Como disparar e baixar:

1. Push na branch `feat/instaladores-ci-v2` dispara o workflow; também dá
   para disparar manualmente em **Actions → Instaladores → Run workflow**
   (`workflow_dispatch`).
2. Baixe os artefatos da execução: `appetito-totem-win-v<versão>` (`.exe`),
   `appetito-totem-linux-v<versão>` (`.AppImage` e `.deb`) e
   `appetito-totem-mac-v<versão>` (`.dmg`), cada instalador com seu arquivo
   `.sha256`. Se algum instalador não for gerado, o job falha.

Conferir o checksum antes de instalar (o hash calculado precisa ser igual
ao do arquivo `.sha256`):

```powershell
# Windows PowerShell
Get-FileHash .\Appetito-Totem-<versão>-win-x64.exe -Algorithm SHA256
Get-Content .\Appetito-Totem-<versão>-win-x64.exe.sha256
```

```bash
# Linux / macOS
sha256sum -c Appetito-Totem-<versão>-linux-x64.AppImage.sha256
shasum -a 256 -c Appetito-Totem-<versão>-mac-arm64.dmg.sha256
```

**Assinatura condicional (OC-15):** nenhum certificado, senha ou chave fica
no repositório; sem os secrets cadastrados, os instaladores saem **não
assinados** (ver seção de assinatura abaixo). Na primeira instalação o Windows mostra o alerta do SmartScreen e
o macOS bloqueia pelo Gatekeeper; isso é esperado até haver assinatura e
reputação. Depois de instalar, configure a URL do cardápio e o slug do
restaurante no `config.json` local descrito em "Configuração de URL, Slug
e Variáveis" acima.

## Assinatura de código (OC-15) e instalação guiada

O pipeline de instaladores assina **condicionalmente**: se os secrets de
assinatura existirem no GitHub, o instalador sai assinado (e notarizado no
Mac); se não existirem, sai **não assinado com aviso no log**, sem falhar o
build. Configuração parcial (ex.: certificado sem senha) **falha** o job
com diagnóstico, para nunca sair um instalador "quase assinado" em silêncio.
Nenhum certificado, senha ou chave fica neste repositório — só os nomes dos
secrets abaixo. A decisão de compra é do André; nada foi comprado nesta
tarefa. (Azure Artifact Signing não atende organizações no Brasil, por isso
a rota Windows é certificado OV com chave em HSM em nuvem ou `.p12`.)

### Secrets que faltam cadastrar (só os nomes)

| Sistema | Secret | O que é |
|---|---|---|
| macOS | `MAC_CSC_LINK` | Certificado Developer ID Application (`.p12`) em base64 |
| macOS | `MAC_CSC_KEY_PASSWORD` | Senha do `.p12` |
| macOS | `APPLE_API_KEY_P8_BASE64` | Chave de API do App Store Connect (`.p8`) em base64, para notarizar |
| macOS | `APPLE_API_KEY_ID` | ID da chave de API |
| macOS | `APPLE_API_ISSUER` | Issuer ID da conta Apple Developer |
| Windows | `WIN_SIGN_COMMAND` | Comando de assinatura via HSM em nuvem com `{file}` no lugar do arquivo (rota preferida p/ OV; ver `scripts/assinatura-windows.js`) |
| Windows | `WIN_CSC_LINK` | Alternativa ao HSM: certificado OV (`.p12`) em base64 |
| Windows | `WIN_CSC_KEY_PASSWORD` | Senha do `.p12` Windows |
| Linux | — | Sem assinatura; vale o checksum SHA-256 |

No Mac a assinatura usa hardened runtime + entitlements
(`build/entitlements.mac.plist`) e a notarização usa a chave de API (sem
senha de Apple ID). Mesmo assinado, instalador novo mostra aviso do
SmartScreen no Windows até ganhar reputação de downloads — assinatura não
promete o fim imediato do alerta.

### Instalação enquanto não houver assinatura (restaurante)

Confira primeiro o checksum SHA-256 do instalador (seção de instaladores
acima). Depois:

**Windows (SmartScreen):**

1. Abra o instalador `.exe`.
2. Na tela azul "O Windows protegeu o seu PC", clique em **Mais informações**.
3. Clique em **Executar assim mesmo** e siga o instalador.

**macOS (Gatekeeper):**

1. Abra o `.dmg` e arraste o aplicativo para **Aplicativos**.
2. Na primeira abertura, se o macOS bloquear, abra **Ajustes do Sistema →
   Privacidade e Segurança**.
3. Na seção de segurança, clique em **Abrir mesmo assim** ao lado do aviso
   do aplicativo e confirme.

**Linux:** AppImage precisa de permissão de execução
(`chmod +x <arquivo>.AppImage`); o `.deb` instala com
`sudo apt install ./<arquivo>.deb`.
