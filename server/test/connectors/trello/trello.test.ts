import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ToolArgumentsSchema } from '../../../src/connectors/contract.js';
import { TRELLO_HOST, TRELLO_PORT, trelloConnector } from '../../../src/connectors/trello/index.js';
import { productionConnectorRegistry } from '../../../src/connectors/registry.js';
import { createAdminApp } from '../../../src/http/createAdminApp.js';
import type { JsonObject } from '../../../src/store/codec.js';
import type { EncryptedStore } from '../../../src/store/store.js';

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
