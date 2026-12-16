import type { EgressTransport } from '../../../src/connectors/native/egress.js';

export type RecordedTrelloRequest = {
  method: string;
  host: string;
  port: number;
  path: string;
  headers: Readonly<Record<string, string>>;
};

export type TrelloFakeReply = {
  status: number;
  body?: string;
  headers?: Readonly<Record<string, string>>;
};

export type TrelloFakeDecision = TrelloFakeReply | 'abort';

export type TrelloFakeEgress = EgressTransport & {
  readonly requests: readonly RecordedTrelloRequest[];
};

export function createTrelloFakeEgress(options: {
  onRequest: (request: RecordedTrelloRequest) => TrelloFakeDecision;
}): TrelloFakeEgress {
  const requests: RecordedTrelloRequest[] = [];
  return {
    requests,
    httpsRequest(params) {
      const recorded: RecordedTrelloRequest = {
        method: params.method,
        host: params.host,
        port: params.port,
        path: params.path,
        headers: { ...params.headers },
      };
      requests.push(recorded);
      const decision = options.onRequest(recorded);
      if (decision === 'abort') {
        return Promise.reject(new Error('The Trello connection was aborted'));
      }
      const body = Buffer.from(decision.body ?? '', 'utf8');
      return Promise.resolve({
        status: decision.status,
        headers: { ...(decision.headers ?? {}) },
        body,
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
