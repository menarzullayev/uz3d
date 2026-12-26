# PostgreSQL 18 + PostGIS + pgvector: the database image the unified schema needs
FROM postgis/postgis:18-3.6
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends postgresql-18-pgvector && rm -rf /var/lib/apt/lists/*
