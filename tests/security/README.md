# Threat model

Who attacks: a stranger with any client of their own, another website in a player's browser, a player who wants money or
wants another player hurt. What is worth taking or breaking: accounts, the in-game money, the city being up, children's safety.

Checks: `hostile` = `hostile.test.ts` here (runs with `pnpm check`); the others are the tests of the server packages (CI).

| Threat                                                                       | What stops it                                                                                                        | Checked by                                                       |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Broken, made up or oversized messages crash or confuse the game server       | schema on every message, 16 KB limit, a feature's exception is counted and contained                                 | hostile                                                          |
| Moving by claim: teleport, off the map                                       | the server keeps a store of metres per body                                                                          | hostile, `apps/game/test/world.test.ts`                          |
| Money from made up commands                                                  | amounts are computed by the server; the client names things, not prices                                              | hostile (no line is ever paid), core rule tests                  |
| Flooding: messages, chat, connections per address                            | 10 slow messages and 30 inputs a second, 40 lines per address (IPv6 /64), silent lines closed                        | hostile, `server.test.ts`                                        |
| Another player's account: forged, stolen or repeated pass                    | Ed25519 tickets for one entry within 60 s; session secrets stored hashed; provider tokens once, bound to a nonce     | `login.test.ts`, `apps/api/test/auth.test.mjs`, `login.test.mjs` |
| Another website spending a visitor's guest allowance or reading answers      | Origin check, CORS list, no cookies                                                                                  | `apps/api/test`                                                  |
| The page framed by another site to steal clicks; a file read as another type | `frame-ancestors` (`'none'` through the tunnel, `'self'` in the house for `/check/`), `nosniff` (`deploy/Caddyfile`) | by hand after a deploy: `curl -I`                                |
| A dependency with a known hole                                               | pinned versions; `pnpm audit --prod` every night                                                                     | `tests/nightly.mjs`                                              |
| Payment forged, repeated or half done (test mode; real money is closed)      | signed Click calls, Payme till key, one payment once, one transaction                                                | `apps/api/test/pay.test.mjs`                                     |
| Secrets or private addresses committed                                       | `tools/secrets.mjs` before commit and in CI                                                                          | its self-test                                                    |

## Open, known

1. **Behind a proxy all API visitors share one address.** `apps/api` believes a proxy only on the same machine; on the
   test server the proxy is another container. One visitor can use up the guest and request limits of everybody, and so also shut out the payment providers' calls.
2. **Behind the tunnel the game server would see one address too** (the proxy would write the tunnel's). The limit of
   40 lines would then hold for the whole city. Must be settled before the tunnel is switched on.
3. **Big junk messages cost the game server more than real ones.** 1100 lines from 30 addresses sending 16 KB of junk
   made an honest player's ping 21 ms in the middle and 159 ms at worst (1 and 2 ms when quiet). With a 4 KB limit:
   1 and 5 ms. No real message is over about 4.3 KB (a `hello` with the longest token).
4. The WebSocket does not check `Origin`. Entry needs a ticket, which another site cannot get, so this matters only on a
   server without login (everybody a guest).
5. Buildings are not solid for the server: a changed client can drive through them.
6. `/health/game` tells anybody how many are playing.
7. No full Content-Security-Policy yet: sign-in scripts of the providers have to be listed and tried first.
8. **A guest cannot be reported or blocked.** Guests have no public code, and reports and blocks go by it. Anybody can
   take a new guest and write in the chat to the players near by, children among them; chat is not filtered, and a new
   guest escapes a sanction. To be settled before strangers are let in.
9. Height is not checked against the ground: a changed client can climb at up to 40 m/s and hover up to 300 m.
