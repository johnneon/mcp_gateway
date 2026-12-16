import type {
  AccountFieldValues,
  NativeConnectorModule,
  NativeEgressClient,
  NativeToolHandler,
  NativeToolResult,
} from '../contract.js';
import { ToolFailure } from '../tool-failure.js';

export const TRELLO_HOST = 'api.trello.com';
export const TRELLO_PORT = 443;

const TRELLO_ID = /^[0-9a-fA-F]{24}$/;
const TRELLO_ID_PATTERN = TRELLO_ID.source;
const TRELLO_REQUEST_FAILED = 'Trello request failed';
const BOARDS_PATH = '/1/members/me/boards?filter=open';

function jsonResult(value: unknown): NativeToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertTrelloId(value: unknown): string {
  if (typeof value !== 'string' || !TRELLO_ID.test(value)) {
    throw new ToolFailure('Invalid Trello id');
  }
  return value;
}

function readStringField(record: Record<string, unknown>, key: string): string {
  if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === null) {
    return '';
  }
  const value = record[key];
  if (typeof value === 'string') {
    return value;
  }
  throw new ToolFailure(TRELLO_REQUEST_FAILED);
}

function readClosed(record: Record<string, unknown>): boolean {
  if (!Object.prototype.hasOwnProperty.call(record, 'closed')) {
    return false;
  }
  if (typeof record.closed === 'boolean') {
    return record.closed;
  }
  throw new ToolFailure(TRELLO_REQUEST_FAILED);
}

function parseJsonBody(body: Uint8Array): unknown {
  const text = new TextDecoder().decode(body);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
}

function projectBoard(value: unknown): { id: string; name: string; url: string } {
  if (!isRecord(value)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return {
    id: readStringField(value, 'id'),
    name: readStringField(value, 'name'),
    url: readStringField(value, 'url'),
  };
}

function projectList(value: unknown): { id: string; name: string; closed: boolean } {
  if (!isRecord(value)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return {
    id: readStringField(value, 'id'),
    name: readStringField(value, 'name'),
    closed: readClosed(value),
  };
}

function readNullableString(record: Record<string, unknown>, key: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === null) {
    return null;
  }
  const value = record[key];
  if (typeof value === 'string') {
    return value;
  }
  throw new ToolFailure(TRELLO_REQUEST_FAILED);
}

function readNullableNumber(record: Record<string, unknown>, key: string): number | null {
  if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === null) {
    return null;
  }
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  throw new ToolFailure(TRELLO_REQUEST_FAILED);
}

function projectCardSummary(value: unknown): {
  id: string;
  name: string;
  idList: string;
  due: string | null;
  pos: number | null;
} {
  if (!isRecord(value)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return {
    id: readStringField(value, 'id'),
    name: readStringField(value, 'name'),
    idList: readStringField(value, 'idList'),
    due: readNullableString(value, 'due'),
    pos: readNullableNumber(value, 'pos'),
  };
}

function projectCard(value: Record<string, unknown>): {
  id: string;
  name: string;
  desc: string;
  idList: string;
  idBoard: string;
  due: string | null;
  closed: boolean;
  url: string;
  pos: number | null;
} {
  return {
    id: readStringField(value, 'id'),
    name: readStringField(value, 'name'),
    desc: readStringField(value, 'desc'),
    idList: readStringField(value, 'idList'),
    idBoard: readStringField(value, 'idBoard'),
    due: readNullableString(value, 'due'),
    closed: readClosed(value),
    url: readStringField(value, 'url'),
    pos: readNullableNumber(value, 'pos'),
  };
}

function requireArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return value;
}

const listBoards: NativeToolHandler = async (_args, accountValues, egressClient) => {
  const payload = await trelloJson(egressClient, accountValues, BOARDS_PATH);
  return jsonResult(requireArray(payload).map(projectBoard));
};

const listLists: NativeToolHandler = async (args, accountValues, egressClient) => {
  const boardId = assertTrelloId(args.boardId);
  const payload = await trelloJson(
    egressClient,
    accountValues,
    `/1/boards/${boardId}/lists?filter=open`,
  );
  return jsonResult(requireArray(payload).map(projectList));
};

const listCards: NativeToolHandler = async (args, accountValues, egressClient) => {
  const boardId = assertTrelloId(args.boardId);
  const payload = await trelloJson(
    egressClient,
    accountValues,
    `/1/boards/${boardId}/cards?filter=open&fields=id,name,idList,due,pos`,
  );
  return jsonResult(requireArray(payload).map(projectCardSummary));
};

const getCard: NativeToolHandler = async (args, accountValues, egressClient) => {
  const cardId = assertTrelloId(args.cardId);
  const payload = await trelloJson(
    egressClient,
    accountValues,
    `/1/cards/${cardId}?fields=id,name,desc,idList,idBoard,due,closed,url,pos`,
  );
  if (!isRecord(payload)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return jsonResult(projectCard(payload));
};

const MEMBERS_ME_PATH = '/1/members/me';

function authorizationHeader(accountValues: AccountFieldValues): string {
  const apiKey = accountValues.apikey ?? '';
  const token = accountValues.token ?? '';
  return `OAuth oauth_consumer_key="${apiKey}", oauth_token="${token}"`;
}

function isSuccessStatus(status: number): boolean {
  return status >= 200 && status <= 299;
}

async function trelloGet(
  egressClient: NativeEgressClient,
  accountValues: AccountFieldValues,
  path: string,
): Promise<{ status: number; body: Uint8Array }> {
  return await egressClient.httpsRequest({
    host: TRELLO_HOST,
    port: TRELLO_PORT,
    method: 'GET',
    path,
    headers: { Authorization: authorizationHeader(accountValues) },
  });
}

async function trelloJson(
  egressClient: NativeEgressClient,
  accountValues: AccountFieldValues,
  path: string,
): Promise<unknown> {
  const response = await trelloGet(egressClient, accountValues, path);
  if (!isSuccessStatus(response.status)) {
    throw new ToolFailure(TRELLO_REQUEST_FAILED);
  }
  return parseJsonBody(response.body);
}

async function trelloCheckConnection(
  accountValues: AccountFieldValues,
  egressClient: NativeEgressClient,
): Promise<void> {
  const response = await trelloGet(egressClient, accountValues, MEMBERS_ME_PATH);
  if (!isSuccessStatus(response.status)) {
    throw new Error('Trello connection check failed');
  }
}

export const trelloConnector: NativeConnectorModule = {
  id: 'trello',
  name: 'Trello',
  kind: 'native',
  fields: [
    { name: 'apikey', label: 'API key', type: 'secret', required: true },
    { name: 'token', label: 'Token', type: 'secret', required: true },
  ],
  allowedDestinations: [{ host: TRELLO_HOST, port: TRELLO_PORT }],
  checkConnection: trelloCheckConnection,
  tools: [
    {
      name: 'list_boards',
      description: 'List open boards visible to this Trello member, including guest boards.',
      inputSchema: {
        type: 'object',
      },
      handler: listBoards,
    },
    {
      name: 'list_lists',
      description: 'List open lists on a board.',
      inputSchema: {
        type: 'object',
        properties: {
          boardId: { type: 'string', pattern: TRELLO_ID_PATTERN },
        },
        required: ['boardId'],
      },
      handler: listLists,
    },
    {
      name: 'list_cards',
      description: 'List open cards on a board.',
      inputSchema: {
        type: 'object',
        properties: {
          boardId: { type: 'string', pattern: TRELLO_ID_PATTERN },
        },
        required: ['boardId'],
      },
      handler: listCards,
    },
    {
      name: 'get_card',
      description: 'Get one card by id.',
      inputSchema: {
        type: 'object',
        properties: {
          cardId: { type: 'string', pattern: TRELLO_ID_PATTERN },
        },
        required: ['cardId'],
      },
      handler: getCard,
    },
  ],
};
