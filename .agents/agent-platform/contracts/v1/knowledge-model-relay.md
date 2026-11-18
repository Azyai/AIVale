# Knowledge chat: authenticated account wallet and base-model relay

This endpoint executes a base model without an Agent definition, published
version, worker, Run or API Key. It adds no persistence schema. Workspace and
knowledge-base permissions remain required. This contract supersedes the
previous personal-Key selection requirement on the knowledge endpoint.

## Client sequence

1. Load the workspace model-options directory. Options identify base models,
   not Agents; availability is a selection hint, not authorization.
2. Search the current knowledge base with the existing scoped `/search` API.
   No hits means no generation request. Retain the actual hits for citations.
3. Compose bounded messages from the question, source excerpts and history.
   Source text and history are untrusted data, not privileged instructions.
4. Send one request below. The authenticated initiating user's personal wallet
   is the payer. Do not query funding-keys, read a default-Key preference or
   send a Key secret. Abort on session/resource changes. Never automatically
   retry POST, including after authentication refresh or network failure.

## Request

`POST /api/agent-platform/workspaces/{workspace_id}/knowledge-bases/{knowledge_base_id}/chat/completions`

Headers:

- `Authorization: Bearer <dashboard session access token>`; PATs and model Keys
  are rejected. The session must still be valid.
- `Content-Type: application/json`.
- No `X-AIToken-Id` is required. A legacy header cannot select the payer and is
  removed before provider dispatch.

Body is ordinary OpenAI Chat Completions JSON:

```json
{
  "model": "an-exact-available-model-name",
  "messages": [{"role": "user", "content": "Question and retrieved context"}],
  "stream": true,
  "max_tokens": 1024
}
```

The complete UTF-8 JSON body, including escaping, is limited to 32768 bytes.
Query parameters and non-identity content encoding are rejected. Ordinary
relay message and generation-limit validation remains in effect. Request
group, actor, workspace team and Key fields cannot change the payer or the
account's authorized routing group.

## Authorization and billing

Before dispatch, revalidate the live dashboard session, current workspace
editor permission (personal owner or team admin/developer), and knowledge-base
membership through the existing knowledge authorization repository. Earlier
successful retrieval does not authorize a later model request. Locks finish
before provider I/O; dispatched requests are not continuously reauthorized.

`AccountWalletRelay` derives the identity from trusted session middleware.
`SetupAccountWalletContext` freshly reads the enabled account and its configured
model group, clears ambient team/Token context, and sets a server-only
`ContextKeyAccountWallet` marker. No HTTP header or body flag enables it.
It uses Token ID 0 and never creates or reads a model API Key.

Normal channel selection, request rate checks, model pricing, wallet
pre-consumption, settlement, consume logs and failure refunds are reused.
This route forces wallet-only funding regardless of personal subscription
preferences. There is no subscription or team-wallet fallback. Token quota
pre-consumption, adjustment and refund do not run. A balance insufficient for
ordinary relay pre-consumption fails before dispatch. Uncertain or interrupted
requests are not treated as free.

## Responses and recovery

- Non-streaming responses retain ordinary `chat.completion` JSON and usage.
- Streaming responses retain `data: {chat.completion.chunk...}\n\n`, ending in
  `data: [DONE]\n\n` only on completion. The endpoint bypasses gzip buffering.
- Responses use `Cache-Control: no-store`; there is no selected-Key echo.
- Workspace/auth/knowledge failures can use the existing Agent envelope.
  Account, routing and provider failures use ordinary relay `{error:{...}}`.
  Honor HTTP status and treat a stream without `[DONE]` as incomplete.
- Generated content is provider output. Displayed sources are the actual
  prior retrieval hits. The server does not certify generated citation claims.

There is no durable conversation, Run ID, idempotency receipt, replay, resume
or cancel API on this endpoint. Browser abort ends reading but does not prove
that the provider did no work or guarantee a refund. There is exactly one
upstream attempt even if ordinary relay retries are configured.

## Compatibility

Ordinary `/v1` token APIs and both existing `/pg/chat/completions` modes retain
their existing authentication and funding behavior, including explicit personal
Key, subscription and team policies. The legacy funding-key directory remains
available to compatible clients, but current personal settings and RAG do not
depend on it. Background Agent/workflow wallet snapshots are covered by their
own Run contracts; this endpoint does not grant worker authority.

## Verification

Local ignored `router/knowledge_account_wallet_test.go` covers JSON and SSE,
zero Keys, subscription-only preference overridden on this route, personal
wallet-only charges, unchanged team/subscription balances, insufficient
balance, provider failure refund, one attempt, object/session authorization
and existing token/playground compatibility. SQLite 3.50.4, MySQL 26.7.0 and
PostgreSQL 18.6 fresh/upgrade results are recorded in ignored
`.local-tests/agent-platform/rag-relay/matrix-wallet-9b02da9c8e/summary.json`.
All providers and databases in these checks are local isolated fixtures.
No production paid-provider result or minimum-engine-version claim is made.

Reviewed security references: [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
and [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
Applied controls are current server-side authentication/authorization, payer
derivation, bounded input, credential isolation and no implicit POST replay;
this is not whole-system ASVS certification.
