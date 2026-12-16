import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { trelloConnector } from '../../../src/connectors/trello/index.js';
import {
  buildConnectorRegistry,
  productionConnectorRegistry,
} from '../../../src/connectors/registry.js';
import { createAdminApp } from '../../../src/http/createAdminApp.js';
import { createMcpApp } from '../../../src/http/createMcpApp.js';
import type { JsonObject } from '../../../src/store/codec.js';
import type { EncryptedStore } from '../../../src/store/store.js';
import { hashToken } from '../../../src/token/token.js';
import {
  createTrelloFakeEgress,
  type RecordedTrelloRequest,
  type TrelloFakeDecision,
  type TrelloFakeEgress,
} from './fake-egress.js';

const FIXTURE_API_KEY = 'trello-fixture-api-key-UNIQUE';
const FIXTURE_TOKEN = 'trello-fixture-token-UNIQUE';
const BEARER = 'trello-mcp-bearer-UNIQUE';
const ACCOUNT_ID = 'trello-acc-1';
const BOARD_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SHORT_BOARD_ID = 'aaaaaaaaaaaaaaaaaaaaaaa';
const GUEST_BOARD_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const CARD_ID = 'cccccccccccccccccccccccc';
const LIST_ID = 'dddddddddddddddddddddddd';
const INVALID_CARD_ID = 'zzzzzzzzzzzzzzzzzzzzzzzz';

const openServers: http.Server[] = [];

afterEach(async () => {
  while (openServers.length > 0) {
    const server = openServers.pop();
    if (server === undefined) {
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }
});

function createMemoryStore(initial: JsonObject = {}): EncryptedStore {
  let document: JsonObject = structuredClone(initial);
  return {
    read(): JsonObject {
      return structuredClone(document);
    },
    replace(next: JsonObject): Promise<void> {
      document = structuredClone(next);
      return Promise.resolve();
    },
  };
}

function trelloStore(): EncryptedStore {
  return createMemoryStore({
    accounts: [
      {
        id: ACCOUNT_ID,
        connector: 'trello',
        label: 'Boards',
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
        accountIds: [ACCOUNT_ID],
      },
    ],
  });
}

function authorizationValue(): string {
  return `OAuth oauth_consumer_key="${FIXTURE_API_KEY}", oauth_token="${FIXTURE_TOKEN}"`;
}

function queryOf(path: string): string {
  const splitAt = path.indexOf('?');
  return splitAt === -1 ? '' : path.slice(splitAt + 1);
}

function expectSecretsAbsent(text: string): void {
  expect(text).not.toContain(FIXTURE_API_KEY);
  expect(text).not.toContain(FIXTURE_TOKEN);
}

function expectSecretsAbsentFromRequest(recorded: RecordedTrelloRequest): void {
  expect(recorded.path).not.toContain(FIXTURE_API_KEY);
  expect(recorded.path).not.toContain(FIXTURE_TOKEN);
  const query = queryOf(recorded.path);
  expect(query).not.toContain(FIXTURE_API_KEY);
  expect(query).not.toContain(FIXTURE_TOKEN);
}

async function connectTrelloClient<T>(
  store: EncryptedStore,
  egress: TrelloFakeEgress,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const app = createMcpApp({
    store,
    connectorRegistry: buildConnectorRegistry([trelloConnector]),
    egressTransport: egress,
  });
  const server = http.createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
    server.once('error', reject);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected a TCP port');
  }
  const baseUrl = `http://127.0.0.1:${String(address.port)}`;
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: { Authorization: `Bearer ${BEARER}` },
    },
  });
  const client = new Client({ name: 'trello-tools-test', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

async function withTrelloClient<T>(
  onRequest: (request: RecordedTrelloRequest) => TrelloFakeDecision,
  run: (client: Client, requests: readonly RecordedTrelloRequest[]) => Promise<T>,
): Promise<T> {
  const egress = createTrelloFakeEgress({ onRequest });
  return connectTrelloClient(trelloStore(), egress, (client) => run(client, egress.requests));
}

function toolText(result: unknown): string {
  if (typeof result !== 'object' || result === null) {
    return '';
  }
  const content = (result as Record<string, unknown>).content;
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part !== 'object' || part === null) {
      continue;
    }
    const text = (part as Record<string, unknown>).text;
    if (typeof text === 'string') {
      parts.push(text);
    }
  }
  return parts.join('\n');
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function protocolErrorText(message: string): string {
  // The SDK stores `MCP error <code>: <text>` on McpError.message, and the client prefixes that wire text again.
  let text = message;
  const prefix = /^MCP error -?\d+: /;
  while (prefix.test(text)) {
    text = text.replace(prefix, '');
  }
  return text;
}

async function expectCallFailure(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return errorMessage(error);
  }
  expect.fail('expected callTool to throw');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObject(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text) as unknown;
  if (!isRecord(parsed)) {
    throw new Error('expected a JSON object');
  }
  return parsed;
}

function parseObjectArray(text: string): Array<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('expected a JSON array');
  }
  const rows: Array<Record<string, unknown>> = [];
  for (const item of parsed) {
    if (!isRecord(item)) {
      throw new Error('expected an object');
    }
    rows.push(item);
  }
  return rows;
}

describe('connector-trello: API key and token travel only in the Authorization header', () => {
  it('Tool call sends credentials in the Authorization header only', async () => {
    await withTrelloClient(
      () => ({ status: 200, body: '[]' }),
      async (client, requests) => {
        await client.callTool({
          name: 'trello_list_boards',
          arguments: { account: ACCOUNT_ID },
        });
        expect(requests).toEqual([
          {
            method: 'GET',
            host: 'api.trello.com',
            port: 443,
            path: '/1/members/me/boards?filter=open',
            headers: { Authorization: authorizationValue() },
          },
        ]);
        const recorded = requests[0];
        expect(recorded).toBeDefined();
        if (recorded !== undefined) {
          expectSecretsAbsentFromRequest(recorded);
        }
      },
    );
  });
});

describe('connector-trello: Board and card ids are 24 hexadecimal characters', () => {
  it('Invalid boardId is rejected before HTTP', async () => {
    await withTrelloClient(
      () => ({ status: 200, body: '[]' }),
      async (client, requests) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_list_lists',
            arguments: { account: ACCOUNT_ID, boardId: 'https://evil.example/board' },
          }),
        );
        expect(protocolErrorText(message)).toBe('Invalid tool arguments');
        expect(requests).toHaveLength(0);
        expectSecretsAbsent(message);
      },
    );
  });

  it('A model-supplied URL is not requested', async () => {
    await withTrelloClient(
      (request) => {
        if (request.path === `/1/boards/${BOARD_ID}/lists?filter=open`) {
          return { status: 200, body: '[]' };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client, requests) => {
        const result = await client.callTool({
          name: 'trello_list_lists',
          arguments: {
            account: ACCOUNT_ID,
            boardId: BOARD_ID,
            url: 'https://evil.example/x',
          },
        });
        expect(toolText(result)).toBe('[]');
        expect(requests).toHaveLength(1);
        expect(requests[0]?.host).toBe('api.trello.com');
        expect(requests[0]?.path).toBe(`/1/boards/${BOARD_ID}/lists?filter=open`);
      },
    );
  });
});

describe('connector-trello: trello_list_boards lists open boards including a guest board', () => {
  it('Open boards return id, name, and url and do not follow shortUrl', async () => {
    const board = {
      id: BOARD_ID,
      name: 'Home',
      url: 'https://trello.com/b/home',
      shortUrl: 'https://short.example/b/home',
      idOrganization: 'org-home',
    };
    await withTrelloClient(
      (request) => {
        if (request.path === '/1/members/me/boards?filter=open') {
          return { status: 200, body: JSON.stringify([board]) };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client, requests) => {
        const result = await client.callTool({
          name: 'trello_list_boards',
          arguments: { account: ACCOUNT_ID },
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.host).toBe('api.trello.com');
        expect(requests[0]?.port).toBe(443);
        expect(requests[0]?.path).toBe('/1/members/me/boards?filter=open');
        const query = queryOf(requests[0]?.path ?? '');
        for (const name of ['page', 'limit', 'before', 'since', 'organization', 'actions']) {
          expect(query).not.toContain(name);
        }
        const text = toolText(result);
        const rows = parseObjectArray(text);
        expect(rows).toHaveLength(1);
        expect(Object.keys(rows[0] ?? {})).toEqual(['id', 'name', 'url']);
        expect(rows[0]).toEqual({
          id: BOARD_ID,
          name: 'Home',
          url: 'https://trello.com/b/home',
        });
        expect(text).not.toContain('shortUrl');
        expect(text).not.toContain('idOrganization');
        expect(requests.map((request) => request.host)).not.toContain('trello.com');
        expect(requests.map((request) => request.host)).not.toContain('short.example');
      },
    );
  });
});

describe('connector-trello: trello_list_lists lists open lists on a board', () => {
  it('Open lists return id, name, and closed', async () => {
    const list = {
      id: 'dddddddddddddddddddddddd',
      name: 'Doing',
      closed: false,
      pos: 16384,
    };
    await withTrelloClient(
      (request) => {
        if (request.path === `/1/boards/${BOARD_ID}/lists?filter=open`) {
          return { status: 200, body: JSON.stringify([list]) };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client, requests) => {
        const result = await client.callTool({
          name: 'trello_list_lists',
          arguments: { account: ACCOUNT_ID, boardId: BOARD_ID },
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.host).toBe('api.trello.com');
        expect(requests[0]?.port).toBe(443);
        expect(requests[0]?.path).toBe(`/1/boards/${BOARD_ID}/lists?filter=open`);
        const text = toolText(result);
        const rows = parseObjectArray(text);
        expect(rows).toHaveLength(1);
        expect(Object.keys(rows[0] ?? {})).toEqual(['id', 'name', 'closed']);
        expect(rows[0]).toEqual({
          id: 'dddddddddddddddddddddddd',
          name: 'Doing',
          closed: false,
        });
        expectSecretsAbsent(text);
      },
    );
  });
});

describe('connector-trello: A non-2xx Trello response is a short ToolFailure without the body', () => {
  it('Non-JSON 200 does not echo the body', async () => {
    await withTrelloClient(
      () => ({
        status: 200,
        body: `tool-body-marker ${FIXTURE_API_KEY} ${FIXTURE_TOKEN}`,
      }),
      async (client) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_list_boards',
            arguments: { account: ACCOUNT_ID },
          }),
        );
        expect(protocolErrorText(message)).toBe('Trello request failed');
        expect(message).not.toContain('tool-body-marker');
        expectSecretsAbsent(message);
      },
    );
  });

  it('Redirect is refused by the existing egress client', async () => {
    await withTrelloClient(
      () => ({
        status: 302,
        headers: { location: 'https://evil.example/next' },
        body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN}`,
      }),
      async (client, requests) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_list_boards',
            arguments: { account: ACCOUNT_ID },
          }),
        );
        expect(protocolErrorText(message)).toBe('Redirect is not allowed');
        expect(requests).toHaveLength(1);
        expect(message).not.toContain('evil.example');
        expectSecretsAbsent(message);
      },
    );
  });
});

describe('connector-trello: Board and card ids are 24 hexadecimal characters', () => {
  it('list_cards rejects a short boardId before HTTP', async () => {
    await withTrelloClient(
      () => ({ status: 200, body: '[]' }),
      async (client, requests) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_list_cards',
            arguments: { account: ACCOUNT_ID, boardId: SHORT_BOARD_ID },
          }),
        );
        expect(protocolErrorText(message)).toBe('Invalid tool arguments');
        expect(requests).toHaveLength(0);
      },
    );
  });

  it('Invalid cardId is rejected before HTTP', async () => {
    await withTrelloClient(
      () => ({ status: 200, body: '{}' }),
      async (client, requests) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_get_card',
            arguments: { account: ACCOUNT_ID, cardId: INVALID_CARD_ID },
          }),
        );
        expect(protocolErrorText(message)).toBe('Invalid tool arguments');
        expect(requests).toHaveLength(0);
        expectSecretsAbsent(message);
      },
    );
  });
});

describe('connector-trello: trello_list_cards lists open cards without actions', () => {
  it('Open cards request an explicit field list and no actions', async () => {
    const attachmentUrl = 'https://files.example/attach.bin';
    const card = {
      id: CARD_ID,
      name: 'Write spec',
      idList: LIST_ID,
      due: '2026-01-02T00:00:00.000Z',
      pos: 32,
      actions: [{ type: 'comment' }],
      desc: 'hidden description',
      attachments: [{ url: attachmentUrl }],
    };
    const cardsPath = `/1/boards/${BOARD_ID}/cards?filter=open&fields=id,name,idList,due,pos`;
    await withTrelloClient(
      (recorded) => {
        if (recorded.path === cardsPath) {
          return { status: 200, body: JSON.stringify([card]) };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client, requests) => {
        const result = await client.callTool({
          name: 'trello_list_cards',
          arguments: { account: ACCOUNT_ID, boardId: BOARD_ID },
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.path).toBe(cardsPath);
        const query = queryOf(requests[0]?.path ?? '');
        expect(query).not.toContain('actions');
        expect(query).not.toContain('attachments');
        expect(query).not.toContain('comments');
        const text = toolText(result);
        const rows = parseObjectArray(text);
        expect(rows).toHaveLength(1);
        expect(Object.keys(rows[0] ?? {})).toEqual(['id', 'name', 'idList', 'due', 'pos']);
        expect(rows[0]).toEqual({
          id: CARD_ID,
          name: 'Write spec',
          idList: LIST_ID,
          due: '2026-01-02T00:00:00.000Z',
          pos: 32,
        });
        expect(text).not.toContain('actions');
        expect(text).not.toContain(attachmentUrl);
        expect(requests.map((recorded) => recorded.host)).not.toContain('files.example');
      },
    );
  });
});

describe('connector-trello: trello_get_card gets one card without actions, comments, or attachments', () => {
  it('Get card returns the field list and does not follow url', async () => {
    const attachmentUrl = 'https://files.example/attach.bin';
    const card = {
      id: CARD_ID,
      name: 'Write spec',
      desc: 'Card body',
      idList: LIST_ID,
      idBoard: BOARD_ID,
      due: null,
      closed: false,
      url: 'https://trello.com/c/card',
      pos: 32,
      actions: [{ type: 'comment' }],
      shortUrl: 'https://short.example/c/card',
      attachments: [{ url: attachmentUrl }],
    };
    const cardPath = `/1/cards/${CARD_ID}?fields=id,name,desc,idList,idBoard,due,closed,url,pos`;
    await withTrelloClient(
      (recorded) => {
        if (recorded.path === cardPath) {
          return { status: 200, body: JSON.stringify(card) };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client, requests) => {
        const result = await client.callTool({
          name: 'trello_get_card',
          arguments: { account: ACCOUNT_ID, cardId: CARD_ID },
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.host).toBe('api.trello.com');
        expect(requests[0]?.port).toBe(443);
        expect(requests[0]?.path).toBe(cardPath);
        const query = queryOf(requests[0]?.path ?? '');
        expect(query).not.toContain('actions');
        expect(query).not.toContain('attachments');
        expect(query).not.toContain('comments');
        const text = toolText(result);
        const row = parseObject(text);
        expect(Object.keys(row)).toEqual([
          'id',
          'name',
          'desc',
          'idList',
          'idBoard',
          'due',
          'closed',
          'url',
          'pos',
        ]);
        expect(row).toEqual({
          id: CARD_ID,
          name: 'Write spec',
          desc: 'Card body',
          idList: LIST_ID,
          idBoard: BOARD_ID,
          due: null,
          closed: false,
          url: 'https://trello.com/c/card',
          pos: 32,
        });
        expect(text).not.toContain('actions');
        expect(text).not.toContain('shortUrl');
        expect(text).not.toContain(attachmentUrl);
        expect(requests.map((recorded) => recorded.host)).not.toContain('trello.com');
        expect(requests.map((recorded) => recorded.host)).not.toContain('files.example');
      },
    );
  });
});

describe('connector-trello: A non-2xx Trello response is a short ToolFailure without the body', () => {
  it('Non-2xx card read omits the body and the secrets', async () => {
    await withTrelloClient(
      () => ({
        status: 500,
        body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN} tool-body-marker`,
      }),
      async (client) => {
        const message = await expectCallFailure(() =>
          client.callTool({
            name: 'trello_get_card',
            arguments: { account: ACCOUNT_ID, cardId: CARD_ID },
          }),
        );
        expect(protocolErrorText(message)).toBe('Trello request failed');
        expect(message).not.toContain('tool-body-marker');
        expectSecretsAbsent(message);
      },
    );
  });
});

describe('connector-trello: trello_list_boards lists open boards including a guest board', () => {
  it('Guest board on the member list is kept and can be read', async () => {
    const cardsPath = `/1/boards/${GUEST_BOARD_ID}/cards?filter=open&fields=id,name,idList,due,pos`;
    await withTrelloClient(
      (recorded) => {
        if (recorded.path === '/1/members/me') {
          return { status: 200, body: JSON.stringify({ idOrganizations: ['org-home'] }) };
        }
        if (recorded.path === '/1/members/me/boards?filter=open') {
          return {
            status: 200,
            body: JSON.stringify([
              {
                id: BOARD_ID,
                name: 'Home',
                url: 'https://trello.com/b/home',
                idOrganization: 'org-home',
              },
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
        if (recorded.path === cardsPath) {
          return {
            status: 200,
            body: JSON.stringify([
              { id: CARD_ID, name: 'Hello', idList: LIST_ID, due: null, pos: 1 },
            ]),
          };
        }
        return { status: 500, body: `unexpected ${recorded.path}` };
      },
      async (client, requests) => {
        const boards = await client.callTool({
          name: 'trello_list_boards',
          arguments: { account: ACCOUNT_ID },
        });
        const boardText = toolText(boards);
        expect(boardText).toContain(BOARD_ID);
        expect(boardText).toContain(GUEST_BOARD_ID);
        for (const recorded of requests) {
          expect(recorded.path).not.toContain('organization');
          expect(recorded.path).not.toContain('membership');
        }

        const lists = await client.callTool({
          name: 'trello_list_lists',
          arguments: { account: ACCOUNT_ID, boardId: GUEST_BOARD_ID },
        });
        expect(toolText(lists)).toContain(LIST_ID);

        const cards = await client.callTool({
          name: 'trello_list_cards',
          arguments: { account: ACCOUNT_ID, boardId: GUEST_BOARD_ID },
        });
        expect(toolText(cards)).toContain(CARD_ID);
        const cardsRequest = requests.find((recorded) => recorded.path.startsWith('/1/boards/'));
        const cardsRecorded = requests.find((recorded) => recorded.path.includes('/cards?'));
        expect(cardsRecorded?.path).toBe(cardsPath);
        expect(queryOf(cardsRecorded?.path ?? '')).not.toContain('actions');
        expect(cardsRequest).toBeDefined();
      },
    );
  });
});

describe('connector-trello: API key and token never appear in Trello tool or admin surfaces', () => {
  it('Fixture secrets absent from a tool result that echoed them', async () => {
    const cardPath = `/1/cards/${CARD_ID}?fields=id,name,desc,idList,idBoard,due,closed,url,pos`;
    await withTrelloClient(
      (recorded) => {
        if (recorded.path === cardPath) {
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
              url: 'https://trello.com/c/card',
              pos: 1,
            }),
          };
        }
        return { status: 500, body: 'unexpected-path' };
      },
      async (client) => {
        const result = await client.callTool({
          name: 'trello_get_card',
          arguments: { account: ACCOUNT_ID, cardId: CARD_ID },
        });
        const text = toolText(result);
        expectSecretsAbsent(text);
        expect(text).toContain('[redacted]');
      },
    );
  });

  it('Failed check and failed tool call do not echo the key or token', async () => {
    const store = trelloStore();
    const egress = createTrelloFakeEgress({
      onRequest: (recorded) => {
        const body = `${FIXTURE_API_KEY} ${FIXTURE_TOKEN}`;
        if (recorded.path === '/1/members/me') {
          return { status: 401, body };
        }
        return { status: 500, body };
      },
    });
    const app = createAdminApp({
      store,
      connectorRegistry: productionConnectorRegistry,
      egressTransport: egress,
    });
    const response = await request(app)
      .post('/api/accounts')
      .set('Content-Type', 'application/json')
      .send({
        connector: 'trello',
        label: 'Boards',
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      });
    expect(response.status).toBe(400);
    expectSecretsAbsent(response.text);

    await connectTrelloClient(store, egress, async (client) => {
      const message = await expectCallFailure(() =>
        client.callTool({
          name: 'trello_get_card',
          arguments: { account: ACCOUNT_ID, cardId: CARD_ID },
        }),
      );
      expectSecretsAbsent(message);
    });
  });
});
