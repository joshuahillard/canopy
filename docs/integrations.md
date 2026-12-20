# Integration connectors

How a connector reaches the Inbox, automation triggers and an OAuth sign-in. GitHub and Linear keep their own code paths; every new connector uses the contracts below. Nothing in the repo names an organization: client ids, subdomains and secrets come from `canopy.json`.

## Connector fields (all optional, checked by `validate()` in `server/connectors/index.mjs`)

```js
{
  // OAuth settings an admin fills in under Settings > Inbox when status reports configured:false. Saved to integrations.<id>. type: "text" | "secret" | "number".
  adminFields: [{ key: "clientId", label: "Client ID", type: "text", required: true }],
  // Inbox source. The action returns { items: InboxItem[] }. Args: { state: "open" | "all", mine: boolean }.
  inbox: { action: "inbox", label: "Tickets" },
  // Item body and comments. Args: { id }. Returns InboxDetails (web/src/connectors/inboxModel.ts).
  details: "details",
  // Automation trigger events. Each event's action returns { items: TriggerItem[] }.
  events: { ticket_created: { label: "New ticket", action: "newItems" } },
}
```

`InboxItem` for a generic connector: `{ provider: <connector id>, kind: <connector id>, id, number: 0, title, url, state, updatedAt, labels: [], assignees: [], draft: false, repo: <where label: group, folder, channel>, author }`.

`TriggerItem`: `{ key, title, url, actor?, createdAt? }`. `key` is stable per item. `createdAt` is ISO; when present, only items created after the last poll fire, like Linear.

`GET /api/connectors` returns `inbox`, `events` (`[{ name, label }]`) and `details` for connectors that declare them.

## Org settings in canopy.json

```json
{ "integrations": { "zendesk": { "subdomain": "acme", "clientId": "canopy_desktop", "redirectPort": 53682 } } }
```

`integrations[<connector id>]` reaches the connector as `ctx.config` (an empty object when missing). A connector that needs settings it does not have reports `configured: false` with a detail that says to ask the admin for the Canopy integration settings.

## OAuth (`server/connectors/oauth.mjs`)

`oauthClient({ id, authorizeUrl, tokenUrl, scopes, authParams? })` returns `{ signIn(ctx), accessToken(ctx), signOut(ctx), signedIn(ctx) }`. URLs and scopes can be functions of `ctx.config`.

- Sign-in: a one-shot HTTP listener on `127.0.0.1:<config.redirectPort>` (path `/callback`), PKCE S256, a random `state`, the browser opened with `ctx.openUrl`, and `ctx.progress({ url })` so the page can show the link. It times out with the CLI sign-in limit and always closes the listener.
- Tokens are saved as one JSON value under the keychain key `oauth` for the connector's slot: `{ access_token, refresh_token, expires_at }`; `expires_at` is null for a token that does not expire.
- `accessToken` refreshes 60 seconds before expiry, one refresh at a time per slot, and saves a rotated refresh token before it returns. A refresh the server rejects clears the tokens and fails with 401 "Sign in to <name> again in Settings > Connections."
- Tokens, codes and secrets never appear in errors, logs or `detail`.
- `config.clientSecret`, when set, goes with every token request. Google needs it for a Desktop client and does not treat it as confidential.

The redirect uses `127.0.0.1`. Slack accepts an http loopback redirect only as `http://localhost` with PKCE turned on, so a Slack connector needs a `localhost` redirect host.

## Google

`integrations.google`: `{ "clientId", "clientSecret", "redirectPort", "gmailQuery"? }` from a Desktop OAuth client in an Internal Google Cloud app with the Gmail and Calendar APIs on. `gmailQuery` is a Gmail search (default `in:inbox is:unread newer_than:7d`).

- Inbox: threads matching `gmailQuery` (ids `t:<thread>`) and today's primary-calendar meetings (ids `e:<event>`). Threads carry `mail` (`from`, `snippet`, `messages`, `unread`) and meetings carry `meeting` (`start`, `end`, `allDay`, `attendees`, `location`, `joinUrl`); with either present, the Inbox shows the calendar and mail as two columns, and the calendar switches between Agenda and Timeline.
- Events: `email_received` (a message matching `gmailQuery` in the last day) and `meeting_ended` (a timed meeting that ended in the last day).
- `draft` (write): saves a Gmail draft. With `id: "t:<thread>"` it drafts a reply in that thread. Canopy never sends mail.
