# Test server

One computer on the home network with Docker. Plain `docker` commands, no compose plugin.

```bash
export UZ3D_STAGING=<ssh name>        # never written into the repository
node deploy/staging.mjs assets        # once, and after the heavy files change
node deploy/staging.mjs up            # the committed HEAD; if it does not answer, the version before comes back
node deploy/staging.mjs rollback
node deploy/staging.mjs status        # also: down
```

The page is at `http://<the computer's address>:8480`, on the home network only.

- Containers `uz3d-db`, `uz3d-game`, `uz3d-api`, `uz3d-web`; volumes `uz3d-db`, `uz3d-saves`; everything else in `~/uz3d`.
- `uz3d-int` has no way out. `uz3d-front` publishes the port and masquerades nothing, so no container can talk to the
  other devices of the house.
- Before every update the database is dumped to `~/uz3d/dumps`, then the migrations run. A rollback changes the code
  only: the newer tables stay, and `db/README.md` says how to undo a migration.
- Passwords and ticket keys are made on the server at the first update and stay in `~/uz3d/secrets`.
- Behind this proxy the account service sees one address for everybody, so its request limit is shared. The limit on new
  guests is raised to 300 in ten minutes for the same reason.
