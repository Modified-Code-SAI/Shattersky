# The match server, as a container for Google Cloud Run.
#
# It lives at the top of the repository because the server is built from
# several folders (apps/server and the packages it shares with the game), and
# Google Cloud's "deploy from a repository" builds from wherever this file is.
#
# To try it on your own machine, from the top of the repository:
#   docker build -t shattersky-match .
#   docker run --rm -p 8080:8080 shattersky-match
# Then http://localhost:8080/ answers with a line of JSON.

# --- Build: bundle the server and what it shares with the game into one file.
FROM node:22-slim AS build
WORKDIR /repo
# git reads main's history, for the older builds of the game the server keeps.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/protocol/package.json packages/protocol/
COPY packages/data/package.json packages/data/
COPY packages/sim/package.json packages/sim/
COPY tools/balance/package.json tools/balance/
COPY apps/server/package.json apps/server/
RUN npm ci --workspace=@shattersky/server --workspace=@shattersky/balance --workspace=@shattersky/sim --workspace=@shattersky/protocol --workspace=@shattersky/data
COPY . .
RUN npm run bundle --workspace=@shattersky/server
# The play link is published some time after this server is rebuilt, so for a
# while a player's page is a build behind. The server keeps the match engines
# of the last few content versions for those pages: dist/engines/v<version>.mjs.
# See apps/server/src/older-builds.ts.
RUN npm run older-builds --workspace=@shattersky/server

# --- Run: Node, that one file, and the older engines. No source and no packages.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/server/dist/ ./
# Not root: the server needs no rights on the machine.
USER node
# Cloud Run tells the server which port to use through PORT. This is its default.
EXPOSE 8080
CMD ["node", "server.mjs"]
