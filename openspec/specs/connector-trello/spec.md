# connector-trello Specification

## Purpose

Defines the native Trello connector: pasted API key and token, read-only boards, lists, and cards on api.trello.com, including guest boards, without exposing secrets or calling live Trello in tests.

## Requirements

### Requirement: Trello connector module identity and fields

The process SHALL register a native connector with `id` exactly `trello`, display `name` exactly `Trello`, and `kind` exactly `native`. The connector SHALL declare exactly two account fields, both secret and required: `apikey` with English label `API key`, and `token` with English label `Token`. The connector SHALL NOT declare a host field, a help-text property, or any other account field. The connector SHALL NOT run an OAuth flow. The admin connectors list SHALL expose those fields so the existing field-driven account form can render them. The connector SHALL declare exactly four tools with short names `list_boards`, `list_lists`, `list_cards`, and `get_card`, MCP names `trello_list_boards`, `trello_list_lists`, `trello_list_cards`, and `trello_get_card`, and these English descriptions: `List open boards visible to this Trello member, including guest boards.`, `List open lists on a board.`, `List open cards on a board.`, and `Get one card by id.`

#### Scenario: Production registry lists Trello with API key and Token fields

- **GIVEN** the production connector registry module
- **WHEN** its public connector list is read
- **THEN** the list includes a connector with `id` `trello`, `name` `Trello`, and `kind` `native`
- **AND** that connector's fields are exactly `{ name: "apikey", label: "API key", type: "secret", required: true }` and `{ name: "token", label: "Token", type: "secret", required: true }`
- **AND** that connector has no field of type `host`

#### Scenario: Admin connectors list exposes Trello fields and tool names without destinations

- **GIVEN** the admin app is created with the production connector registry
- **WHEN** the client performs `GET /api/connectors`
- **THEN** the JSON array includes one object with `id` `trello`, `name` `Trello`, and `kind` `native`
- **AND** that object's `fields` array is exactly the API key and Token fields from the registry scenario
- **AND** that object's `tools` array names `trello_list_boards`, `trello_list_lists`, `trello_list_cards`, and `trello_get_card` with the English descriptions in this requirement
- **AND** the serialized response body does not include an allowed-destination host, a help-text field, an input schema, or a handler

### Requirement: Trello allowlist is the constant api.trello.com port 443

The Trello connector SHALL declare `allowedDestinations` as exactly one constant pair `{ host: "api.trello.com", port: 443 }`. The connector SHALL NOT take the host or port from model arguments or from an account field. Every Trello HTTPS request SHALL use that host and port. Automated tests SHALL use a fake Trello HTTP server behind the injectable egress transport and SHALL NOT contact live Trello.

#### Scenario: Trello allowlist is the one constant host

- **GIVEN** the Trello connector module from the production registry
- **WHEN** its `allowedDestinations` are read
- **THEN** they are exactly `{ host: "api.trello.com", port: 443 }`

### Requirement: API key and token travel only in the Authorization header

Every Trello request, including the connection check and each tool call, SHALL send the account's `apikey` and `token` only in the Authorization header. The header value SHALL be `OAuth oauth_consumer_key="<apikey>", oauth_token="<token>"`, with the stored field values inserted in those two places. The request path and query string SHALL NOT contain the API key or the token. The connector SHALL NOT put the key or token in the path.

#### Scenario: Connection check sends credentials in the Authorization header only

- **GIVEN** the admin app with the Trello connector and a fake Trello HTTP server that records method, host, port, path, and headers, and that returns HTTP 200 for `GET /1/members/me`
- **AND** the fixture API key and fixture token are known to the test
- **WHEN** the client performs `POST /api/accounts` with connector `trello`, a non-empty label, and those fixture values
- **THEN** the recorded check request is `GET` to host `api.trello.com` and port `443` with path `/1/members/me`
- **AND** the Authorization header is `OAuth oauth_consumer_key="<fixture API key>", oauth_token="<fixture token>"`
- **AND** the path and query string do not contain the fixture API key or the fixture token

#### Scenario: Tool call sends credentials in the Authorization header only

- **GIVEN** an eligible Trello account whose `apikey` and `token` are fixture secrets, and a fake Trello HTTP server that records the `trello_list_boards` request and returns an empty open-boards array
- **WHEN** an authenticated MCP client calls `trello_list_boards` with only the injected account
- **THEN** the recorded request path is `/1/members/me/boards?filter=open`
- **AND** the Authorization header is `OAuth oauth_consumer_key="<fixture API key>", oauth_token="<fixture token>"`
- **AND** the path and query string do not contain the fixture API key or the fixture token

### Requirement: Trello connection check uses GET /1/members/me

The Trello connector's `checkConnection` SHALL receive account field values and the gateway-built egress client. It SHALL send `GET /1/members/me` to `api.trello.com:443` with the Authorization header from this capability. The check SHALL succeed only when that response status is in the range 200 through 299. Any other outcome, including a non-2xx status, a redirect refusal, or a transport failure, SHALL fail the check. The connector SHALL NOT include the response body, the API key, or the token in the error it raises. On failure, the admin API surface SHALL remain the fixed plain text `Connection check failed` with no connector exception text and neither secret. Automated tests SHALL use a fake Trello HTTP server and SHALL NOT contact live Trello.

#### Scenario: Successful check against a fake member response

- **GIVEN** the admin app with the Trello connector and a fake Trello HTTP server that returns HTTP 200 and a JSON member object for `GET /1/members/me`
- **WHEN** the client performs `POST /api/accounts` with connector `trello`, a non-empty label, and fixture API key and token values
- **THEN** the response status is 201
- **AND** the account is persisted
- **AND** the serialized response body does not contain the fixture API key or the fixture token

#### Scenario: Failed check when Trello returns a non-2xx body

- **GIVEN** the admin app with the Trello connector and a fake Trello HTTP server that returns HTTP 401 for `GET /1/members/me` with a body that contains the fixture API key, the fixture token, and the marker `check-body-marker`
- **WHEN** the client performs `POST /api/accounts` with connector `trello` and those fixture values
- **THEN** the response status is 400
- **AND** the response body is exactly the plain text `Connection check failed`
- **AND** the serialized response body does not contain the fixture API key, the fixture token, or `check-body-marker`
- **AND** the account is not saved

#### Scenario: Failed check when the fake server aborts

- **GIVEN** the admin app with the Trello connector and a fake Trello HTTP server that aborts `GET /1/members/me` before a response
- **WHEN** the client performs `POST /api/accounts` with connector `trello` and fixture API key and token values
- **THEN** the response status is 400
- **AND** the response body is exactly the plain text `Connection check failed`
- **AND** the serialized response body does not contain the fixture API key or the fixture token
- **AND** the account is not saved

### Requirement: Board and card ids are 24 hexadecimal characters

Each `boardId` and `cardId` argument SHALL be exactly 24 characters from `0-9`, `a-f`, and `A-F`. The tool arguments schema SHALL reject every other value, including a shorter string, a longer string, a non-hexadecimal string, and a URL, before the connector performs any HTTP request. `trello_list_boards` SHALL declare no model arguments. The connector SHALL NOT interpret a model argument as a URL, a host, or a secret. An extra argument that is not `boardId` or `cardId` SHALL NOT change the request path and SHALL NOT cause a request to any other host.

#### Scenario: Invalid boardId is rejected before HTTP

- **GIVEN** an eligible Trello account and a fake Trello HTTP server whose request count starts at 0
- **WHEN** an authenticated MCP client calls `trello_list_lists` with `boardId` `https://evil.example/board`
- **THEN** the call fails with the MCP error `Invalid tool arguments`
- **AND** the fake Trello HTTP server request count remains 0
- **AND** the error text does not contain the fixture API key or the fixture token

#### Scenario: Invalid cardId is rejected before HTTP

- **GIVEN** an eligible Trello account and a fake Trello HTTP server whose request count starts at 0
- **WHEN** an authenticated MCP client calls `trello_get_card` with `cardId` `zzzzzzzzzzzzzzzzzzzzzzzz`
- **THEN** the call fails with the MCP error `Invalid tool arguments`
- **AND** the fake Trello HTTP server request count remains 0
- **AND** the error text does not contain the fixture API key or the fixture token

#### Scenario: list_cards rejects a short boardId before HTTP

- **GIVEN** an eligible Trello account and a fake Trello HTTP server whose request count starts at 0
- **WHEN** an authenticated MCP client calls `trello_list_cards` with `boardId` `aaaaaaaaaaaaaaaaaaaaaaa`
- **THEN** the call fails with the MCP error `Invalid tool arguments`
- **AND** the fake Trello HTTP server request count remains 0

#### Scenario: A model-supplied URL is not requested

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns an empty JSON array for the open-lists path
- **WHEN** an authenticated MCP client calls `trello_list_lists` with a valid 24-hex `boardId` and an extra `url` argument `https://evil.example/x`
- **THEN** the call succeeds
- **AND** the fake server received exactly one request
- **AND** that request host is `api.trello.com` and its path is `/1/boards/<boardId>/lists?filter=open`

### Requirement: trello_list_boards lists open boards including a guest board

The Trello connector SHALL declare a tool with short name `list_boards` and MCP name `trello_list_boards`. The handler SHALL send exactly one `GET /1/members/me/boards?filter=open` to `api.trello.com:443`. The tool result text SHALL be a JSON array of objects whose keys are exactly `id`, `name`, and `url`, in the order returned by Trello. The connector SHALL NOT filter that array by workspace, organization, or membership. A board present on that list SHALL remain in the result when the member is not a member of that board's workspace. The connector SHALL NOT follow `url` or `shortUrl`. The connector SHALL NOT send a pagination parameter (`page`, `limit`, `before`, or `since`) and SHALL NOT issue a second request for another page.

#### Scenario: Open boards return id, name, and url and do not follow shortUrl

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 200 for `GET /1/members/me/boards?filter=open` with one board object that includes `id`, `name`, `url`, `shortUrl` on a different host, and `idOrganization`
- **WHEN** an authenticated MCP client calls `trello_list_boards` with only the injected account
- **THEN** the fake server received exactly one request, for path `/1/members/me/boards?filter=open` on `api.trello.com:443`
- **AND** the query string does not contain `page`, `limit`, `before`, `since`, `organization`, or `actions`
- **AND** the tool result text is a JSON array of one object whose keys are exactly `id`, `name`, and `url` with the fixture values
- **AND** the result text does not contain `shortUrl` or `idOrganization`
- **AND** the fake server received no request for the `url` or `shortUrl` host

#### Scenario: Guest board on the member list is kept and can be read

- **GIVEN** an eligible Trello account and a fake Trello HTTP server whose `GET /1/members/me` body lists only organization `org-home`
- **AND** `GET /1/members/me/boards?filter=open` returns a home board `aaaaaaaaaaaaaaaaaaaaaaaa` with `idOrganization` `org-home` and a guest board `bbbbbbbbbbbbbbbbbbbbbbbb` with `idOrganization` `org-other`
- **AND** `GET /1/boards/bbbbbbbbbbbbbbbbbbbbbbbb/lists?filter=open` returns one open list `dddddddddddddddddddddddd` with `name` `Guests` and `closed` false
- **AND** `GET /1/boards/bbbbbbbbbbbbbbbbbbbbbbbb/cards?filter=open&fields=id,name,idList,due,pos` returns one open card `cccccccccccccccccccccccc` on that list
- **WHEN** an authenticated MCP client calls `trello_list_boards`
- **THEN** the result includes both board ids `aaaaaaaaaaaaaaaaaaaaaaaa` and `bbbbbbbbbbbbbbbbbbbbbbbb`
- **AND** the fake server received no path containing `organization` or `membership`
- **WHEN** the client calls `trello_list_lists` with `boardId` `bbbbbbbbbbbbbbbbbbbbbbbb`
- **THEN** the result includes list id `dddddddddddddddddddddddd`
- **WHEN** the client calls `trello_list_cards` with `boardId` `bbbbbbbbbbbbbbbbbbbbbbbb`
- **THEN** the result includes card id `cccccccccccccccccccccccc`
- **AND** the cards request path is `/1/boards/bbbbbbbbbbbbbbbbbbbbbbbb/cards?filter=open&fields=id,name,idList,due,pos`
- **AND** that cards request query does not contain `actions`

### Requirement: trello_list_lists lists open lists on a board

The Trello connector SHALL declare a tool with short name `list_lists` and MCP name `trello_list_lists`. The only model argument SHALL be required `boardId`. For a valid id the handler SHALL send exactly one `GET /1/boards/{boardId}/lists?filter=open` to `api.trello.com:443`. The tool result text SHALL be a JSON array of objects whose keys are exactly `id`, `name`, and `closed`. The connector SHALL NOT send a pagination parameter and SHALL NOT issue a second request.

#### Scenario: Open lists return id, name, and closed

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 200 for the open-lists path of board `aaaaaaaaaaaaaaaaaaaaaaaa` with one list that also includes an extra `pos` field
- **WHEN** an authenticated MCP client calls `trello_list_lists` with `boardId` `aaaaaaaaaaaaaaaaaaaaaaaa`
- **THEN** the fake server received exactly one request, for path `/1/boards/aaaaaaaaaaaaaaaaaaaaaaaa/lists?filter=open` on `api.trello.com:443`
- **AND** the tool result text is a JSON array of one object whose keys are exactly `id`, `name`, and `closed` with the fixture values
- **AND** the result text does not contain the fixture API key or the fixture token

### Requirement: trello_list_cards lists open cards without actions

The Trello connector SHALL declare a tool with short name `list_cards` and MCP name `trello_list_cards`. The only model argument SHALL be required `boardId`. For a valid id the handler SHALL send exactly one `GET /1/boards/{boardId}/cards?filter=open&fields=id,name,idList,due,pos` to `api.trello.com:443`. The request SHALL NOT include an `actions` parameter. The tool result text SHALL be a JSON array of objects whose keys are exactly `id`, `name`, `idList`, `due`, and `pos`. The connector SHALL NOT request or return card actions, comments, or attachments. The connector SHALL NOT send a pagination parameter and SHALL NOT issue a second request.

#### Scenario: Open cards request an explicit field list and no actions

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 200 for the open-cards path of board `aaaaaaaaaaaaaaaaaaaaaaaa` with one card that also includes `actions`, `desc`, and an attachment url
- **WHEN** an authenticated MCP client calls `trello_list_cards` with `boardId` `aaaaaaaaaaaaaaaaaaaaaaaa`
- **THEN** the fake server received exactly one request, for path `/1/boards/aaaaaaaaaaaaaaaaaaaaaaaa/cards?filter=open&fields=id,name,idList,due,pos`
- **AND** that request query does not contain `actions`, `attachments`, or `comments`
- **AND** the tool result text is a JSON array of one object whose keys are exactly `id`, `name`, `idList`, `due`, and `pos`
- **AND** the result text does not contain `actions` or the attachment url
- **AND** the fake server received no request for the attachment url

### Requirement: trello_get_card gets one card without actions, comments, or attachments

The Trello connector SHALL declare a tool with short name `get_card` and MCP name `trello_get_card`. The only model argument SHALL be required `cardId`. For a valid id the handler SHALL send exactly one `GET /1/cards/{cardId}?fields=id,name,desc,idList,idBoard,due,closed,url,pos` to `api.trello.com:443`. The request SHALL NOT include `actions`, comments, or attachments. The tool result text SHALL be a JSON object whose keys are exactly `id`, `name`, `desc`, `idList`, `idBoard`, `due`, `closed`, `url`, and `pos`. The connector SHALL NOT follow `url`, `shortUrl`, or an attachment url. The connector SHALL NOT issue a second request.

#### Scenario: Get card returns the field list and does not follow url

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 200 for `GET /1/cards/cccccccccccccccccccccccc` with those fields plus `actions`, `shortUrl`, and an attachment url on another host
- **WHEN** an authenticated MCP client calls `trello_get_card` with `cardId` `cccccccccccccccccccccccc`
- **THEN** the fake server received exactly one request, for path `/1/cards/cccccccccccccccccccccccc?fields=id,name,desc,idList,idBoard,due,closed,url,pos` on `api.trello.com:443`
- **AND** that request query does not contain `actions`, `attachments`, or `comments`
- **AND** the tool result text is a JSON object whose keys are exactly `id`, `name`, `desc`, `idList`, `idBoard`, `due`, `closed`, `url`, and `pos`
- **AND** the result text does not contain `actions`, `shortUrl`, or the attachment url
- **AND** the fake server received no request for the card `url` host or the attachment host

### Requirement: A non-2xx Trello response is a short ToolFailure without the body

When a Trello tool request returns a status outside 200 through 299, the handler SHALL fail with a `ToolFailure` whose message is exactly `Trello request failed`. That message SHALL NOT include the response body, the response status line, the API key, or the token. A 2xx body that is not the JSON shape required by that tool SHALL fail the same way and SHALL NOT include the response body. The MCP error text SHALL be exactly `Trello request failed`. A redirect SHALL remain the existing egress failure `Redirect is not allowed` and SHALL NOT be followed. Automated tests SHALL use a fake Trello HTTP server.

#### Scenario: Non-2xx card read omits the body and the secrets

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 500 for `GET /1/cards/cccccccccccccccccccccccc` with a body that contains the fixture API key, the fixture token, and the marker `tool-body-marker`
- **WHEN** an authenticated MCP client calls `trello_get_card` with `cardId` `cccccccccccccccccccccccc`
- **THEN** the MCP error text is exactly `Trello request failed`
- **AND** the error text does not contain `tool-body-marker`, the fixture API key, or the fixture token

#### Scenario: Non-JSON 200 does not echo the body

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 200 for the open-boards path with a body that is not JSON and contains the marker `tool-body-marker`
- **WHEN** an authenticated MCP client calls `trello_list_boards`
- **THEN** the MCP error text is exactly `Trello request failed`
- **AND** the error text does not contain `tool-body-marker`, the fixture API key, or the fixture token

#### Scenario: Redirect is refused by the existing egress client

- **GIVEN** an eligible Trello account and a fake Trello HTTP server that returns HTTP 302 for the open-boards path with a Location of `https://evil.example/next` and a body that contains the fixture token
- **WHEN** an authenticated MCP client calls `trello_list_boards`
- **THEN** the MCP error text is exactly `Redirect is not allowed`
- **AND** the fake server received exactly one request
- **AND** the error text does not contain `evil.example`, the fixture API key, or the fixture token

### Requirement: API key and token never appear in Trello tool or admin surfaces

The Trello API key and token SHALL NOT appear in tool result text, MCP error text, or admin API response bodies for create, list, or check paths that involve a Trello account. Existing secret scrubbing SHALL still apply. Tests SHALL use fixture secrets and a body marker and assert that a failed check and a failed tool call do not echo the key or the token.

#### Scenario: Fixture secrets absent from a tool result that echoed them

- **GIVEN** an eligible Trello account whose `apikey` and `token` are fixture secrets, and a fake card whose `name` is the fixture API key and whose `desc` is the fixture token
- **WHEN** an authenticated MCP client calls `trello_get_card` for that card
- **THEN** the tool result text does not contain the fixture API key or the fixture token
- **AND** the tool result text contains `[redacted]`

#### Scenario: Failed check and failed tool call do not echo the key or token

- **GIVEN** fixture API key and token values that the fake Trello HTTP server copies into a failed check body and into a failed tool body
- **WHEN** the client performs `POST /api/accounts` and the check fails
- **THEN** the admin response body does not contain the fixture API key or the fixture token
- **WHEN** an authenticated MCP client calls a Trello tool and the fake server returns a non-2xx response whose body contains both fixture secrets
- **THEN** the MCP error text does not contain the fixture API key or the fixture token
