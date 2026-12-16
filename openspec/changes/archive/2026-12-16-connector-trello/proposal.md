# Proposal

Issue: #56

## Why

An operator cannot give a model read access to the Trello boards a token can see, including boards where that user is only a guest. The official Trello MCP is a remote OAuth server, and Atlassian does not expose guest boards through it. This change adds a native connector that calls `api.trello.com` with credentials the operator pastes, and keeps those secrets inside the process.

## What Changes

- Register a native connector with id `trello`, display name `Trello`, kind `native`. Account fields, both secret and required: `apikey` (English label `API key`) and `token` (English label `Token`). The operator pastes them. The product does not run OAuth. There is no host field and no custom admin screen. The admin UI uses the existing field-driven account form. The form has labels only, no help text. Where the operator obtains the key and the token stays in the issue.
- Allowed destination is the constant pair `{ host: "api.trello.com", port: 443 }`. Model arguments are Trello ids only: no URL, host, or secret. The connector does not follow URLs from Trello responses (`url`, `shortUrl`, attachment urls). Redirects stay refused by the existing egress client.
- Send the key and token only in the Authorization header as `OAuth oauth_consumer_key="<apikey>", oauth_token="<token>"`. Never in the query string or path.
- Connection check: `GET /1/members/me` on `api.trello.com:443`. Any failure becomes the existing short error `Connection check failed` and contains neither secret.
- Tools (MCP name = connector id + underscore + short name):
  - `list_boards` → `trello_list_boards`. No model arguments besides the injected account. `GET /1/members/me/boards?filter=open`. Returned fields: `id`, `name`, `url`. Do not filter boards by workspace or organization membership, so a guest board on that list remains.
  - `list_lists` → `trello_list_lists`. Required argument `boardId`. `GET /1/boards/{boardId}/lists?filter=open`. Returned fields: `id`, `name`, `closed`.
  - `list_cards` → `trello_list_cards`. Required argument `boardId`. `GET /1/boards/{boardId}/cards?filter=open&fields=id,name,idList,due,pos`. Do not pass an `actions` parameter. Returned fields: `id`, `name`, `idList`, `due`, `pos`.
  - `get_card` → `trello_get_card`. Required argument `cardId`. `GET /1/cards/{cardId}?fields=id,name,desc,idList,idBoard,due,closed,url,pos`. No actions, comments, or attachments. Returned fields are that fields list.
- Every `boardId` and `cardId` argument must be exactly 24 hexadecimal characters. Anything else is rejected before any HTTP request.
- A non-2xx Trello response becomes a short English `ToolFailure` and does not include the response body. The API key and token never appear in tool results, MCP errors, or admin responses. Existing secret scrubbing remains.
- Production registry includes `trello` alongside `gmail` and `mailru`.
- Automated tests use a fake Trello HTTP server, not live Trello. A board present on the member boards list can be read (lists and open cards) when the user is not a member of that board's workspace.

When the product vision and this accepted approach differ, this approach wins for the duration of the change. Vision does not list Trello in the planned-connectors table; this change adds the connector anyway. `mcp-gateway-spec.md` is not edited during apply.

## Non-goals

- Write tools.
- Comments, attachments, and search.
- The official remote Trello MCP.
- OAuth.
- Pagination beyond a single response.
- Custom admin UI, help text on the account form, or a host field.
- Edits to `mcp-gateway-spec.md` or files under `openspec/specs/` during apply (sync at archive).

## Capabilities

### New Capabilities

- `connector-trello`: Native Trello connector — pasted API key and token, constant host `api.trello.com:443`, Authorization header only, connection check `GET /1/members/me`, and read tools for boards, lists, and cards, including a guest board on the member boards list. Secrets never appear in tool results, MCP errors, or admin responses. Tests use a fake HTTP server.

### Modified Capabilities

- `connector-contract`: Production registry includes `trello` alongside existing product connectors (`gmail` and `mailru` stay).

## Impact

- New module under `server/src/connectors/trello/` for fields, the constant destination, `checkConnection`, and the four tools. It calls Trello only through the existing egress `httpsRequest` (allowlist, no redirects, injectable transport).
- `server/src/connectors/registry.ts`: production registry array includes the Trello module next to Gmail and Mail.ru.
- Tests: fake Trello HTTP responses on the injectable egress transport; production-registry assertion gains `trello`. No live Trello. No new admin page; Trello appears through `GET /api/connectors` and the existing field-driven account form.
- `mcp-gateway-spec.md` and `openspec/specs/` stay unchanged until archive.
