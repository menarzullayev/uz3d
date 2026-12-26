# Map preparation tools: GDAL, osmium, tippecanoe, osm2pgsql, PostgreSQL client
FROM debian:trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates gdal-bin osmium-tool tippecanoe osm2pgsql postgresql-client jq >/dev/null && rm -rf /var/lib/apt/lists/*
WORKDIR /ish
