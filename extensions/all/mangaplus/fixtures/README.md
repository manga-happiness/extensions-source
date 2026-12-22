# MANGA Plus controlled fixtures

`messages.ts` encodes synthetic protobuf responses with the field numbers of the
Keiyoushi `Dto.kt` at `3b0a5e269ddf1284eaf99422f3100951f0aeb9fa`, plus a small
synthetic JPEG-signature image and its XOR-encrypted form. They are deterministic
contract/parsing fixtures, not captured evidence of current website availability.
No credentials, view tokens or downloaded manga content are included. `context.ts`
builds an SDK context with an injected clock and this transport for tests; the
package check imports `messages.ts` directly with Node type stripping.
