import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { trelloConnector } from '../../../src/connectors/trello/index.js';
import { buildConnectorRegistry } from '../../../src/connectors/registry.js';
import { createMcpApp } from '../../../src/http/createMcpApp.js';
import type { JsonObject } from '../../../src/store/codec.js';
import type { EncryptedStore } from '../../../src/store/store.js';
import { hashToken } from '../../../src/token/token.js';
import {
  createTrelloFakeEgress,
  type RecordedTrelloRequest,
  type TrelloFakeDecision,
} from './fake-egress.js';

const FIXTURE_API_KEY = 'trello-fixture-api-key-UNIQUE';
const FIXTURE_TOKEN = 'trello-fixture-token-UNIQUE';
const BEARER = 'trello-mcp-bearer-UNIQUE';
const ACCOUNT_ID = 'trello-acc-1';
const BOARD_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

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

async function withTrelloClient<T>(
  onRequest: (request: RecordedTrelloRequest) => TrelloFakeDecision,
  run: (client: Client, requests: readonly RecordedTrelloRequest[]) => Promise<T>,
): Promise<T> {
  const egress = createTrelloFakeEgress({ onRequest });
  const app = createMcpApp({
    store: trelloStore(),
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
    return await run(client, egress.requests);
  } finally {
    await client.close();
  }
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
