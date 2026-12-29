# One build of the whole repository, two images: `app` runs the game and account servers, `web` serves the built client
# with the heavy files and passes /ws and /api on. The build context is the repository.
# trixie: the server's compiled WebSocket library needs a newer C library than bookworm has.
FROM node:24-trixie-slim AS build
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=1
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# the commit, so that a report of a fault says which code it was
ARG UZ3D_RELEASE
# the public address, when there is one: a link to the game shows its picture from there
ARG UZ3D_SITE
RUN VITE_GAME_URL=/ws VITE_API_URL=/api VITE_SITE=$UZ3D_SITE pnpm --filter @uz3d/web build && pnpm --filter @uz3d/api build && pnpm --filter @uz3d/panel build && node deploy/alone.ts apps/web/dist && node deploy/precompress.mjs apps/web/dist/code

FROM build AS app
ENV NODE_ENV=production UZ3D_ASSETS=/aktivlar GAME_SAVE_DIR=/saves
RUN mkdir /saves && chown node /saves
USER node

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
# the page a phone opens to measure itself, driving as the phone tool does
COPY deploy/check /srv/check
COPY tools/phone/drive.js /srv/check/drive.js
# the testers' page of the closed beta: how to come in, what to try, what to write
COPY deploy/sinov /srv/sinov
# what one reads when the public way in is shut and its gate is gone (the gate itself serves the same)
COPY deploy/shut.html /srv/shut.html
# the moderator's page, beside the game on the same origin
COPY --from=build /app/apps/panel/dist /srv/panel
