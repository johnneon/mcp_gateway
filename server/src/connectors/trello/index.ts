import type {
  AccountFieldValues,
  NativeConnectorModule,
  NativeEgressClient,
  NativeToolHandler,
  NativeToolResult,
} from '../contract.js';

export const TRELLO_HOST = 'api.trello.com';
export const TRELLO_PORT = 443;

const TRELLO_ID_PATTERN = '^[0-9a-fA-F]{24}$';

function emptyJson(text: string): NativeToolResult {
  return { content: [{ type: 'text', text }] };
}

const listBoards: NativeToolHandler = () => emptyJson('[]');

const listLists: NativeToolHandler = () => emptyJson('[]');

const listCards: NativeToolHandler = () => emptyJson('[]');

const getCard: NativeToolHandler = () => emptyJson('{}');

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
