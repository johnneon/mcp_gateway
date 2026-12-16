/**
 * Throwaway MCP and admin HTTP client for connector-trello.
 * Uses the fake egress from this change. Does not contact live Trello.
 * Run from the repository root after npm run build:
 *   node openspec/changes/connector-trello/e2e/mcp-client.mjs
 */
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { productionConnectorRegistry } from '../../../../server/dist/connectors/registry.js';
import { createAdminApp } from '../../../../server/dist/http/createAdminApp.js';
import { createMcpApp } from '../../../../server/dist/http/createMcpApp.js';
import { hashToken } from '../../../../server/dist/token/token.js';

const FIXTURE_API_KEY = 'trello-e2e-api-key-UNIQUE';
const FIXTURE_TOKEN = 'trello-e2e-token-UNIQUE';
const BEARER = 'trello-e2e-bearer-UNIQUE';
const UNKNOWN_BEARER = 'trello-e2e-unknown-bearer-UNIQUE';
const ACCOUNT_ID = 'trello-e2e-acc-1';
const DISABLED_ID = 'trello-e2e-acc-disabled';
const FOREIGN_ID = 'trello-e2e-acc-foreign';
const BOARD_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const GUEST_BOARD_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CARD_ID = 'cccccccccccccccccccccccc';
const LIST_ID = 'dddddddddddddddddddddddd';
const SHORT_BOARD_ID = 'aaaaaaaaaaaaaaaaaaaaaaa';
const INVALID_CARD_ID = 'zzzzzzzzzzzzzzzzzzzzzzzz';
const ATTACHMENT_URL = 'https://files.example/attach.bin';
const BOARD_URL = 'https://trello.com/b/home';
const SHORT_URL = 'https://short.example/b/home';
const CARD_URL = 'https://trello.com/c/card';
const CARDS_PATH = `/1/boards/${BOARD_ID}/cards?filter=open&fields=id,name,idList,due,pos`;
const GUEST_CARDS_PATH = `/1/boards/${GUEST_BOARD_ID}/cards?filter=open&fields=id,name,idList,due,pos`;
const CARD_PATH = `/1/cards/${CARD_ID}?fields=id,name,desc,idList,idBoard,due,closed,url,pos`;

const LIST_BOARDS_DESCRIPTION =
  'List open boards visible to this Trello member, including guest boards.';
const LIST_LISTS_DESCRIPTION = 'List open lists on a board.';
const LIST_CARDS_DESCRIPTION = 'List open cards on a board.';
const GET_CARD_DESCRIPTION = 'Get one card by id.';

const results = [];

function pass(name, detail) {
  results.push({ name, ok: true, detail });
  console.log(`PASS ${name} — ${detail}`);
}

function fail(name, detail) {
  results.push({ name, ok: false, detail });
  console.error(`FAIL ${name} — ${detail}`);
}

function hasSecret(text) {
  return text.includes(FIXTURE_API_KEY) || text.includes(FIXTURE_TOKEN);
}

function safe(text) {
  const value = String(text);
  if (hasSecret(value)) {
    return '[response contained fixture secret]';
  }
  return value.length > 400 ? `${value.slice(0, 400)}…` : value;
}

function authorizationValue() {
  return `OAuth oauth_consumer_key="${FIXTURE_API_KEY}", oauth_token="${FIXTURE_TOKEN}"`;
}

function createMemoryStore(initial) {
  let document = structuredClone(initial);
  return {
    read() {
      return structuredClone(document);
    },
    async replace(next) {
      document = structuredClone(next);
    },
  };
}

function seededStore() {
  return createMemoryStore({
    accounts: [
      {
        id: ACCOUNT_ID,
        connector: 'trello',
        label: 'Boards',
        enabled: true,
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      },
      {
        id: DISABLED_ID,
        connector: 'trello',
        label: 'Disabled boards',
        enabled: false,
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      },
      {
        id: FOREIGN_ID,
        connector: 'trello',
        label: 'Foreign boards',
        enabled: true,
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      },
    ],
    configurations: [
      {
        id: 'cfg-1',
        name: 'Trello Config',
        tokenHash: hashToken(BEARER),
        enabled: true,
        accountIds: [ACCOUNT_ID, DISABLED_ID],
      },
    ],
  });
}

function createFake() {
  const requests = [];
  let onRequest = () => ({ status: 200, body: '[]' });
  return {
    requests,
    setHandler(next) {
      onRequest = next;
    },
    clear() {
      requests.length = 0;
    },
    httpsRequest(params) {
      const recorded = {
        method: params.method,
        host: params.host,
        port: params.port,
        path: params.path,
        headers: { ...params.headers },
      };
      requests.push(recorded);
      const decision = onRequest(recorded);
      if (decision === 'abort') {
        return Promise.reject(new Error('The Trello connection was aborted'));
      }
      return Promise.resolve({
        status: decision.status,
        headers: { ...(decision.headers ?? {}) },
        body: Buffer.from(decision.body ?? '', 'utf8'),
      });
    },
    tlsConnect() {
      return Promise.reject(new Error('tlsConnect is not used'));
    },
    tlsSession() {
      return Promise.reject(new Error('tlsSession is not used'));
    },
  };
}

function listen(app) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no address'));
        return;
      }
      resolve({ server, port: address.port });
    });
    server.on('error', reject);
  });
}

function toolText(result) {
  if (typeof result !== 'object' || result === null) {
    return '';
  }
  const content = result.content;
  if (!Array.isArray(content)) {
    return '';
  }
  const parts = [];
  for (const part of content) {
    if (typeof part === 'object' && part !== null && typeof part.text === 'string') {
      parts.push(part.text);
    }
  }
  return parts.join('\n');
}

function protocolErrorText(message) {
  let text = message;
  const prefix = /^MCP error -?\d+: /;
  while (prefix.test(text)) {
    text = text.replace(prefix, '');
  }
  return text;
}

function queryOf(path) {
  const splitAt = path.indexOf('?');
  return splitAt === -1 ? '' : path.slice(splitAt + 1);
}

function secretsInRequest(recorded) {
  return recorded.path.includes(FIXTURE_API_KEY) || recorded.path.includes(FIXTURE_TOKEN);
}

async function callTool(client, name, args) {
  try {
    const result = await client.callTool({ name, arguments: args });
    const text = toolText(result);
    if (result !== null && typeof result === 'object' && result.isError === true) {
      return { ok: false, text: protocolErrorText(text), raw: text };
    }
    return { ok: true, text, raw: text };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, text: protocolErrorText(message), raw: message };
  }
}

async function httpText(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  return { status: response.status, text };
}

const fake = createFake();
const store = seededStore();
const registry = productionConnectorRegistry;
const adminApp = createAdminApp({
  store,
  connectorRegistry: registry,
  egressTransport: fake,
});
const mcpApp = createMcpApp({
  store,
  connectorRegistry: registry,
  egressTransport: fake,
});

const admin = await listen(adminApp);
const mcp = await listen(mcpApp);
const adminUrl = `http://127.0.0.1:${admin.port}`;
const mcpUrl = `http://127.0.0.1:${mcp.port}`;

const transport = new StreamableHTTPClientTransport(new URL(`${mcpUrl}/mcp`), {
  requestInit: { headers: { Authorization: `Bearer ${BEARER}` } },
});
const client = new Client({ name: 'trello-e2e', version: '0.0.0' });
await client.connect(transport);

try {
  const connectors = await httpText(`${adminUrl}/api/connectors`);
  if (connectors.status !== 200) {
    fail('Admin connectors list exposes Trello fields and tool names without destinations', `status ${connectors.status}`);
  } else if (hasSecret(connectors.text) || connectors.text.includes('api.trello.com')) {
    fail(
      'Admin connectors list exposes Trello fields and tool names without destinations',
      'response included a fixture secret or the allowlisted host',
    );
  } else {
    const body = JSON.parse(connectors.text);
    const trello = body.find((row) => row.id === 'trello');
    const ids = body.map((row) => row.id);
    const tools = trello?.tools ?? [];
    const fieldsOk =
      JSON.stringify(trello?.fields) ===
      JSON.stringify([
        { name: 'apikey', label: 'API key', type: 'secret', required: true },
        { name: 'token', label: 'Token', type: 'secret', required: true },
      ]);
    const toolsOk =
      tools.length === 4 &&
      tools[0]?.name === 'trello_list_boards' &&
      tools[0]?.description === LIST_BOARDS_DESCRIPTION &&
      tools[1]?.name === 'trello_list_lists' &&
      tools[1]?.description === LIST_LISTS_DESCRIPTION &&
      tools[2]?.name === 'trello_list_cards' &&
      tools[2]?.description === LIST_CARDS_DESCRIPTION &&
      tools[3]?.name === 'trello_get_card' &&
      tools[3]?.description === GET_CARD_DESCRIPTION;
    const hidden =
      !connectors.text.includes('inputSchema') &&
      !connectors.text.includes('handler') &&
      !connectors.text.includes('allowedDestinations') &&
      !connectors.text.includes('helpText');
    if (trello?.name === 'Trello' && trello?.kind === 'native' && fieldsOk && toolsOk && hidden) {
      pass(
        'Admin connectors list exposes Trello fields and tool names without destinations',
        'GET /api/connectors listed Trello fields and four tool names; host, schema, and handler absent',
      );
    } else {
      fail(
        'Admin connectors list exposes Trello fields and tool names without destinations',
        safe(JSON.stringify({ name: trello?.name, kind: trello?.kind, fieldsOk, toolsOk, hidden })),
      );
    }
    if (ids.includes('trello') && ids.includes('gmail') && ids.includes('mailru')) {
      pass(
        'Production export includes Trello alongside Gmail and Mail.ru',
        'GET /api/connectors included trello, gmail, and mailru',
      );
    } else {
      fail('Production export includes Trello alongside Gmail and Mail.ru', safe(ids.join(',')));
    }
  }

  fake.clear();
  fake.setHandler(() => ({
    status: 401,
    body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN} check-body-marker`,
  }));
  const failedCheck = await httpText(`${adminUrl}/api/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      connector: 'trello',
      label: 'Boards',
      values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
    }),
  });
  const failedRecorded = fake.requests[0];
  if (
    failedCheck.status === 400 &&
    failedCheck.text === 'Connection check failed' &&
    !hasSecret(failedCheck.text) &&
    !failedCheck.text.includes('check-body-marker') &&
    failedRecorded?.method === 'GET' &&
    failedRecorded.host === 'api.trello.com' &&
    failedRecorded.port === 443 &&
    failedRecorded.path === '/1/members/me' &&
    failedRecorded.headers.Authorization === authorizationValue() &&
    !secretsInRequest(failedRecorded)
  ) {
    pass(
      'Failed check when Trello returns a non-2xx body',
      'POST /api/accounts returned 400 Connection check failed; marker and secrets absent',
    );
    pass(
      'Connection check sends credentials in the Authorization header only',
      'GET /1/members/me on api.trello.com:443; Authorization matched; path had no secrets',
    );
  } else {
    fail(
      'Failed check when Trello returns a non-2xx body',
      `status ${failedCheck.status} body ${safe(failedCheck.text)} requests ${fake.requests.length}`,
    );
  }

  fake.clear();
  fake.setHandler(() => 'abort');
  const aborted = await httpText(`${adminUrl}/api/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      connector: 'trello',
      label: 'Boards',
      values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
    }),
  });
  if (aborted.status === 400 && aborted.text === 'Connection check failed' && !hasSecret(aborted.text)) {
    pass(
      'Failed check when the fake server aborts',
      'POST /api/accounts returned 400 Connection check failed; secrets absent',
    );
  } else {
    fail('Failed check when the fake server aborts', `status ${aborted.status} body ${safe(aborted.text)}`);
  }

  fake.clear();
  fake.setHandler(() => ({ status: 200, body: '{"id":"member-1","username":"ada"}' }));
  const created = await httpText(`${adminUrl}/api/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      connector: 'trello',
      label: 'Personal boards',
      values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
    }),
  });
  const listed = await httpText(`${adminUrl}/api/accounts`);
  if (
    created.status === 201 &&
    !hasSecret(created.text) &&
    !hasSecret(listed.text) &&
    listed.text.includes('Personal boards')
  ) {
    pass(
      'Successful check against a fake member response',
      'POST /api/accounts returned 201 and listed Personal boards; secrets absent from both bodies',
    );
  } else {
    fail(
      'Successful check against a fake member response',
      `create ${created.status} ${safe(created.text)} list ${listed.status} ${safe(listed.text)}`,
    );
  }

  const adminMcp = await httpText(`${adminUrl}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${BEARER}`,
    },
    body: '{}',
  });
  const mcpAdmin = await httpText(`${mcpUrl}/api/connectors`);
  if (adminMcp.status === 404 && adminMcp.text === 'Not Found' && mcpAdmin.status === 404 && mcpAdmin.text === 'Not Found') {
    pass('MCP vs admin port separation', 'admin POST /mcp was 404; MCP GET /api/connectors was 404');
  } else {
    fail(
      'MCP vs admin port separation',
      `admin /mcp ${adminMcp.status} ${safe(adminMcp.text)}; mcp /api/connectors ${mcpAdmin.status} ${safe(mcpAdmin.text)}`,
    );
  }

  const emptyBearer = await httpText(`${mcpUrl}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  const unknownBearer = await httpText(`${mcpUrl}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${UNKNOWN_BEARER}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  if (
    emptyBearer.status === unknownBearer.status &&
    emptyBearer.text === unknownBearer.text &&
    emptyBearer.status === 401 &&
    emptyBearer.text === 'Unauthorized' &&
    !hasSecret(emptyBearer.text) &&
    !hasSecret(unknownBearer.text)
  ) {
    pass('Empty and unknown bearer identical rejection', 'both POST /mcp returned 401 Unauthorized');
  } else {
    fail(
      'Empty and unknown bearer identical rejection',
      `empty ${emptyBearer.status} ${safe(emptyBearer.text)}; unknown ${unknownBearer.status} ${safe(unknownBearer.text)}`,
    );
  }

  const listedTools = await client.listTools();
  const listedJson = JSON.stringify(listedTools);
  const byName = new Map(listedTools.tools.map((tool) => [tool.name, tool.description]));
  if (
    byName.get('trello_list_boards') === LIST_BOARDS_DESCRIPTION &&
    byName.get('trello_list_lists') === LIST_LISTS_DESCRIPTION &&
    byName.get('trello_list_cards') === LIST_CARDS_DESCRIPTION &&
    byName.get('trello_get_card') === GET_CARD_DESCRIPTION &&
    !hasSecret(listedJson) &&
    !listedJson.includes('api.trello.com')
  ) {
    pass(
      'tools/list exposes Trello MCP names',
      'four Trello tools with the delta descriptions; secrets and host absent',
    );
  } else {
    fail('tools/list exposes Trello MCP names', safe(listedJson));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === '/1/members/me/boards?filter=open') {
      return { status: 200, body: '[]' };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const authCall = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  const authRequest = fake.requests[0];
  if (
    authCall.ok &&
    authCall.text === '[]' &&
    fake.requests.length === 1 &&
    authRequest?.path === '/1/members/me/boards?filter=open' &&
    authRequest.host === 'api.trello.com' &&
    authRequest.port === 443 &&
    authRequest.headers.Authorization === authorizationValue() &&
    !secretsInRequest(authRequest) &&
    !hasSecret(authCall.raw)
  ) {
    pass(
      'Tool call sends credentials in the Authorization header only',
      'trello_list_boards requested /1/members/me/boards?filter=open; path had no secrets',
    );
  } else {
    fail(
      'Tool call sends credentials in the Authorization header only',
      `ok ${authCall.ok} requests ${fake.requests.length} path ${authRequest?.path ?? 'none'} ${safe(authCall.raw)}`,
    );
  }

  const beforeInvalid = fake.requests.length;
  const invalidBoard = await callTool(client, 'trello_list_lists', {
    account: ACCOUNT_ID,
    boardId: 'https://evil.example/board',
  });
  if (
    !invalidBoard.ok &&
    invalidBoard.text === 'Invalid tool arguments' &&
    fake.requests.length === beforeInvalid &&
    !hasSecret(invalidBoard.raw)
  ) {
    pass('Invalid boardId is rejected before HTTP', 'MCP error Invalid tool arguments; request count unchanged');
  } else {
    fail('Invalid boardId is rejected before HTTP', safe(invalidBoard.raw));
  }

  const invalidCard = await callTool(client, 'trello_get_card', {
    account: ACCOUNT_ID,
    cardId: INVALID_CARD_ID,
  });
  if (
    !invalidCard.ok &&
    invalidCard.text === 'Invalid tool arguments' &&
    fake.requests.length === beforeInvalid &&
    !hasSecret(invalidCard.raw)
  ) {
    pass('Invalid cardId is rejected before HTTP', 'MCP error Invalid tool arguments; request count unchanged');
  } else {
    fail('Invalid cardId is rejected before HTTP', safe(invalidCard.raw));
  }

  const shortBoard = await callTool(client, 'trello_list_cards', {
    account: ACCOUNT_ID,
    boardId: SHORT_BOARD_ID,
  });
  if (!shortBoard.ok && shortBoard.text === 'Invalid tool arguments' && fake.requests.length === beforeInvalid) {
    pass('list_cards rejects a short boardId before HTTP', 'MCP error Invalid tool arguments; request count unchanged');
  } else {
    fail('list_cards rejects a short boardId before HTTP', safe(shortBoard.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === `/1/boards/${BOARD_ID}/lists?filter=open`) {
      return { status: 200, body: '[]' };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const extraUrl = await callTool(client, 'trello_list_lists', {
    account: ACCOUNT_ID,
    boardId: BOARD_ID,
    url: 'https://evil.example/x',
  });
  if (
    extraUrl.ok &&
    extraUrl.text === '[]' &&
    fake.requests.length === 1 &&
    fake.requests[0]?.host === 'api.trello.com' &&
    fake.requests[0]?.path === `/1/boards/${BOARD_ID}/lists?filter=open`
  ) {
    pass(
      'A model-supplied URL is not requested',
      'one request to api.trello.com for the open-lists path',
    );
  } else {
    fail('A model-supplied URL is not requested', `requests ${fake.requests.length} ${safe(extraUrl.raw)}`);
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === '/1/members/me/boards?filter=open') {
      return {
        status: 200,
        body: JSON.stringify([
          {
            id: BOARD_ID,
            name: 'Home',
            url: BOARD_URL,
            shortUrl: SHORT_URL,
            idOrganization: 'org-home',
          },
        ]),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const boards = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  const boardQuery = queryOf(fake.requests[0]?.path ?? '');
  const boardRows = boards.ok ? JSON.parse(boards.text) : [];
  const paginationAbsent = ['page', 'limit', 'before', 'since', 'organization', 'actions'].every(
    (name) => !boardQuery.includes(name),
  );
  if (
    boards.ok &&
    fake.requests.length === 1 &&
    fake.requests[0]?.path === '/1/members/me/boards?filter=open' &&
    fake.requests[0]?.host === 'api.trello.com' &&
    fake.requests[0]?.port === 443 &&
    paginationAbsent &&
    boardRows.length === 1 &&
    JSON.stringify(Object.keys(boardRows[0])) === JSON.stringify(['id', 'name', 'url']) &&
    boardRows[0].id === BOARD_ID &&
    boardRows[0].name === 'Home' &&
    boardRows[0].url === BOARD_URL &&
    !boards.text.includes('shortUrl') &&
    !boards.text.includes('idOrganization') &&
    fake.requests.every((recorded) => recorded.host === 'api.trello.com')
  ) {
    pass(
      'Open boards return id, name, and url and do not follow shortUrl',
      'one boards request; result keys id, name, url; shortUrl was not requested',
    );
  } else {
    fail('Open boards return id, name, and url and do not follow shortUrl', safe(boards.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === '/1/members/me') {
      return { status: 200, body: JSON.stringify({ idOrganizations: ['org-home'] }) };
    }
    if (recorded.path === '/1/members/me/boards?filter=open') {
      return {
        status: 200,
        body: JSON.stringify([
          { id: BOARD_ID, name: 'Home', url: BOARD_URL, idOrganization: 'org-home' },
          {
            id: GUEST_BOARD_ID,
            name: 'Guest',
            url: 'https://trello.com/b/guest',
            idOrganization: 'org-other',
          },
        ]),
      };
    }
    if (recorded.path === `/1/boards/${GUEST_BOARD_ID}/lists?filter=open`) {
      return {
        status: 200,
        body: JSON.stringify([{ id: LIST_ID, name: 'Guests', closed: false }]),
      };
    }
    if (recorded.path === GUEST_CARDS_PATH) {
      return {
        status: 200,
        body: JSON.stringify([{ id: CARD_ID, name: 'Hello', idList: LIST_ID, due: null, pos: 1 }]),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const guestBoards = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  const guestLists = await callTool(client, 'trello_list_lists', {
    account: ACCOUNT_ID,
    boardId: GUEST_BOARD_ID,
  });
  const guestCards = await callTool(client, 'trello_list_cards', {
    account: ACCOUNT_ID,
    boardId: GUEST_BOARD_ID,
  });
  const cardsRequest = fake.requests.find((recorded) => recorded.path === GUEST_CARDS_PATH);
  const noOrgPath = fake.requests.every(
    (recorded) => !recorded.path.includes('organization') && !recorded.path.includes('membership'),
  );
  if (
    guestBoards.ok &&
    guestBoards.text.includes(BOARD_ID) &&
    guestBoards.text.includes(GUEST_BOARD_ID) &&
    guestLists.ok &&
    guestLists.text.includes(LIST_ID) &&
    guestCards.ok &&
    guestCards.text.includes(CARD_ID) &&
    cardsRequest !== undefined &&
    !queryOf(cardsRequest.path).includes('actions') &&
    noOrgPath
  ) {
    pass(
      'Guest board on the member list is kept and can be read',
      'list_boards kept both ids; list_lists and list_cards read the guest board; no organization or membership path',
    );
  } else {
    fail('Guest board on the member list is kept and can be read', safe(guestCards.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === `/1/boards/${BOARD_ID}/lists?filter=open`) {
      return {
        status: 200,
        body: JSON.stringify([
          { id: LIST_ID, name: 'Doing', closed: false, pos: 16384 },
        ]),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const lists = await callTool(client, 'trello_list_lists', { account: ACCOUNT_ID, boardId: BOARD_ID });
  const listRows = lists.ok ? JSON.parse(lists.text) : [];
  if (
    lists.ok &&
    fake.requests.length === 1 &&
    fake.requests[0]?.path === `/1/boards/${BOARD_ID}/lists?filter=open` &&
    fake.requests[0]?.host === 'api.trello.com' &&
    fake.requests[0]?.port === 443 &&
    listRows.length === 1 &&
    JSON.stringify(Object.keys(listRows[0])) === JSON.stringify(['id', 'name', 'closed']) &&
    listRows[0].id === LIST_ID &&
    listRows[0].name === 'Doing' &&
    listRows[0].closed === false &&
    !hasSecret(lists.text)
  ) {
    pass(
      'Open lists return id, name, and closed',
      'one lists request; result keys id, name, closed; secrets absent',
    );
  } else {
    fail('Open lists return id, name, and closed', safe(lists.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === CARDS_PATH) {
      return {
        status: 200,
        body: JSON.stringify([
          {
            id: CARD_ID,
            name: 'Write spec',
            idList: LIST_ID,
            due: '2026-01-02T00:00:00.000Z',
            pos: 32,
            actions: [{ type: 'comment' }],
            desc: 'hidden description',
            attachments: [{ url: ATTACHMENT_URL }],
          },
        ]),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const cards = await callTool(client, 'trello_list_cards', { account: ACCOUNT_ID, boardId: BOARD_ID });
  const cardQuery = queryOf(fake.requests[0]?.path ?? '');
  const cardRows = cards.ok ? JSON.parse(cards.text) : [];
  if (
    cards.ok &&
    fake.requests.length === 1 &&
    fake.requests[0]?.path === CARDS_PATH &&
    !cardQuery.includes('actions') &&
    !cardQuery.includes('attachments') &&
    !cardQuery.includes('comments') &&
    cardRows.length === 1 &&
    JSON.stringify(Object.keys(cardRows[0])) === JSON.stringify(['id', 'name', 'idList', 'due', 'pos']) &&
    !cards.text.includes('actions') &&
    !cards.text.includes(ATTACHMENT_URL) &&
    fake.requests.every((recorded) => recorded.host === 'api.trello.com')
  ) {
    pass(
      'Open cards request an explicit field list and no actions',
      'one cards request with the fields list; actions and the attachment url were absent',
    );
  } else {
    fail('Open cards request an explicit field list and no actions', safe(cards.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === CARD_PATH) {
      return {
        status: 200,
        body: JSON.stringify({
          id: CARD_ID,
          name: 'Write spec',
          desc: 'Card body',
          idList: LIST_ID,
          idBoard: BOARD_ID,
          due: null,
          closed: false,
          url: CARD_URL,
          pos: 32,
          actions: [{ type: 'comment' }],
          shortUrl: 'https://short.example/c/card',
          attachments: [{ url: ATTACHMENT_URL }],
        }),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const got = await callTool(client, 'trello_get_card', { account: ACCOUNT_ID, cardId: CARD_ID });
  const gotQuery = queryOf(fake.requests[0]?.path ?? '');
  const gotRow = got.ok ? JSON.parse(got.text) : {};
  if (
    got.ok &&
    fake.requests.length === 1 &&
    fake.requests[0]?.path === CARD_PATH &&
    fake.requests[0]?.host === 'api.trello.com' &&
    fake.requests[0]?.port === 443 &&
    !gotQuery.includes('actions') &&
    !gotQuery.includes('attachments') &&
    !gotQuery.includes('comments') &&
    JSON.stringify(Object.keys(gotRow)) ===
      JSON.stringify(['id', 'name', 'desc', 'idList', 'idBoard', 'due', 'closed', 'url', 'pos']) &&
    gotRow.url === CARD_URL &&
    !got.text.includes('actions') &&
    !got.text.includes('shortUrl') &&
    !got.text.includes(ATTACHMENT_URL) &&
    fake.requests.every((recorded) => recorded.host === 'api.trello.com')
  ) {
    pass(
      'Get card returns the field list and does not follow url',
      'one card request; result had the delta keys; shortUrl and the attachment host were not requested',
    );
  } else {
    fail('Get card returns the field list and does not follow url', safe(got.raw));
  }

  fake.clear();
  fake.setHandler(() => ({
    status: 500,
    body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN} tool-body-marker`,
  }));
  const non2xx = await callTool(client, 'trello_get_card', { account: ACCOUNT_ID, cardId: CARD_ID });
  if (
    !non2xx.ok &&
    non2xx.text === 'Trello request failed' &&
    !non2xx.raw.includes('tool-body-marker') &&
    !hasSecret(non2xx.raw)
  ) {
    pass(
      'Non-2xx card read omits the body and the secrets',
      'MCP error text was exactly Trello request failed',
    );
  } else {
    fail('Non-2xx card read omits the body and the secrets', safe(non2xx.raw));
  }

  fake.clear();
  fake.setHandler(() => ({
    status: 200,
    body: `tool-body-marker ${FIXTURE_API_KEY} ${FIXTURE_TOKEN}`,
  }));
  const nonJson = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  if (
    !nonJson.ok &&
    nonJson.text === 'Trello request failed' &&
    !nonJson.raw.includes('tool-body-marker') &&
    !hasSecret(nonJson.raw)
  ) {
    pass('Non-JSON 200 does not echo the body', 'MCP error text was exactly Trello request failed');
  } else {
    fail('Non-JSON 200 does not echo the body', safe(nonJson.raw));
  }

  fake.clear();
  fake.setHandler(() => ({
    status: 302,
    headers: { location: 'https://evil.example/next' },
    body: FIXTURE_TOKEN,
  }));
  const redirect = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  if (
    !redirect.ok &&
    redirect.text === 'Redirect is not allowed' &&
    fake.requests.length === 1 &&
    !redirect.raw.includes('evil.example') &&
    !hasSecret(redirect.raw)
  ) {
    pass(
      'Redirect is refused by the existing egress client',
      'MCP error text was exactly Redirect is not allowed; one request',
    );
  } else {
    fail('Redirect is refused by the existing egress client', safe(redirect.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === CARD_PATH) {
      return {
        status: 200,
        body: JSON.stringify({
          id: CARD_ID,
          name: FIXTURE_API_KEY,
          desc: FIXTURE_TOKEN,
          idList: LIST_ID,
          idBoard: BOARD_ID,
          due: null,
          closed: false,
          url: CARD_URL,
          pos: 1,
        }),
      };
    }
    return { status: 500, body: 'unexpected-path' };
  });
  const echoed = await callTool(client, 'trello_get_card', { account: ACCOUNT_ID, cardId: CARD_ID });
  if (echoed.ok && !hasSecret(echoed.text) && echoed.text.includes('[redacted]')) {
    pass(
      'Fixture secrets absent from a tool result that echoed them',
      'card name and description were scrubbed to [redacted]',
    );
  } else {
    fail('Fixture secrets absent from a tool result that echoed them', safe(echoed.raw));
  }

  fake.clear();
  fake.setHandler((recorded) => {
    if (recorded.path === '/1/members/me') {
      return { status: 401, body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN}` };
    }
    return { status: 500, body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN}` };
  });
  const failedAgain = await httpText(`${adminUrl}/api/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      connector: 'trello',
      label: 'Again',
      values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
    }),
  });
  const failedTool = await callTool(client, 'trello_list_boards', { account: ACCOUNT_ID });
  if (!hasSecret(failedAgain.text) && !hasSecret(failedTool.raw)) {
    pass(
      'Failed check and failed tool call do not echo the key or token',
      'admin body and MCP error text omitted both fixture secrets',
    );
  } else {
    fail('Failed check and failed tool call do not echo the key or token', 'fixture secret was present');
  }

  const beforeForeign = fake.requests.length;
  const foreign = await callTool(client, 'trello_list_boards', { account: FOREIGN_ID });
  const disabled = await callTool(client, 'trello_list_lists', {
    account: DISABLED_ID,
    boardId: BOARD_ID,
  });
  if (
    !foreign.ok &&
    !disabled.ok &&
    fake.requests.length === beforeForeign &&
    !hasSecret(foreign.raw) &&
    !hasSecret(disabled.raw)
  ) {
    pass(
      'Foreign and disabled account',
      'both calls were rejected and the fake request count stayed unchanged',
    );
  } else {
    fail(
      'Foreign and disabled account',
      `foreign ${safe(foreign.raw)} disabled ${safe(disabled.raw)} requests ${fake.requests.length - beforeForeign}`,
    );
  }

  const onlyTrelloHost = fake.requests.every(
    (recorded) => recorded.host === 'api.trello.com' && recorded.port === 443,
  );
  if (onlyTrelloHost) {
    pass(
      'Trello allowlist is the one constant host',
      'every recorded e2e request used api.trello.com:443; no live host was contacted',
    );
  } else {
    fail('Trello allowlist is the one constant host', 'a recorded request used another host or port');
  }
} finally {
  await client.close();
  await new Promise((resolve) => {
    admin.server.close(() => resolve());
  });
  await new Promise((resolve) => {
    mcp.server.close(() => resolve());
  });
}

const failed = results.filter((row) => !row.ok);
console.log(`E2E_MCP_FAILURES ${failed.length}`);
if (failed.length > 0) {
  process.exit(1);
}
