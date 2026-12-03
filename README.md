# API de Pagamentos (Node.js + TypeScript + Fastify + Prisma)

API RESTful de processamento de pagamentos construída em arquitetura em camadas com **Node.js**, **TypeScript** (tipagem estrita), **Fastify**, **Zod** (`fastify-type-provider-zod`), **Prisma ORM**, **PostgreSQL**, autenticação **JWT**, integração com o gateway **Juntos Se Faz (Ambiente Staging)**, webhooks idempotentes e documentação interativa via **Swagger UI** e **Scalar**.

---

## Visão Geral e Arquitetura

A aplicação foi estruturada seguindo o padrão de **Arquitetura em Camadas** com separação clara de responsabilidades:

- **`src/config/`**: Carregamento e validação estrita de variáveis de ambiente com **Zod** (`src/config/env.ts`).
- **`src/routes/`**: Definição dos endpoints HTTP, middlewares de autenticação/autorização e metadados OpenAPI 3.0.
- **`src/controllers/`**: Recebimento de requisições tipadas pelo Zod Type Provider e formatação das respostas HTTP.
- **`src/services/`**: Regras de negócio, validações de domínio, hashing de senhas, orquestração do ciclo de vida das transações e controle de idempotência em webhooks.
- **`src/repositories/`**: Isolamento do acesso ao banco de dados via **Repository Pattern** sobre o Prisma ORM (facilitando mocks e testes unitários).
- **`src/integrations/juntos-se-faz/`**: Cliente HTTP desacoplado (`JuntosSeFazClient`) e contratos tipados para comunicação com a API REST Staging do **Juntos Se Faz**.
- **`src/schemas/`**: Contratos de validação e serialização em **Zod**.
- **`src/errors/` & `src/utils/`**: Hierarquia de erros operacionais (`AppError`), handler global de exceções (`errorHandler`) e middlewares JWT (`authenticate`, `authorizeRoles`).

### Principais Diferenciais

- **Tipagem estrita de ponta a ponta:** `strict: true`, `noImplicitAny: true` e inferência automática de schemas Zod no Fastify.
- **Autenticação e RBAC com JWT:** Registro público (`USER`), criação administrativa (`ADMIN`), login com `bcryptjs` (custo 10) e proteção de rotas.
- **Webhooks Assíncronos Idempotentes:** Atualização atômica em banco (`prisma.$transaction`) com verificação prévia de estado e registro de `event_id` processados, evitando duplicidade ou regressão de estado.
- **Execução 100% Containerizada:** `Dockerfile` multi-stage com usuário não-root e `docker-compose.yml` com healthchecks e aplicação automática de migrations.

---

## Guia de Instalação e Execução

### Opção 1: Execução 100% via Docker Compose (Recomendada)

1. Exporte ou configure seu token de Staging em um arquivo `.env` (ou via variável de ambiente):

   ```bash
   cp .env.example .env
   # Edite JUNTOS_SE_FAZ_TOKEN no .env com seu token obtido em https://www.juntosefaz.com.br/gateway/conta
   ```

2. Suba os containers na raiz do repositório:

   ```bash
   docker compose up --build -d
   ```

Esse comando irá:
1. Subir o container PostgreSQL 16 (`payment-api-postgres`) e aguardar o healthcheck ficar saudável.
2. Construir a imagem multi-stage da API (`payment-api-app`), aplicar automaticamente as migrations (`npx prisma migrate deploy`) e iniciar o servidor na porta `3333`.

Para acompanhar os logs ou verificar o status:

```bash
docker compose ps
docker compose logs -f api
```

Para encerrar e remover volumes:

```bash
docker compose down -v
```

### Opção 2: Execução Local para Desenvolvimento

Pré-requisitos: **Node.js 22+**, **npm** e **Docker** (para o banco PostgreSQL).

1. Instale as dependências:

   ```bash
   npm install
   ```

2. Configure o arquivo de ambiente a partir do template:

   ```bash
   cp .env.example .env
   ```

   > Preencha `JWT_SECRET`, `JUNTOS_SE_FAZ_API_URL="https://www.juntosefaz.com.br/gateway/api/v1"` e `JUNTOS_SE_FAZ_TOKEN` com seu token Bearer de Staging.

3. Suba o banco PostgreSQL via Docker Compose:

   ```bash
   docker compose up -d postgres
   ```

4. Aplique as migrations e gere o Prisma Client:

   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

5. Inicie a API em modo desenvolvimento:

   ```bash
   npm run dev
   ```

---

## Configuração de Ambiente (`.env.example`)

Para obter seu token de Staging do **Juntos Se Faz**:
1. Acesse o portal `https://www.juntosefaz.com.br/gateway/conta`.
2. Crie ou acesse sua conta de desenvolvedor e copie seu Bearer token de Staging.
3. Defina `JUNTOS_SE_FAZ_API_URL` e `JUNTOS_SE_FAZ_TOKEN` no arquivo `.env` local (nunca versione credenciais reais).

| Variável | Descrição | Valor Padrão / Exemplo |
| :--- | :--- | :--- |
| `PORT` | Porta HTTP exposta pela API | `3333` |
| `HOST` | Interface de escuta do servidor | `0.0.0.0` |
| `NODE_ENV` | Ambiente de execução (`development`, `production`, `test`) | `development` |
| `POSTGRES_USER` | Usuário do PostgreSQL no Docker Compose | `postgres` |
| `POSTGRES_PASSWORD` | Senha do PostgreSQL no Docker Compose | `postgres` |
| `POSTGRES_DB` | Nome do banco de dados | `payments_db` |
| `POSTGRES_PORT` | Porta mapeada no host para o PostgreSQL (evita conflito com Postgres local na `5432`) | `5433` |
| `DATABASE_URL` | String de conexão utilizada pelo Prisma ORM | `postgresql://postgres:postgres@localhost:5433/payments_db?schema=public` |
| `JWT_SECRET` | Segredo utilizado na assinatura dos tokens JWT | *Definir via `.env` (obrigatório)* |
| `JWT_EXPIRES_IN` | Tempo de expiração do token JWT | `1d` |
| `JUNTOS_SE_FAZ_API_URL` | URL base da API Staging do Juntos Se Faz | `https://www.juntosefaz.com.br/gateway/api/v1` |
| `JUNTOS_SE_FAZ_TOKEN` | Bearer token de autenticação no ambiente Staging do Juntos Se Faz | *Definir via `.env` (obrigatório)* |
| `WEBHOOK_SECRET` | Segredo opcional validado via header `x-webhook-secret` no endpoint de webhook | *(opcional / vazio)* |

---

## Fluxo de Integração de Pagamentos (Juntos Se Faz — Ambiente Staging)

O gateway integrado é o **Juntos Se Faz (Ambiente Staging)** (`https://www.juntosefaz.com.br/gateway/api/v1`), autenticado via `Authorization: Bearer <TOKEN>` e `Content-Type: application/json`, com suporte aos métodos `PIX` (`pix`), `CREDIT_CARD` (`card`) e `BOLETO` (`boleto`).

### Ciclo de Vida e Status das Transações

Os status suportados pelo gateway Staging (`pending`, `approved`, `declined`, `failed`) e persistidos no banco (`PENDING`, `APPROVED`, `DECLINED`, `FAILED`, `REFUNDED`) seguem o fluxo:

1. **`POST /api/auth/register` e `POST /api/auth/login`:** Cadastro de usuário (`USER`) e emissão de token JWT Bearer.
2. **`POST /api/payments`:**
   - Valida que `amount` é um número finito estritamente positivo (ex.: `39.9` em BRL) e valida documentos opcionais (`CPF`/`CNPJ`).
   - Persiste a transação localmente com status inicial **`PENDING`** e `gateway: "JUNTOS_SE_FAZ"`.
   - Invoca `JuntosSeFazClient.createPayment` (`POST /payments` no Juntos Se Faz Staging), podendo informar opcionalmente `desired_status` (`pending`, `approved`, `declined`, `failed`) para simular cenários em Staging.
   - Em caso de sucesso (`201 Created`, `simulated: true`), atualiza o registro local com `gateway_transaction_id` (padrão `payments_*`), `pix_code` (quando método `PIX`), `status` mapeado e `dados_resposta`.
   - Em caso de erro da API externa (`401 invalid_token`, `422 invalid_amount`, `503 sandbox_unavailable` ou falha de rede), marca a transação local como **`FAILED`** e retorna erro HTTP semântico sem derrubar o processo.
3. **`GET /api/payments/:id` e `GET /api/payments`:** Consulta por ID (com parâmetro `?refresh=true` invocando `getPaymentById` no Juntos Se Faz para sincronizar status `PENDING`) e listagem paginada com filtros por `status` e `pedido_id`.
4. **`POST /api/webhooks/payment`:** Recebe notificações assíncronas (`APPROVED`, `DECLINED`, `FAILED`, `REFUNDED`). Caso a transação já esteja no estado alvo, em estado terminal incompatível ou o `event_id` já tenha sido processado, responde `200 OK` (`idempotent: true`) sem alterar o registro.

---

## Documentação Interativa da API

Com a aplicação em execução, acesse:

- **Swagger UI:** `http://localhost:3333/docs`
- **Scalar API Reference:** `http://localhost:3333/reference`
- **Especificação OpenAPI 3.0 (JSON):** `http://localhost:3333/docs/json`

### Principais Endpoints

| Método | Rota | Autenticação | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Pública | Verificação de saúde (`liveness` / `readiness`) |
| `POST` | `/api/auth/register` | Pública | Cadastro de usuário com perfil `USER` |
| `POST` | `/api/auth/login` | Pública | Autenticação e emissão de token JWT |
| `POST` | `/api/users` | JWT (`ADMIN`) | Criação administrativa de usuário (`ADMIN` ou `USER`) |
| `GET` | `/api/users` | JWT | Listagem paginada de usuários com busca textual |
| `POST` | `/api/payments` | JWT | Criação de transação no Juntos Se Faz (Staging) |
| `GET` | `/api/payments` | JWT | Histórico paginado de transações com filtros |
| `GET` | `/api/payments/:id` | JWT | Consulta detalhada com refresh opcional no Juntos Se Faz |
| `POST` | `/api/webhooks/payment` | Pública (ou `x-webhook-secret`) | Processamento idempotente de notificações |

---

## Testes Automatizados e Verificações

Execute a suíte completa (testes unitários de serviços, cliente HTTP do Juntos Se Faz e testes de integração dos contratos HTTP com Vitest):

```bash
npm test
```

Outros comandos úteis de verificação:

```bash
npm run typecheck   # Verificação estática TypeScript (tsc --noEmit)
npm run build       # Compilação de produção em dist/
```

---

## Transparência sobre o Uso de Inteligência Artificial

Em conformidade com as diretrizes de transparência do projeto, declara-se que a ferramenta **Antigravity** (assistente de engenharia baseado em IA) foi utilizada na auditoria completa da base de código, refatoração arquitetural e migração integral da camada de pagamentos para a **API de Staging do Juntos Se Faz**.

O apoio do Antigravity abrangeu:
- Diagnóstico de referências legadas, validação Zod de variáveis de ambiente (`src/config/env.ts`) e implementação dos contratos e do cliente HTTP nativo (`src/integrations/juntos-se-faz/`).
- Adequação do schema Prisma (`prisma/schema.prisma`), camada de persistência, serviços (`PaymentService`, `WebhookService`), schemas Zod, controllers, rotas OpenAPI e suíte de testes unitários e de integração.

Todas as alterações foram executadas em commits atômicos individuais por arquivo e validadas rigorosamente por meio de checagem estática de tipos (`tsc --noEmit`), validação e geração do Prisma Client, chamadas HTTP reais ao ambiente Staging do Juntos Se Faz, suíte automatizada (`npm test`) e auditoria de código limpo (`git grep`).
