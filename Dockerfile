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
# The version comes from "packageManager" in package.json.
RUN npm install --global corepack@latest && corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@shattersky/server..."
RUN pnpm --filter @shattersky/server bundle

# --- Run: Node and that one file. No source and no packages.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/server/dist/server.mjs ./server.mjs
# Not root: the server needs no rights on the machine.
USER node
# Cloud Run tells the server which port to use through PORT. This is its default.
EXPOSE 8080
CMD ["node", "server.mjs"]
