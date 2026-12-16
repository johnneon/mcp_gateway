# Design

## Context

See `proposal.md` — Why. Requirements are in `specs/connector-trello/spec.md` and `specs/connector-contract/spec.md`. Accepted decisions below are locked and are not reopened.

Native tools already call `httpsRequest` on the gateway egress client (`server/src/connectors/native/egress.ts`). The client allowlists host and port, refuses every redirect with `Redirect is not allowed`, and returns 4xx and 5xx bodies to the caller. `dispatchToolCall` (`server/src/mcp/call.ts`) forwards a `ToolFailure` message after secret scrubbing and maps other handler throws to `Tool execution failed`. Egress phrases pass through unchanged. Account create and check already map any `checkConnection` failure to the plain text `Connection check failed` (`server/src/accounts/service.ts`). `buildToolInputSchema` copies each author property, including `pattern`, and does not copy `additionalProperties`. The production registry is `buildConnectorRegistry([gmailConnector, mailruConnector])` in `server/src/connectors/registry.ts`. The account form renders `connector.fields` from `GET /api/connectors` (`web/src/features/accounts/AccountForm/AccountForm.tsx`). Field objects have no help-text property.

## Goals / Non-Goals

**Goals:**

- Add the Trello native module and register it in the production registry next to Gmail and Mail.ru.
- Perform the check and the four read tools as one `httpsRequest` each, through the existing egress client, against a fake transport in tests.
- Keep the API key and token in the Authorization header, and keep ids on the JSON Schema `pattern` that `tools/call` already enforces.

**Non-Goals:**

- See `proposal.md`. This design also excludes a new HTTP library, a change to `buildToolInputSchema`, a change to egress redirect handling, and any file under `web/`.

## Decisions

Accepted decisions below are not reopened. No open questions remain for this change.

### 1. One native module on the existing egress client

- New module `server/src/connectors/trello/index.ts`. Export `trelloConnector`.
- `productionConnectorRegistry` becomes `buildConnectorRegistry([gmailConnector, mailruConnector, trelloConnector])`.
- The module calls `egressClient.httpsRequest` with host `api.trello.com`, port `443`, method `GET`, and a `path` that already includes the query string. That matches `EgressHttpsParams`, which has one `path` and no separate query field.
- No Trello SDK and no second HTTP client. A private client would skip the allowlist and the redirect refusal.

**Alternative (rejected):** official remote Trello MCP or an OAuth dance — rejected; the person locked a native connector and pasted credentials.

### 2. Authorization header, never the query

- One helper builds `Authorization: OAuth oauth_consumer_key="<apikey>", oauth_token="<token>"` from the account values and passes it in `headers`.
- Paths are the exact strings in the delta. The helper does not append `key` or `token` to the path.
- Tests record the `httpsRequest` path and headers. The path must not contain the fixture secrets. The header must equal that string.

**Alternative (rejected):** Trello's documented `key` and `token` query parameters — rejected; the person locked the Authorization header.

### 3. Id gate is a JSON Schema pattern

- `boardId` and `cardId` properties use `pattern` `^[0-9a-fA-F]{24}$` and are required. `list_boards` declares no properties.
- `tools/call` compiles that pattern, so an invalid id fails as `Invalid tool arguments` before the handler. The fake transport call count stays 0.
- The handler repeats the same check and throws `ToolFailure` with message `Invalid Trello id` before `httpsRequest`. A direct handler call cannot interpolate a URL into the path.
- Extra argument keys are ignored. `buildToolInputSchema` does not apply `additionalProperties: false`, and this change does not modify that function. A `url` argument must not be requested.

**Alternative (rejected):** reject ids only inside the handler — rejected; the delta requires rejection before any HTTP request on the MCP path, which is the schema check.

### 4. One response, projected fields, no follow

- Each successful tool call performs one `httpsRequest` and does not read `Link`, `url`, `shortUrl`, or attachment urls.
- The result text is `JSON.stringify` of the projected value. Object keys are only the fields named in the delta, copied from the Trello object. If a named key is absent: `""` for a string, `false` for `closed`, `null` for `due` and `pos`.
- `list_boards` returns every object in the array. It does not read `idOrganization`, does not call a membership or organization path, and does not drop a guest board.
- `list_cards` uses query `filter=open&fields=id,name,idList,due,pos` and no `actions` key. `get_card` uses `fields=id,name,desc,idList,idBoard,due,closed,url,pos` and no `actions`, `attachments`, or `comments` key.

**Alternative (rejected):** request card actions and drop them locally — rejected; the person locked an explicit fields list and no `actions` parameter.

### 5. Failures

- Status outside 200–299, or a 2xx body that is not the JSON shape for that tool: throw `ToolFailure` with message exactly `Trello request failed`. Do not append the body, the status, or the secrets.
- Do not catch egress errors. A 302 must still surface as `Redirect is not allowed`. Wrapping it as `Trello request failed` would hide the existing egress phrase.
- `checkConnection` treats any non-2xx, thrown egress error, or thrown transport error as failure. The thrown message contains neither the body nor the secrets. The accounts service keeps the admin body `Connection check failed`.

### 6. No admin UI code

- Public fields are `apikey` and `token` only. The connectors list already returns `{ name, label, type, required }`. The existing account form renders those labels. Do not add help text, a host field, or a Trello screen.
- Where the operator copies the key and the token stays in issue #56.

### 7. Tests use the injectable transport

- Tests pass a fake `EgressTransport` as `egressTransport` on `createAdminApp` and `createMcpApp`. `httpsRequest` records method, host, port, path, and headers and returns a canned status and body. `tlsConnect` and `tlsSession` are unused.
- The fake is the Trello HTTP server for this change. Tests do not connect to `api.trello.com`.
- Fixture secrets are distinct from the body marker so scrubbing alone cannot hide a copied body.

## Risks / Trade-offs

- [Query-string auth is what Trello documents] → Mitigation: header equality and path non-containment are delta scenarios; do not move the secrets into the query to match public docs.
- [Wrapping all errors loses `Redirect is not allowed`] → Mitigation: rethrow egress errors; only non-2xx and bad JSON become `Trello request failed`.
- [Extra model keys are not schema-rejected] → Mitigation: handlers ignore unknown keys and never request a `url` argument. The delta scenario calls `trello_list_lists` with an extra `url`.
- [A card description equal to the token is scrubbed to `[redacted]`] → Mitigation: that is existing scrubbing; the delta requires the secret to be absent and `[redacted]` to be present.
- [Single response drops later pages] → Mitigation: pagination is a non-goal; one request, no page parameters.

## Migration Plan

- Single process restart after merge. No store document migration. Existing Gmail and Mail.ru accounts stay valid.
- Rollback: revert the change branch / pull request.

## Open Questions

None. Locked decisions cover the connector id and fields, the constant host, the Authorization header, the check, the four tools, guest boards, 24-hex ids, `ToolFailure` without the body, fake HTTP tests, and no custom admin UI.
