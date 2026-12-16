# connector-trello

## Result
blockers: 0

## Spec
- Trello connector module identity and fields: met
- Trello allowlist is the constant api.trello.com port 443: met
- API key and token travel only in the Authorization header: met
- Trello connection check uses GET /1/members/me: met
- Board and card ids are 24 hexadecimal characters: met
- trello_list_boards lists open boards including a guest board: met
- trello_list_lists lists open lists on a board: met
- trello_list_cards lists open cards without actions: met
- trello_get_card gets one card without actions, comments, or attachments: met
- A non-2xx Trello response is a short ToolFailure without the body: met
- API key and token never appear in Trello tool or admin surfaces: met
- Production registry includes registered product connectors: met

## Checks
- tests: passed — 435 server + 51 web (486 total)
- type check: passed
- lint: passed
- format check: passed
- build: passed

## Review
- note: `git diff origin/main...HEAD` adds `trello` after `gmail` and `mailru` in `productionConnectorRegistry` and a native module under `server/src/connectors/trello/`. No file under `web/`, and no edit to `mcp-gateway-spec.md` or `openspec/specs/`. Every Trello request uses `egressClient.httpsRequest` with host `api.trello.com` and port `443`. The API key and token are placed only in the Authorization header. Invalid ids fail in the tool schema before HTTP, and a 302 stays `Redirect is not allowed`.
- note: all five tasks in `tasks.md` are checked. Every scenario title in the delta specs is the name of a test. `npx openspec validate connector-trello` passed. No explicit `any`, and no secret, raw bearer, or encryption key in the diff.

## E2E
- Production registry lists Trello with API key and Token fields: passed — Connectors showed `Trello`, `Gmail`, and `Mail.ru`; Add account for Trello had `Label`, `API key`, and `Token` (`type=password`) and no host field (`e2e/admin-trello-connection-check-failed.png`)
- Admin connectors list exposes Trello fields and tool names without destinations: passed — `GET /api/connectors` listed `trello` with `API key` and `Token` and the four MCP names and descriptions; host, `inputSchema`, and `handler` absent
- Trello allowlist is the one constant host: passed — every recorded fake request was `api.trello.com:443`; no live host was contacted
- Connection check sends credentials in the Authorization header only: passed — failed create recorded `GET /1/members/me` with the Authorization header equal to the fixture and no fixture secret in the path
- Tool call sends credentials in the Authorization header only: passed — `trello_list_boards` recorded `GET /1/members/me/boards?filter=open` the same way
- Successful check against a fake member response: passed — UI create persisted `Personal boards` with `Enabled`; `POST /api/accounts` 201; secrets absent from the API body and from the DOM after the dialog closed (`e2e/admin-trello-account-created.png`)
- Failed check when Trello returns a non-2xx body: passed — dialog alert `Connection check failed`; Trello stayed `No accounts yet.`; marker and secrets absent from the alert (`e2e/admin-trello-connection-check-failed.png`); API body was exactly `Connection check failed`
- Failed check when the fake server aborts: passed — `e2e/mcp-client.mjs` returned 400 body exactly `Connection check failed`, secrets absent
- Invalid boardId is rejected before HTTP: passed — `trello_list_lists` with a URL board id returned `Invalid tool arguments`; fake request count unchanged
- Invalid cardId is rejected before HTTP: passed — `trello_get_card` with a non-hex id returned `Invalid tool arguments`; fake request count unchanged
- list_cards rejects a short boardId before HTTP: passed — short `boardId` returned `Invalid tool arguments`; fake request count unchanged
- A model-supplied URL is not requested: passed — `trello_list_lists` with an extra `url` made one request to `api.trello.com` for the open-lists path
- Open boards return id, name, and url and do not follow shortUrl: passed — one boards request; result keys were `id`, `name`, and `url`; `shortUrl` was not requested
- Guest board on the member list is kept and can be read: passed — `trello_list_boards` kept both board ids; `trello_list_lists` and `trello_list_cards` read the guest board; no path contained `organization` or `membership`
- Open lists return id, name, and closed: passed — one lists request; result keys were `id`, `name`, and `closed`; secrets absent
- Open cards request an explicit field list and no actions: passed — one cards request with the delta fields list; `actions` and the attachment url were absent
- Get card returns the field list and does not follow url: passed — one card request; result had the delta keys; `shortUrl` and the attachment host were not requested
- Non-2xx card read omits the body and the secrets: passed — MCP error text was exactly `Trello request failed`
- Non-JSON 200 does not echo the body: passed — MCP error text was exactly `Trello request failed`
- Redirect is refused by the existing egress client: passed — MCP error text was exactly `Redirect is not allowed`; one request
- Fixture secrets absent from a tool result that echoed them: passed — card name and description were scrubbed; result contained `[redacted]`
- Failed check and failed tool call do not echo the key or token: passed — admin body and MCP error text omitted both fixture secrets
- Production export includes Trello alongside Gmail and Mail.ru: passed — `GET /api/connectors` and the Connectors screen listed `trello`, `gmail`, and `mailru`
- Empty and unknown bearer identical rejection: passed — both `POST /mcp` returned 401 `Unauthorized`
- MCP vs admin port separation: passed — admin `POST /mcp` 404; MCP `GET /api/connectors` 404
- tools/list exposes Trello MCP names: passed — `trello_list_boards`, `trello_list_lists`, `trello_list_cards`, `trello_get_card` with the delta descriptions; secrets and host absent
- Foreign and disabled account: passed — both calls were rejected; fake request count stayed unchanged
- Check connection on the saved account: passed — UI `Check connection` finished with no alert; a third `GET /1/members/me` was recorded
- Edit account: passed — `API key` and `Token` inputs were empty; dialog copy said secret fields stay blank on edit

## Leaks
- admin UI DOM after the failed dialog was canceled: clean
- admin UI DOM after successful create (dialog dismissed): clean
- admin UI edit dialog inputs: clean — secret fields empty
- admin API `GET /api/connectors`, `POST /api/accounts`, and `GET /api/accounts`: clean
- MCP `tools/list` and `tools/call` results: clean
- MCP error text (invalid ids, non-2xx, non-JSON, redirect, failed tool): clean
- fake request paths: clean — Authorization matched the fixture and the path did not contain it
- browser resource timing: expected `POST /api/accounts` 400 on the failed create and 201 on success; no other failed request
