import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ToolArgumentsSchema } from '../../../src/connectors/contract.js';
import { TRELLO_HOST, TRELLO_PORT, trelloConnector } from '../../../src/connectors/trello/index.js';
import { productionConnectorRegistry } from '../../../src/connectors/registry.js';
import { createAdminApp } from '../../../src/http/createAdminApp.js';
import type { JsonObject } from '../../../src/store/codec.js';
import type { EncryptedStore } from '../../../src/store/store.js';
import { createTrelloFakeEgress, type RecordedTrelloRequest } from './fake-egress.js';

const API_KEY_FIELD = { name: 'apikey', label: 'API key', type: 'secret', required: true };
const TOKEN_FIELD = { name: 'token', label: 'Token', type: 'secret', required: true };

const LIST_BOARDS_DESCRIPTION =
  'List open boards visible to this Trello member, including guest boards.';
const LIST_LISTS_DESCRIPTION = 'List open lists on a board.';
const LIST_CARDS_DESCRIPTION = 'List open cards on a board.';
const GET_CARD_DESCRIPTION = 'Get one card by id.';

const TRELLO_ID_PATTERN = '^[0-9a-fA-F]{24}$';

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

function collectKeys(value: unknown, keys: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, keys);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      keys.push(key);
      collectKeys(child, keys);
    }
  }
}

function idSchema(propertyName: 'boardId' | 'cardId'): ToolArgumentsSchema {
  return {
    type: 'object',
    properties: {
      [propertyName]: { type: 'string', pattern: TRELLO_ID_PATTERN },
    },
    required: [propertyName],
  };
}

describe('connector-trello: Trello connector module identity and fields', () => {
  it('Production registry lists Trello with API key and Token fields', () => {
    const listed = productionConnectorRegistry.listPublic();
    const trello = listed.find((connector) => connector.id === 'trello');
    expect(trello).toEqual({
      id: 'trello',
      name: 'Trello',
      kind: 'native',
      fields: [API_KEY_FIELD, TOKEN_FIELD],
      tools: [
        { name: 'trello_list_boards', description: LIST_BOARDS_DESCRIPTION },
        { name: 'trello_list_lists', description: LIST_LISTS_DESCRIPTION },
        { name: 'trello_list_cards', description: LIST_CARDS_DESCRIPTION },
        { name: 'trello_get_card', description: GET_CARD_DESCRIPTION },
      ],
    });
    expect(trello?.fields.some((field) => field.type === 'host')).toBe(false);

    const module = productionConnectorRegistry.connectors.find(
      (connector) => connector.id === 'trello',
    );
    expect(module?.kind).toBe('native');
    expect(module?.tools.map((tool) => tool.name)).toEqual([
      'list_boards',
      'list_lists',
      'list_cards',
      'get_card',
    ]);
    const listBoards = module?.tools.find((tool) => tool.name === 'list_boards');
    expect(listBoards?.inputSchema).toEqual({ type: 'object' });
    expect(listBoards?.inputSchema.properties).toBeUndefined();
    expect(module?.tools.find((tool) => tool.name === 'list_lists')?.inputSchema).toEqual(
      idSchema('boardId'),
    );
    expect(module?.tools.find((tool) => tool.name === 'list_cards')?.inputSchema).toEqual(
      idSchema('boardId'),
    );
    expect(module?.tools.find((tool) => tool.name === 'get_card')?.inputSchema).toEqual(
      idSchema('cardId'),
    );
  });

  it('Admin connectors list exposes Trello fields and tool names without destinations', async () => {
    const app = createAdminApp({
      store: createMemoryStore({}),
      connectorRegistry: productionConnectorRegistry,
    });

    const response = await request(app).get('/api/connectors');
    expect(response.status).toBe(200);

    const body: unknown = response.body;
    expect(Array.isArray(body)).toBe(true);
    const connectors = body as Array<Record<string, unknown>>;
    const trello = connectors.find((connector) => connector.id === 'trello');
    expect(trello).toEqual({
      id: 'trello',
      name: 'Trello',
      kind: 'native',
      fields: [API_KEY_FIELD, TOKEN_FIELD],
      tools: [
        { name: 'trello_list_boards', description: LIST_BOARDS_DESCRIPTION },
        { name: 'trello_list_lists', description: LIST_LISTS_DESCRIPTION },
        { name: 'trello_list_cards', description: LIST_CARDS_DESCRIPTION },
        { name: 'trello_get_card', description: GET_CARD_DESCRIPTION },
      ],
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(TRELLO_HOST);
    expect(serialized).not.toContain('inputSchema');
    expect(serialized).not.toContain('handler');
    expect(serialized).not.toContain('help');
    expect(serialized).not.toContain('allowedDestinations');

    const keys: string[] = [];
    collectKeys(response.body, keys);
    expect(keys).not.toContain('handler');
    expect(keys).not.toContain('inputSchema');
    expect(keys).not.toContain('help');
    expect(keys).not.toContain('helpText');
    expect(keys).not.toContain('allowedDestinations');
  });
});

const FIXTURE_API_KEY = 'trello-fixture-api-key-UNIQUE';
const FIXTURE_TOKEN = 'trello-fixture-token-UNIQUE';

function authorizationValue(): string {
  return `OAuth oauth_consumer_key="${FIXTURE_API_KEY}", oauth_token="${FIXTURE_TOKEN}"`;
}

function pathAndQuery(path: string): { path: string; query: string } {
  const splitAt = path.indexOf('?');
  if (splitAt === -1) {
    return { path, query: '' };
  }
  return { path: path.slice(0, splitAt), query: path.slice(splitAt + 1) };
}

function expectSecretsAbsentFromPath(recorded: RecordedTrelloRequest): void {
  const parts = pathAndQuery(recorded.path);
  expect(parts.path).not.toContain(FIXTURE_API_KEY);
  expect(parts.path).not.toContain(FIXTURE_TOKEN);
  expect(parts.query).not.toContain(FIXTURE_API_KEY);
  expect(parts.query).not.toContain(FIXTURE_TOKEN);
}

function accountRows(store: EncryptedStore): JsonObject[] {
  const accounts = store.read().accounts;
  if (!Array.isArray(accounts)) {
    return [];
  }
  return accounts.filter((row): row is JsonObject => row !== null && typeof row === 'object');
}

describe('connector-trello: API key and token travel only in the Authorization header', () => {
  it('Connection check sends credentials in the Authorization header only', async () => {
    const store = createMemoryStore({});
    const transport = createTrelloFakeEgress({
      onRequest: () => ({ status: 200, body: '{"id":"member-1"}' }),
    });
    const app = createAdminApp({
      store,
      connectorRegistry: productionConnectorRegistry,
      egressTransport: transport,
    });

    const response = await request(app)
      .post('/api/accounts')
      .set('Content-Type', 'application/json')
      .send({
        connector: 'trello',
        label: 'Boards',
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      });

    expect(response.status).toBe(201);
    expect(transport.requests).toEqual([
      {
        method: 'GET',
        host: 'api.trello.com',
        port: 443,
        path: '/1/members/me',
        headers: { Authorization: authorizationValue() },
      },
    ]);
    const recorded = transport.requests[0];
    expect(recorded).toBeDefined();
    if (recorded !== undefined) {
      expectSecretsAbsentFromPath(recorded);
    }
  });
});

describe('connector-trello: Trello connection check uses GET /1/members/me', () => {
  it('Successful check against a fake member response', async () => {
    const store = createMemoryStore({});
    const transport = createTrelloFakeEgress({
      onRequest: () => ({
        status: 200,
        body: '{"id":"member-1","username":"ada"}',
      }),
    });
    const app = createAdminApp({
      store,
      connectorRegistry: productionConnectorRegistry,
      egressTransport: transport,
    });

    const response = await request(app)
      .post('/api/accounts')
      .set('Content-Type', 'application/json')
      .send({
        connector: 'trello',
        label: 'Boards',
        values: { apikey: FIXTURE_API_KEY, token: FIXTURE_TOKEN },
      });

    expect(response.status).toBe(201);
    expect(accountRows(store)).toHaveLength(1);
    expect(accountRows(store)[0]?.connector).toBe('trello');
    expect(response.text).not.toContain(FIXTURE_API_KEY);
    expect(response.text).not.toContain(FIXTURE_TOKEN);
  });

  it('Failed check when Trello returns a non-2xx body', async () => {
    const store = createMemoryStore({});
    const transport = createTrelloFakeEgress({
      onRequest: () => ({
        status: 401,
        body: `${FIXTURE_API_KEY} ${FIXTURE_TOKEN} check-body-marker`,
      }),
    });
    const app = createAdminApp({
      store,
      connectorRegistry: productionConnectorRegistry,
      egressTransport: transport,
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
    expect(response.text).toBe('Connection check failed');
    expect(response.text).not.toContain(FIXTURE_API_KEY);
    expect(response.text).not.toContain(FIXTURE_TOKEN);
    expect(response.text).not.toContain('check-body-marker');
    expect(accountRows(store)).toEqual([]);
  });

  it('Failed check when the fake server aborts', async () => {
    const store = createMemoryStore({});
    const transport = createTrelloFakeEgress({
      onRequest: () => 'abort',
    });
    const app = createAdminApp({
      store,
      connectorRegistry: productionConnectorRegistry,
      egressTransport: transport,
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
    expect(response.text).toBe('Connection check failed');
    expect(response.text).not.toContain(FIXTURE_API_KEY);
    expect(response.text).not.toContain(FIXTURE_TOKEN);
    expect(accountRows(store)).toEqual([]);
  });
});

describe('connector-trello: Trello allowlist is the constant api.trello.com port 443', () => {
  it('Trello allowlist is the one constant host', () => {
    const module = productionConnectorRegistry.connectors.find(
      (connector) => connector.id === 'trello',
    );
    expect(module?.allowedDestinations).toEqual([{ host: 'api.trello.com', port: 443 }]);
    expect(trelloConnector.allowedDestinations).toEqual([{ host: TRELLO_HOST, port: TRELLO_PORT }]);
    expect(module?.fields.some((field) => field.type === 'host')).toBe(false);
  });
});
