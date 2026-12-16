# Trello credentials

Paste these into the Trello account form. The gateway does not run Trello's OAuth flow and does not use the official remote Trello MCP.

| Field | Value |
| --- | --- |
| API key | The API key of a Power-Up you create |
| Token | A read-only user token for that key, with no expiration |

The connector talks only to `api.trello.com` on port `443`. You do not enter the host in the form. The key and token are sent in the `Authorization` header. Do not put them in a Trello URL yourself.

The token can read the boards that Trello user can open, including boards where that user is only a guest. The connector does not create or edit cards, comments, or attachments. Ask Trello only for the `read` scope.

## Create the API key

The key belongs to a Power-Up. The Power-Up does not need to be published or installed on a board.

1. Sign in to Trello in the browser.
2. Open [Power-Up administration](https://trello.com/apps/admin).
3. Create a Power-Up if you do not already have one. A personal Power-Up is enough.
4. Open that Power-Up, open the Trello Auth tab, and generate a new API key if one is not already shown.
5. Copy the API key. Trello treats the key as identifiable, not as the secret that grants access. The token below is the secret.

## Create the token

Replace `YOUR_API_KEY` with the key from the previous step and open this address while you are signed in as the Trello user the gateway should act as:

```text
https://trello.com/1/authorize?expiration=never&scope=read&response_type=token&name=MCP%20Gateway&key=YOUR_API_KEY
```

`expiration=never` keeps the token until you revoke it. `scope=read` matches the connector: boards, lists, and cards, without write access. `response_type=token` makes Trello show the token on the next page.

1. Read the prompt. It should name MCP Gateway and ask for read access that does not expire.
2. Choose Allow.
3. Copy the token from the page Trello shows. Trello does not show it again.
4. In the gateway admin UI, open Connectors, choose Trello, and add an account. Put the key in **API key** and the token in **Token**.

If the token is exposed, revoke it in Trello and create another one. Do not paste the token into a chat or a ticket.

Official reference: [Authorizing a client](https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/).
