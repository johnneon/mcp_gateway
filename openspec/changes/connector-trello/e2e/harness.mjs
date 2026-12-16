/**
 * Throwaway admin+MCP listen for the Trello admin UI.
 * Production registry, fake egress only. Does not contact live Trello.
 * Run from the repository root after npm run build:
 *   node openspec/changes/connector-trello/e2e/harness.mjs
 *
 * Writes MODE_FILE (fail | ok | abort) and a redacted LOG_FILE. Secrets are not printed.
 */
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { productionConnectorRegistry } from '../../../../server/dist/connectors/registry.js';
import { createAdminApp } from '../../../../server/dist/http/createAdminApp.js';
import { createMcpApp } from '../../../../server/dist/http/createMcpApp.js';

const FIXTURE_API_KEY = 'trello-e2e-api-key-UNIQUE';
const FIXTURE_TOKEN = 'trello-e2e-token-UNIQUE';

const runtimeDir = mkdtempSync(join(tmpdir(), 'trello-e2e-'));
const modeFile = join(runtimeDir, 'mode.txt');
const logFile = join(runtimeDir, 'requests.log');
writeFileSync(modeFile, 'fail\n', 'utf8');
writeFileSync(logFile, '', 'utf8');

function mode() {
  try {
    return readFileSync(modeFile, 'utf8').trim();
  } catch {
    return 'fail';
  }
}

function authorizationValue() {
  return `OAuth oauth_consumer_key="${FIXTURE_API_KEY}", oauth_token="${FIXTURE_TOKEN}"`;
}

function createMemoryStore(initial = {}) {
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

const requests = [];

const egressTransport = {
  requests,
  httpsRequest(params) {
    const recorded = {
      method: params.method,
      host: params.host,
      port: params.port,
      path: params.path,
      authorizationOk: params.headers?.Authorization === authorizationValue(),
      pathHasSecret:
        params.path.includes(FIXTURE_API_KEY) || params.path.includes(FIXTURE_TOKEN),
    };
    requests.push(recorded);
    writeFileSync(logFile, `${JSON.stringify(recorded)}\n`, { flag: 'a' });
    const current = mode();
    if (current === 'abort') {
      return Promise.reject(new Error('The Trello connection was aborted'));
    }
    if (current === 'fail') {
      return Promise.resolve({
        status: 401,
        headers: {},
        body: Buffer.from(`${FIXTURE_API_KEY} ${FIXTURE_TOKEN} check-body-marker`, 'utf8'),
      });
    }
    if (params.path === '/1/members/me') {
      return Promise.resolve({
        status: 200,
        headers: {},
        body: Buffer.from('{"id":"member-1","username":"ada"}', 'utf8'),
      });
    }
    return Promise.resolve({
      status: 200,
      headers: {},
      body: Buffer.from('[]', 'utf8'),
    });
  },
  tlsConnect() {
    return Promise.reject(new Error('tlsConnect is not used'));
  },
  tlsSession() {
    return Promise.reject(new Error('tlsSession is not used'));
  },
};

const store = createMemoryStore({});
const adminApp = createAdminApp({
  store,
  connectorRegistry: productionConnectorRegistry,
  egressTransport,
});
const mcpApp = createMcpApp({
  store,
  connectorRegistry: productionConnectorRegistry,
  egressTransport,
});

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

const admin = await listen(adminApp);
const mcp = await listen(mcpApp);

console.log(`ADMIN_URL=http://127.0.0.1:${admin.port}/`);
console.log(`MCP_URL=http://127.0.0.1:${mcp.port}`);
console.log(`MODE_FILE=${modeFile}`);
console.log(`LOG_FILE=${logFile}`);
console.log(`FIXTURE_API_KEY_LEN=${FIXTURE_API_KEY.length}`);
console.log(`FIXTURE_TOKEN_LEN=${FIXTURE_TOKEN.length}`);
console.log('READY');
