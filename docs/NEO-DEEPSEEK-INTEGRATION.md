# NEO DeepSeek Integration — Gate 072

## Status

The DeepSeek provider adapter is staged in the feature branch `feat/deepseek-provider-gate070` and pull request #1472. It is not enabled in any runtime. No API key, NEO Pass subject mapping, external-transmission approval resolver, or deployment configuration has been installed.

## Integration boundary

This is a server-side NEO Model Gateway adapter to the DeepSeek Responses API. It is not a connector from the consumer website `chat.deepseek.com` to Google Drive, and it does not authenticate the consumer DeepSeek website account. The email address associated with a DeepSeek consumer account is not cryptographically asserted by a DeepSeek API key.

NEO authenticates its own callers through the existing NEO Pass trust boundary. DeepSeek receives only the approved prompt content for a single inference request. It receives no Relay folder credentials, Drive tokens, filesystem access, shell access, browser access, or write capability.

## Required server-side configuration

The adapter is not registered unless all three settings are present:

- `NEO_DEEPSEEK_ENABLED=true`
- `DEEPSEEK_API_KEY`
- `NEO_DEEPSEEK_ALLOWED_SUBJECT_ID`

The subject ID must be the exact NEO Pass subject authorized by the owner. It is not the user's email address and must not be guessed. The value belongs in a server-side secret/configuration store, never in browser code or a `VITE_*` variable.

The initial model defaults to `deepseek-flash`; `DEEPSEEK_MODEL` may select another currently supported model after review.

## External-transmission approval

The gateway accepts a DeepSeek advisory mission only when a trusted server-side `resolveDeepSeekAuthorization` callback returns:

- `approved: true`
- `dataClassification: "public"` or `"synthetic"`

The callback is not wired in the production entrypoint. Therefore the current runtime fails closed and rejects DeepSeek missions. Client-supplied `dataClassification` and `externalTransmissionApproved` values are ignored.

For DeepSeek missions, the gateway also strips client system prompts, perspective context, thread/conversation state, and knowledge attachments. The router supplies a fixed non-sensitive advisory system instruction. Tools are disabled with `tool_choice: "none"`; no tools array or provider conversation-state linkage is sent.

## Governance

- DeepSeek output is advisory and non-authoritative.
- No automatic Relay ingestion, document modification, publishing, or execution is permitted.
- No sensitive, personal, legal, financial, or confidential Relay content is approved for transmission.
- The feature remains disabled by default.
- A successful test suite is not production authorization.
- Owner approval and a separate production activation decision are required before configuring credentials or enabling the provider.

## Validation record

The implementation branch's latest recorded validation includes successful repository build and test runs, the communications and situational-awareness regression suites, and the GitHub Advanced Security workflow. Third-party deployment checks and the Aikido check are tracked separately; their status must not be represented as passing when skipped or rate-limited.
