# Threat model

Who attacks: a stranger with any client of their own, another website in a player's browser, a player who wants money or
wants another player hurt. What is worth taking or breaking: accounts, the in-game money, the city being up, children's safety.

Checks: `hostile` = `hostile.test.ts` here (runs with `pnpm check`); the others are the tests of the server packages (CI).

| Threat                                                                                          | What stops it                                                                                                                             | Checked by                                                       |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Broken, made up or oversized messages crash or confuse the game server                          | schema on every message, 5 KB limit, a feature's exception is counted and contained                                                       | hostile                                                          |
| Moving by claim: teleport, off the map                                                          | the server keeps a store of metres per body                                                                                               | hostile, `apps/game/test/world.test.ts`                          |
| Money from made up commands                                                                     | amounts are computed by the server; the client names things, not prices                                                                   | hostile (no line is ever paid), core rule tests                  |
| Flooding: messages, chat, connections per address                                               | 10 slow messages and 30 inputs a second, 40 lines per address (IPv6 /64; with login, half the city's places if more), silent lines closed | hostile, `server.test.ts`                                        |
| Behind the proxy and the tunnel: everybody taken for one address; the public told how many play | the proxy writes the visitor's address; `Cf-Connecting-Ip` believed on the tunnel's port only; `/health/game` `404` there                 | `server.sh tunnel check` (`deploy/addresses.mjs`)                |
| Another player's account: forged, stolen or repeated pass                                       | Ed25519 tickets for one entry within 60 s; session secrets stored hashed; provider tokens once, bound to a nonce                          | `login.test.ts`, `apps/api/test/auth.test.mjs`, `login.test.mjs` |
| Another website spending a visitor's guest allowance or reading answers                         | Origin check, CORS list, no cookies                                                                                                       | `apps/api/test`                                                  |
| The page framed by another site to steal clicks; a file read as another type                    | `frame-ancestors` (`'none'` through the tunnel, `'self'` in the house for `/check/`), `nosniff` (`deploy/Caddyfile`)                      | by hand after a deploy: `curl -I`                                |
| A dependency with a known hole                                                                  | pinned versions; `pnpm audit --prod` every night                                                                                          | `tests/nightly.mjs`                                              |
| Payment forged, repeated or half done (test mode; real money is closed)                         | signed Click calls, Payme till key, one payment once, one transaction                                                                     | `apps/api/test/pay.test.mjs`                                     |
| Secrets or private addresses committed                                                          | `tools/secrets.mjs` before commit and in CI                                                                                               | its self-test                                                    |

## Open points

The points still open are kept by the team, not in this public repository.
