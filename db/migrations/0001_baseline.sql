-- Baseline: the schema as it was when migrations started. Never edited; change the model and add a migration.
-- Yaratilgan fayl: db/generate.py. Qo'lda o'zgartirilmaydi, manba: db/model/*.er
create extension if not exists postgis;
create extension if not exists pg_trgm;
create extension if not exists btree_gist;
create extension if not exists vector;
create schema core;
create schema pipe;
create schema geo;
create schema bld;
create schema asset;
create schema capture;
create schema road;
create schema twin;
create schema hrt;
create schema tour;
create schema biz;
create schema pay;
create schema iam;
create schema game;
create schema social;
create schema ops;
create schema ai;
create domain core.i18n as jsonb check (jsonb_typeof(value) = 'object' and value <> '{}'::jsonb and value - array['uz','uz_cyrl','kaa','ru','en'] = '{}'::jsonb);
comment on domain core.i18n is 'Ko''p tilli matn: uz, uz_cyrl, kaa, ru, en';
create table core.language (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  script text not null,
  constraint language_script_ck check (script in ('latin', 'cyrillic')),
  is_default boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table core.ui_text (
  id uuid default uuidv7() not null,
  key text not null,
  body core.i18n not null,
  context text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (key)
);
create table core.unit (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  quantity text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table core.currency (
  id uuid default uuidv7() not null,
  code text not null,
  numeric_code integer not null,
  minor_digits smallint default 2 not null,
  name core.i18n not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  unique (numeric_code)
);
create table core.code_list (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  standard_uri text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table core.code_value (
  id uuid default uuidv7() not null,
  list_id uuid not null,
  parent_id uuid,
  code text not null,
  name core.i18n not null,
  definition core.i18n,
  external_uri text,
  sort integer default 0 not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (list_id, code)
);
create table core.quality_tier (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  rank smallint not null,
  target_accuracy_m numeric(6,3),
  max_triangles_per_object integer,
  needs_capture boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  unique (rank)
);
create table core.holiday (
  id uuid default uuidv7() not null,
  day date not null,
  name core.i18n not null,
  is_day_off boolean default true not null,
  is_recurring boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (day)
);
create table core.legal_constant (
  id uuid default uuidv7() not null,
  code text not null,
  value numeric(18,4) not null,
  unit_id uuid,
  effective_from date not null,
  effective_to date,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code, effective_from)
);
create table core.legal_document (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  number text,
  article text,
  url text,
  adopted_on date,
  edition_on date,
  reviewed_by_lawyer boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.data_source (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint data_source_kind_ck check (kind in ('open_data', 'state_registry', 'satellite', 'aerial', 'drone', 'laser_scan', 'street_photo', 'partner', 'community', 'manual', 'simulation')),
  publisher text,
  home_url text,
  terms_url text,
  attribution_text core.i18n,
  default_confidence real,
  contact text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (default_confidence between 0 and 1)
);
create table pipe.dataset (
  id uuid default uuidv7() not null,
  data_source_id uuid not null,
  code text not null,
  name core.i18n not null,
  format text not null,
  coverage geometry(MultiPolygon,4326),
  update_interval interval,
  owner_note text,
  access text not null,
  constraint dataset_access_ck check (access in ('public', 'on_request', 'contract', 'internal')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pipe.dataset_release (
  id uuid default uuidv7() not null,
  dataset_id uuid not null,
  version text not null,
  released_on date,
  fetched_at timestamptz,
  record_count bigint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (dataset_id, version)
);
create table pipe.download_file (
  id uuid default uuidv7() not null,
  release_id uuid not null,
  url text not null,
  storage_key text not null,
  bytes bigint not null,
  sha256 text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (release_id, storage_key)
);
create table pipe.layer (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  domain text not null,
  owner_team text not null,
  update_interval interval not null,
  visibility text default 'public' not null,
  constraint layer_visibility_ck check (visibility in ('public', 'registered', 'partner', 'restricted')),
  quality_tier_id uuid,
  is_simulated boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pipe.layer_dataset (
  layer_id uuid not null,
  dataset_id uuid not null,
  priority smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (layer_id, dataset_id)
);
create table pipe.import_run (
  id uuid default uuidv7() not null,
  release_id uuid not null,
  layer_id uuid not null,
  state text not null,
  constraint import_run_state_ck check (state in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  parameters jsonb default '{}' not null,
  started_at timestamptz,
  finished_at timestamptz,
  rows_read bigint default 0 not null,
  rows_written bigint default 0 not null,
  rows_rejected bigint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.import_error (
  id uuid default uuidv7() not null,
  import_run_id uuid not null,
  source_ref text,
  rule text not null,
  detail text not null,
  raw jsonb,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.source_record (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  dataset_id uuid not null,
  external_id text not null,
  external_version text,
  raw jsonb,
  first_import_id uuid,
  last_import_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (dataset_id, external_id, feature_id)
);
create table pipe.feature_match (
  id uuid default uuidv7() not null,
  kept_record_id uuid not null,
  merged_record_id uuid not null,
  method text not null,
  constraint feature_match_method_ck check (method in ('overlap', 'name', 'address', 'manual')),
  score real not null,
  overlap_ratio real,
  decided_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (kept_record_id, merged_record_id)
);
create table pipe.field_provenance (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  field text not null,
  data_source_id uuid not null,
  source_ref text,
  confidence real not null,
  measured_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id, field, data_source_id)
);
create table pipe.validation_rule (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  severity text not null,
  constraint validation_rule_severity_ck check (severity in ('info', 'warning', 'error')),
  expression text not null,
  layer_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pipe.validation_result (
  id uuid default uuidv7() not null,
  rule_id uuid not null,
  feature_id uuid,
  build_id uuid,
  detail text not null,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.build (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint build_kind_ck check (kind in ('terrain', 'buildings', 'roads', 'game_tiles', 'search', 'textures', 'navigation', 'full')),
  code_version text not null,
  parameters jsonb default '{}' not null,
  state text not null,
  constraint build_state_ck check (state in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  started_at timestamptz,
  finished_at timestamptz,
  triggered_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.build_step (
  id uuid default uuidv7() not null,
  build_id uuid not null,
  seq smallint not null,
  name text not null,
  state text not null,
  constraint build_step_state_ck check (state in ('queued', 'running', 'succeeded', 'failed', 'skipped')),
  items_done bigint default 0 not null,
  items_total bigint,
  duration interval,
  log_key text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (build_id, seq)
);
create table pipe.release (
  id uuid default uuidv7() not null,
  version text not null,
  build_id uuid not null,
  channel text not null,
  constraint release_channel_ck check (channel in ('internal', 'beta', 'public')),
  notes core.i18n,
  published_at timestamptz,
  published_by uuid,
  rolled_back_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (version)
);
create table pipe.release_area (
  release_id uuid not null,
  admin_unit_id uuid not null,
  quality_tier_id uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (release_id, admin_unit_id)
);
create table pipe.feature_revision (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  revision integer not null,
  change text not null,
  constraint feature_revision_change_ck check (change in ('create', 'update', 'merge', 'split', 'retire', 'restore')),
  before jsonb,
  after jsonb,
  changed_by uuid,
  import_run_id uuid,
  suggestion_id uuid,
  changed_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id, revision)
);
create table pipe.edit_suggestion (
  id uuid default uuidv7() not null,
  feature_id uuid,
  account_id uuid not null,
  kind text not null,
  constraint edit_suggestion_kind_ck check (kind in ('height', 'floors', 'name', 'address', 'position', 'shape', 'use', 'colour', 'road_attribute', 'missing_object', 'removed_object', 'photo', 'other')),
  location geometry(Point,4326) not null,
  proposed jsonb not null,
  comment text,
  state text default 'submitted' not null,
  constraint edit_suggestion_state_ck check (state in ('submitted', 'in_review', 'accepted', 'rejected', 'duplicate', 'withdrawn')),
  duplicate_of uuid,
  decided_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.suggestion_evidence (
  id uuid default uuidv7() not null,
  suggestion_id uuid not null,
  media_id uuid,
  url text,
  measurement jsonb,
  taken_at timestamptz,
  location geometry(Point,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.suggestion_review (
  id uuid default uuidv7() not null,
  suggestion_id uuid not null,
  reviewer_id uuid not null,
  verdict text not null,
  constraint suggestion_review_verdict_ck check (verdict in ('accept', 'reject', 'need_more')),
  reason text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (suggestion_id, reviewer_id)
);
create table pipe.contributor_score (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  accepted integer default 0 not null,
  rejected integer default 0 not null,
  trust real default 0.5 not null,
  rank_code text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id)
);
create table pipe.contribution_reward (
  id uuid default uuidv7() not null,
  suggestion_id uuid not null,
  wallet_entry_id uuid,
  item_id uuid,
  xp integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (suggestion_id)
);
create table geo.feature (
  id uuid default uuidv7() not null,
  class text not null,
  constraint feature_class_ck check (class in ('building', 'building_part', 'structure', 'landmark', 'road_segment', 'road_node', 'junction', 'crossing', 'rail_segment', 'transit_stop', 'water', 'green', 'tree', 'terrain_object', 'parcel', 'place', 'street_object', 'heritage_object', 'utility', 'sensor_site', 'interior', 'zone', 'other')),
  admin_unit_id uuid,
  tile_id uuid,
  quality_tier_id uuid,
  centroid geometry(Point,4326) not null,
  status text default 'active' not null,
  constraint feature_status_ck check (status in ('planned', 'active', 'under_construction', 'demolished', 'hidden')),
  is_restricted boolean default false not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.feature_name (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  language_id uuid not null,
  kind text not null,
  constraint feature_name_kind_ck check (kind in ('official', 'common', 'short', 'historic', 'alternative')),
  value text not null,
  search_key text not null,
  is_generated boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id, language_id, kind, value)
);
create table geo.feature_tag (
  feature_id uuid not null,
  key text not null,
  value text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (feature_id, key)
);
create table geo.feature_link (
  id uuid default uuidv7() not null,
  from_id uuid not null,
  to_id uuid not null,
  kind text not null,
  constraint feature_link_kind_ck check (kind in ('part_of', 'inside', 'in_front_of', 'replaces', 'serves', 'belongs_to', 'related')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (from_id, to_id, kind),
  check (from_id <> to_id)
);
create table geo.admin_unit (
  id uuid default uuidv7() not null,
  parent_id uuid,
  level text not null,
  constraint admin_unit_level_ck check (level in ('country', 'region', 'district', 'city', 'town', 'village', 'mahalla')),
  name core.i18n not null,
  soato text,
  boundary geometry(MultiPolygon,4326),
  label_point geometry(Point,4326),
  population integer,
  area_km2 numeric(12,3),
  is_first_wave boolean default false not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (soato),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.admin_unit_code (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  scheme text not null,
  constraint admin_unit_code_scheme_ck check (scheme in ('soato', 'plate', 'postal', 'siat', 'iso', 'cadastre')),
  code text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (scheme, code, admin_unit_id)
);
create table geo.street (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  name core.i18n not null,
  kind text not null,
  constraint street_kind_ck check (kind in ('avenue', 'street', 'lane', 'passage', 'square', 'embankment', 'highway', 'other')),
  previous_name core.i18n,
  search_key text not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.address (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  street_id uuid,
  house_number text,
  block text,
  postal_code text,
  full_text core.i18n not null,
  location geometry(Point,4326) not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.feature_address (
  feature_id uuid not null,
  address_id uuid not null,
  is_primary boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (feature_id, address_id)
);
create table geo.parcel (
  id uuid not null,
  cadastre_number text,
  shape geometry(MultiPolygon,4326),
  area_m2 numeric(14,2),
  land_use_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (cadastre_number),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.land_use_area (
  id uuid not null,
  use_id uuid not null,
  shape geometry(MultiPolygon,4326) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.land_cover_area (
  id uuid default uuidv7() not null,
  cover text not null,
  constraint land_cover_area_cover_ck check (cover in ('tree', 'shrub', 'grass', 'crop', 'built', 'bare', 'snow', 'water', 'wetland', 'salt', 'sand')),
  shape geometry(MultiPolygon,4326) not null,
  tile_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.water_body (
  id uuid not null,
  kind text not null,
  constraint water_body_kind_ck check (kind in ('lake', 'reservoir', 'pond', 'pool', 'fountain', 'wetland', 'other')),
  shape geometry(MultiPolygon,4326) not null,
  surface_level_m numeric(8,2),
  depth_m numeric(7,2),
  is_seasonal boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.waterway (
  id uuid not null,
  kind text not null,
  constraint waterway_kind_ck check (kind in ('river', 'canal', 'stream', 'ditch', 'aryk', 'drain')),
  path geometry(LineStringZ,4326) not null,
  width_m numeric(7,2),
  is_covered boolean default false not null,
  flow_direction_known boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.green_area (
  id uuid not null,
  kind text not null,
  constraint green_area_kind_ck check (kind in ('park', 'garden', 'square', 'lawn', 'orchard', 'forest', 'field', 'cemetery', 'other')),
  shape geometry(MultiPolygon,4326) not null,
  tree_density_per_ha numeric(8,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.tree_species (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  latin_name text,
  height_min_m numeric(5,2),
  height_max_m numeric(5,2),
  crown_ratio numeric(4,2),
  is_evergreen boolean default false not null,
  season_colours jsonb,
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table geo.tree (
  id uuid not null,
  species_id uuid,
  location geometry(PointZ,4326) not null,
  height_m numeric(5,2),
  crown_m numeric(5,2),
  is_generated boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.planting_rule (
  id uuid default uuidv7() not null,
  code text not null,
  context text not null,
  constraint planting_rule_context_ck check (context in ('street', 'yard', 'park', 'canal', 'highway')),
  species_id uuid,
  spacing_m numeric(5,2) not null,
  offset_m numeric(5,2) not null,
  probability real default 1 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table geo.elevation_layer (
  id uuid default uuidv7() not null,
  code text not null,
  dataset_id uuid not null,
  resolution_m numeric(7,2) not null,
  vertical_datum text not null,
  vertical_accuracy_m numeric(6,2),
  coverage geometry(MultiPolygon,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table geo.elevation_tile (
  id uuid default uuidv7() not null,
  layer_id uuid not null,
  tile_id uuid not null,
  base_height_m numeric(9,3) not null,
  step_m numeric(6,4) default 0.01 not null,
  min_m numeric(9,3) not null,
  max_m numeric(9,3) not null,
  file_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (layer_id, tile_id),
  check (max_m >= min_m)
);
create table geo.terrain_edit (
  id uuid default uuidv7() not null,
  shape geometry(MultiPolygon,4326) not null,
  mode text not null,
  constraint terrain_edit_mode_ck check (mode in ('flatten', 'raise', 'lower', 'smooth')),
  height_m numeric(9,3),
  reason text not null,
  build_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.tile (
  id uuid default uuidv7() not null,
  scheme text not null,
  constraint tile_scheme_ck check (scheme in ('quadtree', 'game_grid')),
  level smallint not null,
  x integer not null,
  y integer not null,
  parent_id uuid,
  bounds geometry(MultiPolygon,4326) not null,
  origin geometry(PointZ,4326) not null,
  min_height_m numeric(9,3),
  max_height_m numeric(9,3),
  feature_count integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (scheme, level, x, y)
);
create table geo.poi (
  id uuid not null,
  category_id uuid not null,
  location geometry(PointZ,4326) not null,
  building_id uuid,
  phone text,
  website text,
  opening_text text,
  branch_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table geo.street_object (
  id uuid not null,
  type_id uuid not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2),
  asset_id uuid,
  is_breakable boolean default false not null,
  mass_kg numeric(8,2),
  is_generated boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.street_light (
  id uuid not null,
  height_m numeric(5,2),
  power_w numeric(7,2),
  colour_k integer,
  group_code text,
  schedule jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.search_entry (
  id uuid default uuidv7() not null,
  feature_id uuid,
  address_id uuid,
  admin_unit_id uuid,
  title core.i18n not null,
  search_text text not null,
  weight real default 1 not null,
  location geometry(Point,4326) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(feature_id, address_id, admin_unit_id) = 1)
);
create table bld.family (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  era text,
  floor_height_m numeric(4,2) not null,
  ground_floor_height_m numeric(4,2),
  typical_floors_min smallint,
  typical_floors_max smallint,
  default_roof_id uuid,
  facade_style_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table bld.family_rule (
  id uuid default uuidv7() not null,
  family_id uuid not null,
  seq integer not null,
  condition jsonb not null,
  admin_unit_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (seq)
);
create table bld.building (
  id uuid not null,
  footprint geometry(MultiPolygon,4326) not null,
  height_m numeric(7,2) not null,
  height_origin text not null,
  constraint building_height_origin_ck check (height_origin in ('measured', 'tagged', 'floors', 'neighbour', 'area_average', 'family_default')),
  height_confidence real not null,
  height_error_m numeric(5,2),
  floors smallint,
  floors_below smallint,
  ground_level_m numeric(8,2),
  family_id uuid,
  use_id uuid,
  built_year smallint,
  parcel_id uuid,
  cadastre_number text,
  has_interior boolean default false not null,
  is_landmark boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (height_m between 0 and 1000),
  check (height_confidence between 0 and 1),
  check (floors is null or floors between 0 and 200)
);
create table bld.height_estimate (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  method text not null,
  constraint height_estimate_method_ck check (method in ('measured', 'tagged', 'floors', 'neighbour', 'area_average', 'family_default', 'photo', 'community')),
  height_m numeric(7,2) not null,
  error_m numeric(5,2),
  confidence real not null,
  data_source_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, method, data_source_id)
);
create table bld.building_part (
  id uuid not null,
  building_id uuid not null,
  footprint geometry(MultiPolygon,4326) not null,
  base_height_m numeric(7,2) default 0 not null,
  top_height_m numeric(7,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (top_height_m > base_height_m)
);
create table bld.building_solid (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  lod numeric(2,1) not null,
  shape geometry(GeometryZ,4326) not null,
  volume_m3 numeric(14,2),
  geometry_error_m numeric(6,3),
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, lod),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.surface (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  parent_id uuid,
  kind text not null,
  constraint surface_kind_ck check (kind in ('roof', 'wall', 'ground', 'window', 'door', 'ceiling', 'floor', 'balcony', 'other')),
  shape geometry(GeometryZ,4326) not null,
  material_id uuid,
  area_m2 numeric(12,2),
  azimuth_deg numeric(5,2),
  tilt_deg numeric(5,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.roof (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  shape_id uuid not null,
  height_m numeric(6,2),
  direction_deg numeric(5,2),
  material_id uuid,
  colour text,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.appearance (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  facade_style_id uuid,
  wall_material_id uuid,
  wall_colour text,
  accent_colour text,
  condition text,
  constraint appearance_condition_ck check (condition in ('new', 'good', 'worn', 'ruined')),
  origin text not null,
  constraint appearance_origin_ck check (origin in ('photo', 'registry', 'community', 'rule')),
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.facade_style (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  grammar jsonb not null,
  night_window_share real,
  ornament_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table bld.facade (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  side_index smallint not null,
  azimuth_deg numeric(5,2),
  floors smallint,
  bays smallint,
  description jsonb not null,
  photo_reference_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, side_index),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.facade_element (
  id uuid default uuidv7() not null,
  facade_id uuid not null,
  kind_id uuid not null,
  floor smallint,
  u_m numeric(7,2) not null,
  v_m numeric(7,2) not null,
  width_m numeric(6,2),
  height_m numeric(6,2),
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.entrance (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  location geometry(PointZ,4326) not null,
  kind text not null,
  constraint entrance_kind_ck check (kind in ('main', 'secondary', 'service', 'garage', 'emergency', 'shop')),
  heading_deg numeric(5,2),
  is_accessible boolean,
  door_width_m numeric(4,2),
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.building_use (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  use_id uuid not null,
  floor_from smallint,
  floor_to smallint,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.unit (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  number text not null,
  floor smallint,
  rooms smallint,
  area_m2 numeric(9,2),
  cadastre_number text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, number),
  unique (cadastre_number)
);
create table bld.risk (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  hazard text not null,
  constraint risk_hazard_ck check (hazard in ('earthquake', 'flood', 'mudflow', 'fire', 'landslide', 'subsidence')),
  level smallint not null,
  typology text,
  model_version text not null,
  assessed_at timestamptz not null,
  data_source_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, hazard, model_version),
  check (level between 0 and 5)
);
create table bld.building_operation (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  period tstzrange not null,
  energy_kwh numeric(14,2),
  water_m3 numeric(12,2),
  occupancy integer,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table bld.structure (
  id uuid not null,
  kind text not null,
  constraint structure_kind_ck check (kind in ('bridge', 'tunnel', 'wall', 'tower', 'dam', 'mast', 'gate', 'monument', 'stadium', 'other')),
  shape geometry(GeometryZ,4326) not null,
  height_m numeric(7,2),
  clearance_m numeric(5,2),
  load_limit_t numeric(7,2),
  built_year smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.landmark (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  title core.i18n not null,
  summary core.i18n not null,
  category_id uuid not null,
  quality_tier_id uuid not null,
  replaces_source_object boolean default true not null,
  card_media_id uuid,
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id)
);
create table bld.landmark_part (
  id uuid default uuidv7() not null,
  landmark_id uuid not null,
  code text not null,
  name core.i18n,
  shape_kind text not null,
  dimensions jsonb not null,
  local_position real[] not null,
  constraint landmark_part_local_position_ck check (cardinality(local_position) = 3),
  local_rotation real[],
  constraint landmark_part_local_rotation_ck check (cardinality(local_rotation) = 4),
  material_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (landmark_id, code)
);
create table bld.landmark_fact (
  id uuid default uuidv7() not null,
  landmark_id uuid not null,
  label core.i18n not null,
  value core.i18n not null,
  source_url text not null,
  checked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.interior (
  id uuid not null,
  building_id uuid not null,
  kind text not null,
  constraint interior_kind_ck check (kind in ('measured', 'designed', 'generated')),
  seed bigint,
  rule_id uuid,
  asset_version_id uuid,
  column_grid_m numeric(5,2),
  bearing_deg numeric(5,2),
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.interior_rule (
  id uuid default uuidv7() not null,
  code text not null,
  layout text not null,
  constraint interior_rule_layout_ck check (layout in ('ring', 'spine', 'open', 'courtyard', 'hall')),
  min_width_m numeric(6,2) not null,
  min_depth_m numeric(6,2) not null,
  use_id uuid,
  room_mix jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table bld.floor (
  id uuid default uuidv7() not null,
  interior_id uuid not null,
  number smallint not null,
  elevation_m numeric(7,2) not null,
  height_m numeric(5,2) not null,
  outline geometry(MultiPolygon,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (interior_id, number)
);
create table bld.room (
  id uuid default uuidv7() not null,
  floor_id uuid not null,
  code text not null,
  name core.i18n,
  use_id uuid,
  outline geometry(MultiPolygon,4326),
  local_outline jsonb not null,
  organisation_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (floor_id, code)
);
create table bld.wall (
  id uuid default uuidv7() not null,
  floor_id uuid not null,
  kind text not null,
  constraint wall_kind_ck check (kind in ('wall', 'column', 'partition', 'glass', 'railing')),
  local_from real[] not null,
  constraint wall_local_from_ck check (cardinality(local_from) = 3),
  local_to real[] not null,
  constraint wall_local_to_ck check (cardinality(local_to) = 3),
  thickness_m numeric(4,2) not null,
  height_m numeric(5,2) not null,
  material_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.opening (
  id uuid default uuidv7() not null,
  wall_id uuid not null,
  kind text not null,
  constraint opening_kind_ck check (kind in ('door', 'window', 'arch', 'gate')),
  room_a_id uuid,
  room_b_id uuid,
  offset_m numeric(6,2) not null,
  width_m numeric(4,2) not null,
  height_m numeric(4,2) not null,
  is_locked boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.vertical_link (
  id uuid default uuidv7() not null,
  interior_id uuid not null,
  kind text not null,
  constraint vertical_link_kind_ck check (kind in ('stairs', 'elevator', 'escalator', 'ramp', 'ladder')),
  from_floor_id uuid not null,
  to_floor_id uuid not null,
  local_position real[] not null,
  constraint vertical_link_local_position_ck check (cardinality(local_position) = 3),
  width_m numeric(4,2),
  is_accessible boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.furniture_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  asset_id uuid,
  is_seat boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table bld.furniture (
  id uuid default uuidv7() not null,
  room_id uuid not null,
  type_id uuid not null,
  local_position real[] not null,
  constraint furniture_local_position_ck check (cardinality(local_position) = 3),
  yaw_deg numeric(5,2) default 0 not null,
  count smallint default 1 not null,
  spacing_m numeric(5,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.interior_measurement (
  id uuid default uuidv7() not null,
  interior_id uuid not null,
  subject text not null,
  value_m numeric(8,3) not null,
  accuracy_m numeric(5,3) not null,
  photo_reference_id uuid,
  confidence real not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.waypoint (
  id uuid default uuidv7() not null,
  floor_id uuid not null,
  local_position real[] not null,
  constraint waypoint_local_position_ck check (cardinality(local_position) = 3),
  name core.i18n,
  is_poi boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table bld.waypoint_link (
  from_id uuid not null,
  to_id uuid not null,
  length_m numeric(7,2) not null,
  is_accessible boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (from_id, to_id)
);
create table asset.file (
  id uuid default uuidv7() not null,
  storage_key text not null,
  bucket text not null,
  mime text not null,
  bytes bigint not null,
  sha256 text not null,
  compression text,
  residency text default 'any' not null,
  constraint file_residency_ck check (residency in ('uzbekistan_only', 'any')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (storage_key)
);
create table asset.asset (
  id uuid default uuidv7() not null,
  code text not null,
  kind text not null,
  constraint asset_kind_ck check (kind in ('model', 'texture', 'material', 'animation', 'sound', 'music', 'splat', 'point_cloud', 'character', 'ui', 'effect')),
  name core.i18n not null,
  owner_team text,
  origin text not null,
  constraint asset_origin_ck check (origin in ('made', 'captured', 'generated', 'purchased', 'partner')),
  attribution text,
  current_version_id uuid,
  is_adult_only boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table asset.version (
  id uuid default uuidv7() not null,
  asset_id uuid not null,
  number integer not null,
  state text not null,
  constraint version_state_ck check (state in ('draft', 'review', 'approved', 'retired')),
  triangles integer,
  size_m real[],
  constraint version_size_m_ck check (cardinality(size_m) = 3),
  bounds jsonb,
  made_by uuid,
  approved_by uuid,
  notes text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (asset_id, number)
);
create table asset.lod (
  id uuid default uuidv7() not null,
  version_id uuid not null,
  level smallint not null,
  file_id uuid not null,
  triangles integer not null,
  max_distance_m numeric(8,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (version_id, level)
);
create table asset.material (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  base_colour text not null,
  roughness real,
  metallic real,
  texture_id uuid,
  night_glow real,
  is_local boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table asset.texture (
  id uuid default uuidv7() not null,
  asset_id uuid,
  kind text not null,
  constraint texture_kind_ck check (kind in ('albedo', 'normal', 'orm', 'emissive', 'atlas', 'lightmap', 'far_view')),
  file_id uuid not null,
  width integer not null,
  height integer not null,
  metres_per_tile numeric(7,3),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.ornament (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  tradition text not null,
  constraint ornament_tradition_ck check (tradition in ('girih', 'islimi', 'kufic', 'epigraphic', 'modern')),
  period_id uuid,
  texture_id uuid,
  parameters jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table asset.animation (
  id uuid default uuidv7() not null,
  asset_id uuid not null,
  code text not null,
  duration_s numeric(7,3) not null,
  is_loop boolean default false not null,
  file_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table asset.sound (
  id uuid default uuidv7() not null,
  asset_id uuid not null,
  code text not null,
  category text not null,
  constraint sound_category_ck check (category in ('vehicle', 'nature', 'crowd', 'interface', 'machine', 'animal', 'weather', 'music', 'voice')),
  file_id uuid,
  synthesis jsonb,
  loudness_db numeric(5,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table asset.music_track (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  artist text not null,
  file_id uuid not null,
  duration_s integer not null,
  mood text,
  is_licensed_for_stream boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.radio_station (
  id uuid default uuidv7() not null,
  name core.i18n not null,
  stream_url text,
  admin_unit_id uuid,
  coverage_km numeric(7,2),
  is_live boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.radio_item (
  id uuid default uuidv7() not null,
  station_id uuid not null,
  seq integer not null,
  track_id uuid,
  creative_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (station_id, seq),
  check (num_nonnulls(track_id, creative_id) = 1)
);
create table asset.speech_pack (
  id uuid default uuidv7() not null,
  language_id uuid not null,
  kind text not null,
  constraint speech_pack_kind_ck check (kind in ('recognition', 'synthesis')),
  version text not null,
  file_id uuid not null,
  runs_on text not null,
  constraint speech_pack_runs_on_ck check (runs_on in ('device', 'server')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.media (
  id uuid default uuidv7() not null,
  file_id uuid not null,
  kind text not null,
  constraint media_kind_ck check (kind in ('photo', 'video', 'audio', 'document', 'panorama')),
  title core.i18n,
  author text,
  taken_at timestamptz,
  location geometry(PointZ,4326),
  heading_deg numeric(5,2),
  width integer,
  height integer,
  is_anonymised boolean default false not null,
  uploaded_by uuid,
  rights_note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.feature_media (
  feature_id uuid not null,
  media_id uuid not null,
  role text not null,
  constraint feature_media_role_ck check (role in ('cover', 'gallery', 'evidence', 'historic', 'texture_source')),
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (feature_id, media_id)
);
create table asset.placement (
  id uuid default uuidv7() not null,
  asset_version_id uuid not null,
  feature_id uuid,
  position geometry(PointZ,4326) not null,
  rotation real[] not null,
  constraint placement_rotation_ck check (cardinality(rotation) = 4),
  scale real[] default '{1,1,1}' not null,
  constraint placement_scale_ck check (cardinality(scale) = 3),
  active tstzrange,
  age_mode text default 'all' not null,
  constraint placement_age_mode_ck check (age_mode in ('all', 'teen', 'adult')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.tileset (
  id uuid default uuidv7() not null,
  release_id uuid not null,
  layer_id uuid not null,
  format text not null,
  constraint tileset_format_ck check (format in ('3d_tiles', 'quantized_mesh', 'game_tile', 'raster', 'vector')),
  root_url text not null,
  geometric_error numeric(10,2),
  schema_json jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (release_id, layer_id, format)
);
create table asset.tile_content (
  id uuid default uuidv7() not null,
  tileset_id uuid not null,
  tile_id uuid not null,
  lod smallint not null,
  file_id uuid not null,
  feature_count integer default 0 not null,
  geometric_error numeric(10,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (tileset_id, tile_id, lod)
);
create table asset.splat (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  version_id uuid not null,
  splat_count bigint not null,
  sh_degree smallint not null,
  frame jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table asset.point_cloud (
  id uuid default uuidv7() not null,
  feature_id uuid,
  capture_session_id uuid,
  file_id uuid not null,
  point_count bigint not null,
  spacing_mm numeric(7,2),
  is_georeferenced boolean default false not null,
  coverage geometry(MultiPolygon,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.project (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  feature_id uuid,
  admin_unit_id uuid,
  target_tier_id uuid not null,
  state text not null,
  constraint project_state_ck check (state in ('planned', 'permitting', 'capturing', 'processing', 'review', 'done', 'cancelled')),
  lead_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.permit (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  kind text not null,
  constraint permit_kind_ck check (kind in ('drone_flight', 'aerial_survey', 'heritage_access', 'property_access')),
  authority text not null,
  number text,
  valid_from date,
  valid_to date,
  area geometry(MultiPolygon,4326),
  state text not null,
  constraint permit_state_ck check (state in ('draft', 'submitted', 'granted', 'refused', 'expired')),
  legal_document_id uuid,
  file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.restricted_zone (
  id uuid default uuidv7() not null,
  shape geometry(MultiPolygon,4326) not null,
  reason text not null,
  constraint restricted_zone_reason_ck check (reason in ('military', 'border', 'airport', 'state', 'private', 'heritage')),
  action text not null,
  constraint restricted_zone_action_ck check (action in ('exclude', 'blur', 'low_detail', 'delay')),
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.grid_cell (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  code text not null,
  shape geometry(MultiPolygon,4326) not null,
  priority smallint not null,
  crowd_risk smallint,
  state text not null,
  constraint grid_cell_state_ck check (state in ('todo', 'assigned', 'captured', 'redo', 'done')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (project_id, code)
);
create table capture.device (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint device_kind_ck check (kind in ('drone', 'camera', 'phone', 'laser_scanner', 'car_rig', 'panorama')),
  model text not null,
  serial text,
  registration_mark text,
  calibration jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.session (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  cell_id uuid,
  device_id uuid not null,
  permit_id uuid,
  operator_id uuid,
  started_at timestamptz not null,
  finished_at timestamptz,
  weather text,
  track geometry(LineStringZ,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.frame (
  id uuid default uuidv7() not null,
  session_id uuid not null,
  seq integer not null,
  media_id uuid not null,
  position geometry(PointZ,4326),
  orientation real[],
  constraint frame_orientation_ck check (cardinality(orientation) = 4),
  taken_at timestamptz not null,
  review text default 'pending' not null,
  constraint frame_review_ck check (review in ('pending', 'cleared', 'masked', 'rejected')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (session_id, seq)
);
create table capture.control_point (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  code text not null,
  position geometry(PointZ,4326) not null,
  accuracy_mm numeric(7,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (project_id, code)
);
create table capture.photo_reference (
  id uuid default uuidv7() not null,
  media_id uuid not null,
  feature_id uuid not null,
  shows text not null,
  seen_at date,
  confidence real not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.detection (
  id uuid default uuidv7() not null,
  frame_id uuid not null,
  class_code text not null,
  outline jsonb not null,
  score real not null,
  model_version text not null,
  feature_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.anonymisation_run (
  id uuid default uuidv7() not null,
  session_id uuid not null,
  model_version text not null,
  faces_masked integer default 0 not null,
  plates_masked integer default 0 not null,
  checked_by uuid,
  passed boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.commission_review (
  id uuid default uuidv7() not null,
  session_id uuid not null,
  submitted_at timestamptz not null,
  verdict text not null,
  constraint commission_review_verdict_ck check (verdict in ('pending', 'approved', 'cut', 'refused')),
  cut_area geometry(MultiPolygon,4326),
  decided_at timestamptz,
  number text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.reconstruction (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  method text not null,
  constraint reconstruction_method_ck check (method in ('photogrammetry', 'laser', 'splat', 'mixed')),
  software text not null,
  parameters jsonb default '{}' not null,
  output_version_id uuid,
  error_mm numeric(8,2),
  scale_checked boolean default false not null,
  state text not null,
  constraint reconstruction_state_ck check (state in ('queued', 'running', 'succeeded', 'failed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table capture.reconstruction_input (
  reconstruction_id uuid not null,
  session_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (reconstruction_id, session_id)
);
create table capture.visual_check (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  photo_reference_id uuid not null,
  render_media_id uuid not null,
  release_id uuid,
  checker text not null,
  constraint visual_check_checker_ck check (checker in ('ai', 'human')),
  floors_match boolean,
  windows_match boolean,
  colour_match boolean,
  roof_match boolean,
  score real not null,
  findings text,
  fixed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.node (
  id uuid not null,
  location geometry(PointZ,4326) not null,
  degree smallint default 0 not null,
  junction_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.segment (
  id uuid not null,
  from_node_id uuid not null,
  to_node_id uuid not null,
  street_id uuid,
  path geometry(LineStringZ,4326) not null,
  class text not null,
  constraint segment_class_ck check (class in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified', 'track', 'pedestrian', 'footway', 'cycleway', 'steps', 'bridleway')),
  length_m numeric(10,2) not null,
  width_m numeric(5,2),
  lanes_forward smallint,
  lanes_backward smallint,
  lanes_origin text default 'class_default' not null,
  constraint segment_lanes_origin_ck check (lanes_origin in ('tagged', 'class_default', 'measured', 'community')),
  is_oneway boolean default false not null,
  level smallint default 0 not null,
  is_bridge boolean default false not null,
  is_tunnel boolean default false not null,
  is_private boolean default false not null,
  surface_id uuid,
  condition text,
  constraint segment_condition_ck check (condition in ('excellent', 'good', 'fair', 'poor', 'impassable')),
  is_lit boolean,
  structure_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (length_m > 0)
);
create table road.class_default (
  id uuid default uuidv7() not null,
  class text not null,
  in_settlement boolean not null,
  settlement_level text,
  lanes smallint not null,
  lane_width_m numeric(4,2) not null,
  speed_kmh smallint not null,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (class, in_settlement, settlement_level)
);
create table road.lane (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  seq smallint not null,
  direction text not null,
  constraint lane_direction_ck check (direction in ('forward', 'backward', 'both')),
  kind text not null,
  constraint lane_kind_ck check (kind in ('driving', 'bus', 'bicycle', 'parking', 'turn', 'emergency', 'tram', 'sidewalk', 'shoulder')),
  width_m numeric(4,2) not null,
  path geometry(LineStringZ,4326),
  turn_marks text[],
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (segment_id, seq)
);
create table road.lane_boundary (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  left_lane_id uuid,
  right_lane_id uuid,
  kind text not null,
  constraint lane_boundary_kind_ck check (kind in ('solid', 'dashed', 'double_solid', 'curb', 'barrier', 'virtual')),
  colour text,
  path geometry(LineStringZ,4326),
  can_cross boolean not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.lane_connection (
  id uuid default uuidv7() not null,
  from_lane_id uuid not null,
  to_lane_id uuid not null,
  via_junction_id uuid,
  movement text not null,
  constraint lane_connection_movement_ck check (movement in ('straight', 'left', 'right', 'uturn', 'merge', 'split')),
  path geometry(LineStringZ,4326),
  priority smallint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (from_lane_id, to_lane_id)
);
create table road.junction (
  id uuid not null,
  kind text not null,
  constraint junction_kind_ck check (kind in ('priority', 'signals', 'roundabout', 'uncontrolled', 'interchange', 'rail_crossing')),
  shape geometry(MultiPolygon,4326),
  name core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.conflict (
  id uuid default uuidv7() not null,
  junction_id uuid not null,
  connection_a_id uuid not null,
  connection_b_id uuid not null,
  yields text not null,
  constraint conflict_yields_ck check (yields in ('a', 'b', 'both')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (connection_a_id, connection_b_id)
);
create table road.turn_restriction (
  id uuid default uuidv7() not null,
  from_segment_id uuid not null,
  via_node_id uuid not null,
  to_segment_id uuid not null,
  kind text not null,
  constraint turn_restriction_kind_ck check (kind in ('no_left', 'no_right', 'no_straight', 'no_uturn', 'only_left', 'only_right', 'only_straight', 'only_uturn')),
  applies_to text[],
  schedule jsonb,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.speed_limit (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  direction text default 'both' not null,
  constraint speed_limit_direction_ck check (direction in ('forward', 'backward', 'both')),
  kmh smallint not null,
  vehicle_class text,
  basis text not null,
  constraint speed_limit_basis_ck check (basis in ('sign', 'law_default', 'local_decision', 'estimate')),
  schedule jsonb,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (kmh between 5 and 150),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.access_rule (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  mode text not null,
  is_allowed boolean not null,
  max_weight_t numeric(6,2),
  max_height_m numeric(4,2),
  schedule jsonb,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.crossing (
  id uuid not null,
  segment_id uuid not null,
  location geometry(Point,4326) not null,
  kind text not null,
  constraint crossing_kind_ck check (kind in ('zebra', 'signals', 'underpass', 'overpass', 'unmarked')),
  width_m numeric(4,2),
  has_tactile boolean,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.surface_area (
  id uuid not null,
  kind text not null,
  constraint surface_area_kind_ck check (kind in ('carriageway', 'sidewalk', 'square', 'yard', 'parking', 'island', 'shoulder')),
  shape geometry(MultiPolygon,4326) not null,
  material_id uuid,
  segment_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.marking (
  id uuid default uuidv7() not null,
  segment_id uuid,
  kind_id uuid not null,
  shape geometry(Geometry,4326) not null,
  colour text default 'white' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.sign_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  category text not null,
  constraint sign_type_category_ck check (category in ('warning', 'priority', 'prohibitory', 'mandatory', 'informational', 'service', 'plate')),
  face_asset_id uuid,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table road.sign (
  id uuid not null,
  type_id uuid not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  value text,
  segment_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.signal_controller (
  id uuid not null,
  junction_id uuid not null,
  mode text not null,
  constraint signal_controller_mode_ck check (mode in ('fixed', 'actuated', 'adaptive', 'flashing', 'off')),
  is_estimated boolean default true not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.signal_group (
  id uuid default uuidv7() not null,
  controller_id uuid not null,
  code text not null,
  kind text not null,
  constraint signal_group_kind_ck check (kind in ('vehicle', 'pedestrian', 'bicycle', 'tram', 'arrow')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (controller_id, code)
);
create table road.signal_head (
  id uuid default uuidv7() not null,
  signal_group_id uuid not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.signal_group_connection (
  signal_group_id uuid not null,
  connection_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (signal_group_id, connection_id)
);
create table road.signal_plan (
  id uuid default uuidv7() not null,
  controller_id uuid not null,
  code text not null,
  cycle_s smallint not null,
  offset_s smallint default 0 not null,
  schedule jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (controller_id, code)
);
create table road.signal_phase (
  id uuid default uuidv7() not null,
  plan_id uuid not null,
  seq smallint not null,
  duration_s smallint not null,
  states jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (plan_id, seq)
);
create table road.parking (
  id uuid not null,
  kind text not null,
  constraint parking_kind_ck check (kind in ('surface', 'street', 'underground', 'multi_storey', 'private')),
  capacity integer,
  shape geometry(MultiPolygon,4326),
  organisation_id uuid,
  is_paid boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.parking_space (
  id uuid default uuidv7() not null,
  parking_id uuid not null,
  number text,
  shape geometry(MultiPolygon,4326) not null,
  kind text default 'standard' not null,
  constraint parking_space_kind_ck check (kind in ('standard', 'disabled', 'ev', 'truck', 'motorcycle')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.tariff (
  id uuid default uuidv7() not null,
  organisation_id uuid,
  name core.i18n not null,
  rules jsonb not null,
  currency_id uuid not null,
  effective tstzrange not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.toll_gate (
  id uuid not null,
  segment_id uuid not null,
  tariff_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.energy_station (
  id uuid not null,
  branch_id uuid,
  location geometry(PointZ,4326) not null,
  sells text[] not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.energy_connector (
  id uuid default uuidv7() not null,
  station_id uuid not null,
  code text not null,
  kind text not null,
  power_kw numeric(7,2),
  status text default 'unknown' not null,
  constraint energy_connector_status_ck check (status in ('available', 'occupied', 'broken', 'unknown')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (station_id, code)
);
create table road.energy_price (
  id uuid default uuidv7() not null,
  station_id uuid not null,
  energy_kind text not null,
  price_per_unit bigint not null,
  constraint energy_price_price_per_unit_ck check (price_per_unit >= 0),
  unit_id uuid not null,
  seen_at timestamptz not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.enforcement_point (
  id uuid not null,
  kind text not null,
  constraint enforcement_point_kind_ck check (kind in ('speed_camera', 'red_light_camera', 'average_speed', 'radar', 'inspector', 'bus_lane_camera')),
  location geometry(Point,4326) not null,
  heading_deg numeric(5,2),
  segment_id uuid,
  limit_kmh smallint,
  is_real boolean not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.fine_rule (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  units numeric(7,2) not null,
  points numeric(4,2) default 0 not null,
  over_from_kmh smallint,
  over_to_kmh smallint,
  discount_rule jsonb,
  legal_document_id uuid,
  effective tstzrange not null,
  exclude_note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code, effective)
);
create table road.closure (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  reason text not null,
  constraint closure_reason_ck check (reason in ('roadwork', 'event', 'accident', 'weather', 'security', 'other')),
  active tstzrange not null,
  detour jsonb,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.accident (
  id uuid default uuidv7() not null,
  location geometry(Point,4326) not null,
  segment_id uuid,
  happened_at timestamptz not null,
  severity text not null,
  constraint accident_severity_ck check (severity in ('damage', 'injury', 'fatal')),
  vehicles smallint,
  cause_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.rail_segment (
  id uuid not null,
  kind text not null,
  constraint rail_segment_kind_ck check (kind in ('rail', 'high_speed', 'metro', 'tram', 'light_rail', 'industrial')),
  path geometry(LineStringZ,4326) not null,
  gauge_mm smallint,
  is_electrified boolean,
  level smallint default 0 not null,
  max_kmh smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.rail_switch (
  id uuid not null,
  location geometry(Point,4326) not null,
  segment_ids text[],
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.rail_signal (
  id uuid not null,
  location geometry(Point,4326) not null,
  kind text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.operator (
  id uuid default uuidv7() not null,
  organisation_id uuid,
  code text not null,
  name core.i18n not null,
  timezone text default 'Asia/Tashkent' not null,
  website text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table road.line (
  id uuid default uuidv7() not null,
  operator_id uuid not null,
  code text not null,
  name core.i18n not null,
  mode text not null,
  constraint line_mode_ck check (mode in ('bus', 'minibus', 'metro', 'tram', 'rail', 'high_speed_rail', 'air', 'cable_car', 'ferry')),
  colour text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (operator_id, mode, code)
);
create table road.stop_area (
  id uuid not null,
  name core.i18n not null,
  mode text not null,
  interior_id uuid,
  opened_on date,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.stop (
  id uuid not null,
  area_id uuid,
  code text,
  name core.i18n not null,
  location geometry(PointZ,4326) not null,
  platform_height_m numeric(4,2),
  segment_id uuid,
  has_shelter boolean,
  is_accessible boolean,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.stop_entrance (
  id uuid default uuidv7() not null,
  area_id uuid not null,
  location geometry(PointZ,4326) not null,
  name core.i18n,
  heading_deg numeric(5,2),
  is_accessible boolean,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.pattern (
  id uuid default uuidv7() not null,
  line_id uuid not null,
  direction smallint not null,
  headsign core.i18n,
  path geometry(LineStringZ,4326),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.pattern_stop (
  pattern_id uuid not null,
  seq smallint not null,
  stop_id uuid not null,
  distance_m numeric(10,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (pattern_id, seq)
);
create table road.pattern_segment (
  pattern_id uuid not null,
  seq integer not null,
  feature_id uuid not null,
  is_reversed boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (pattern_id, seq)
);
create table road.calendar (
  id uuid default uuidv7() not null,
  code text not null,
  weekdays integer[] not null,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table road.calendar_exception (
  calendar_id uuid not null,
  day date not null,
  is_running boolean not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (calendar_id, day)
);
create table road.trip (
  id uuid default uuidv7() not null,
  pattern_id uuid not null,
  calendar_id uuid not null,
  code text,
  headway_s integer,
  starts_at interval,
  ends_at interval,
  is_estimated boolean default true not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.stop_time (
  trip_id uuid not null,
  seq smallint not null,
  arrival interval not null,
  departure interval not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (trip_id, seq),
  check (departure >= arrival)
);
create table road.fare (
  id uuid default uuidv7() not null,
  operator_id uuid not null,
  name core.i18n not null,
  price bigint not null,
  constraint fare_price_ck check (price >= 0),
  rules jsonb default '{}' not null,
  effective tstzrange not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.vehicle_position (
  line_id uuid,
  trip_id uuid,
  vehicle_code text not null,
  location geometry(Point,4326) not null,
  heading_deg numeric(5,2),
  speed_kmh numeric(5,1),
  occupancy text,
  seen_at timestamptz not null,
  primary key (vehicle_code, seen_at)
) partition by range (seen_at);
create table road.vehicle_position_default partition of road.vehicle_position default;
create table road.service_alert (
  id uuid default uuidv7() not null,
  line_id uuid,
  stop_id uuid,
  title core.i18n not null,
  body core.i18n,
  active tstzrange not null,
  severity text not null,
  constraint service_alert_severity_ck check (severity in ('info', 'warning', 'severe')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.airport (
  id uuid not null,
  iata text,
  icao text,
  name core.i18n not null,
  stop_area_id uuid,
  elevation_m numeric(7,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (iata),
  unique (icao)
);
create table road.airport_area (
  id uuid default uuidv7() not null,
  airport_id uuid not null,
  kind text not null,
  constraint airport_area_kind_ck check (kind in ('runway', 'taxiway', 'apron', 'terminal', 'helipad')),
  code text not null,
  shape geometry(MultiPolygon,4326) not null,
  length_m numeric(8,2),
  surface_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (airport_id, kind, code)
);
create table road.airport_gate (
  id uuid default uuidv7() not null,
  airport_id uuid not null,
  code text not null,
  kind text not null,
  constraint airport_gate_kind_ck check (kind in ('gate', 'stand')),
  location geometry(Point,4326) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (airport_id, kind, code)
);
create table road.cableway (
  id uuid not null,
  kind text not null,
  constraint cableway_kind_ck check (kind in ('gondola', 'chairlift', 'ferry', 'funicular')),
  path geometry(LineStringZ,4326) not null,
  line_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.shared_vehicle_station (
  id uuid not null,
  operator_id uuid,
  location geometry(Point,4326) not null,
  capacity smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.traffic_count (
  segment_id uuid not null,
  direction text not null,
  constraint traffic_count_direction_ck check (direction in ('forward', 'backward', 'both')),
  period_start timestamptz not null,
  period_s integer not null,
  vehicle_class text default 'all' not null,
  flow integer not null,
  mean_kmh numeric(5,1),
  occupancy real,
  origin text not null,
  constraint traffic_count_origin_ck check (origin in ('sensor', 'simulation', 'estimate')),
  primary key (segment_id, direction, vehicle_class, period_start)
) partition by range (period_start);
create table road.traffic_count_default partition of road.traffic_count default;
create table road.od_flow (
  id uuid default uuidv7() not null,
  from_unit_id uuid not null,
  to_unit_id uuid not null,
  day_type text not null,
  constraint od_flow_day_type_ck check (day_type in ('weekday', 'weekend', 'holiday')),
  hour smallint not null,
  mode text not null,
  trips numeric(12,2) not null,
  data_source_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (from_unit_id, to_unit_id, day_type, hour, mode),
  check (hour between 0 and 23)
);
create table twin.thing (
  id uuid default uuidv7() not null,
  feature_id uuid,
  organisation_id uuid,
  name core.i18n not null,
  kind text not null,
  properties jsonb default '{}' not null,
  gateway_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.gateway (
  id uuid default uuidv7() not null,
  code text not null,
  location geometry(Point,4326) not null,
  network text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table twin.thing_location (
  id uuid default uuidv7() not null,
  thing_id uuid not null,
  location geometry(PointZ,4326) not null,
  period tstzrange not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.sensor (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  manufacturer text,
  accuracy text,
  calibration jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table twin.observed_property (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  definition_uri text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table twin.datastream (
  id uuid default uuidv7() not null,
  thing_id uuid not null,
  sensor_id uuid not null,
  property_id uuid not null,
  unit_id uuid not null,
  name core.i18n not null,
  interval_s integer,
  visibility text default 'restricted' not null,
  constraint datastream_visibility_ck check (visibility in ('public', 'partner', 'restricted')),
  is_simulated boolean default false not null,
  last_value double precision,
  last_seen_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (thing_id, sensor_id, property_id)
);
create table twin.observation (
  datastream_id uuid not null,
  observed_at timestamptz not null,
  value double precision not null,
  quality text default 'good' not null,
  constraint observation_quality_ck check (quality in ('good', 'suspect', 'bad', 'estimated')),
  parameters jsonb,
  primary key (datastream_id, observed_at)
) partition by range (observed_at);
create table twin.observation_default partition of twin.observation default;
create table twin.observation_hour (
  datastream_id uuid not null,
  hour timestamptz not null,
  samples integer not null,
  mean double precision not null,
  minimum double precision not null,
  maximum double precision not null,
  primary key (datastream_id, hour)
);
create table twin.weather (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  at timestamptz not null,
  code smallint not null,
  temperature_c numeric(4,1) not null,
  humidity real,
  wind_ms numeric(5,2),
  wind_deg smallint,
  cloud real,
  precipitation_mm numeric(6,2),
  visibility_m integer,
  is_forecast boolean not null,
  data_source_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (admin_unit_id, at, is_forecast, data_source_id)
);
create table twin.weather_alert (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  kind text not null,
  severity text not null,
  constraint weather_alert_severity_ck check (severity in ('yellow', 'orange', 'red')),
  title core.i18n not null,
  active tstzrange not null,
  data_source_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.alert (
  id uuid default uuidv7() not null,
  datastream_id uuid,
  feature_id uuid,
  rule_id uuid,
  severity text not null,
  constraint alert_severity_ck check (severity in ('info', 'warning', 'critical')),
  message core.i18n not null,
  raised_at timestamptz not null,
  acknowledged_by uuid,
  closed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.alert_rule (
  id uuid default uuidv7() not null,
  datastream_id uuid not null,
  name core.i18n not null,
  condition jsonb not null,
  severity text not null,
  constraint alert_rule_severity_ck check (severity in ('info', 'warning', 'critical')),
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.hazard_zone (
  id uuid default uuidv7() not null,
  hazard text not null,
  constraint hazard_zone_hazard_ck check (hazard in ('earthquake', 'flood', 'mudflow', 'landslide', 'fire', 'subsidence')),
  level smallint not null,
  shape geometry(MultiPolygon,4326) not null,
  return_period_years integer,
  model_version text not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table twin.utility_network (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint utility_network_kind_ck check (kind in ('water', 'sewer', 'gas', 'heat', 'power', 'telecom', 'irrigation')),
  name core.i18n not null,
  owner_id uuid,
  visibility text default 'restricted' not null,
  constraint utility_network_visibility_ck check (visibility in ('public', 'partner', 'restricted')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.utility_node (
  id uuid not null,
  network_id uuid not null,
  kind_id uuid not null,
  location geometry(PointZ,4326) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.utility_segment (
  id uuid not null,
  network_id uuid not null,
  from_node_id uuid,
  to_node_id uuid,
  path geometry(LineStringZ,4326) not null,
  diameter_mm integer,
  material text,
  installed_year smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.project (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  admin_unit_id uuid not null,
  owner_id uuid,
  state text not null,
  constraint project_state_ck check (state in ('idea', 'draft', 'public_review', 'approved', 'building', 'done', 'cancelled')),
  shape geometry(MultiPolygon,4326),
  starts_on date,
  ends_on date,
  is_public boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.project_member (
  project_id uuid not null,
  account_id uuid not null,
  right_level text not null,
  constraint project_member_right_level_ck check (right_level in ('view', 'comment', 'edit', 'approve')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (project_id, account_id)
);
create table twin.variant (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  code text not null,
  name core.i18n not null,
  is_preferred boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (project_id, code)
);
create table twin.variant_object (
  id uuid default uuidv7() not null,
  variant_id uuid not null,
  replaces_feature_id uuid,
  kind text not null,
  shape geometry(GeometryZ,4326) not null,
  height_m numeric(7,2),
  asset_version_id uuid,
  properties jsonb default '{}' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.project_document (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  title core.i18n not null,
  file_id uuid not null,
  is_public boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.project_comment (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  variant_id uuid,
  account_id uuid not null,
  body text not null,
  location geometry(Point,4326),
  stance text not null,
  constraint project_comment_stance_ck check (stance in ('support', 'oppose', 'question', 'idea')),
  state text default 'visible' not null,
  constraint project_comment_state_ck check (state in ('visible', 'hidden', 'answered')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.scenario (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint scenario_kind_ck check (kind in ('traffic', 'flood', 'earthquake', 'evacuation', 'shadow', 'noise', 'air')),
  name core.i18n not null,
  admin_unit_id uuid not null,
  variant_id uuid,
  parameters jsonb not null,
  created_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.scenario_run (
  id uuid default uuidv7() not null,
  scenario_id uuid not null,
  engine text not null,
  engine_version text not null,
  state text not null,
  constraint scenario_run_state_ck check (state in ('queued', 'running', 'succeeded', 'failed')),
  started_at timestamptz,
  finished_at timestamptz,
  result_file_id uuid,
  summary jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.scenario_result (
  id uuid default uuidv7() not null,
  run_id uuid not null,
  feature_id uuid not null,
  metric text not null,
  value double precision not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (run_id, feature_id, metric)
);
create table twin.citizen_report (
  id uuid default uuidv7() not null,
  account_id uuid,
  category_id uuid not null,
  feature_id uuid,
  admin_unit_id uuid not null,
  location geometry(Point,4326) not null,
  body text not null,
  state text default 'received' not null,
  constraint citizen_report_state_ck check (state in ('received', 'routed', 'in_progress', 'resolved', 'rejected')),
  assigned_org_id uuid,
  due_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.citizen_report_event (
  id uuid default uuidv7() not null,
  report_id uuid not null,
  state text not null,
  note text,
  media_id uuid,
  actor_id uuid,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table twin.maintenance_work (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  organisation_id uuid,
  title core.i18n not null,
  period tstzrange not null,
  cost bigint,
  constraint maintenance_work_cost_ck check (cost >= 0),
  report_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.camera (
  id uuid not null,
  thing_id uuid,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2),
  fov_deg numeric(5,2),
  stream_url text,
  consent_basis text not null,
  visibility text default 'restricted' not null,
  constraint camera_visibility_ck check (visibility in ('public', 'partner', 'restricted')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.indicator (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  unit_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table twin.indicator_value (
  id uuid default uuidv7() not null,
  indicator_id uuid not null,
  admin_unit_id uuid not null,
  period_start date not null,
  period_kind text not null,
  constraint indicator_value_period_kind_ck check (period_kind in ('month', 'quarter', 'year')),
  value double precision not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (indicator_id, admin_unit_id, period_start, period_kind)
);
create table twin.view_point (
  id uuid default uuidv7() not null,
  owner_id uuid,
  project_id uuid,
  title core.i18n not null,
  camera geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  pitch_deg numeric(5,2) not null,
  layers jsonb default '[]' not null,
  at timestamptz,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table twin.layer_style (
  id uuid default uuidv7() not null,
  layer_id uuid not null,
  code text not null,
  name core.i18n not null,
  rules jsonb not null,
  is_default boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (layer_id, code)
);
create table hrt.period (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  parent_id uuid,
  year_from integer,
  year_to integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table hrt.heritage_object (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  title core.i18n not null,
  kind text not null,
  constraint heritage_object_kind_ck check (kind in ('archaeology', 'architecture', 'monumental_art', 'memorial', 'site', 'cultural_landscape')),
  main_period_id uuid,
  description core.i18n,
  is_open boolean,
  protection_level text not null,
  constraint heritage_object_protection_level_ck check (protection_level in ('world', 'national', 'local', 'none')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id)
);
create table hrt.register_entry (
  id uuid default uuidv7() not null,
  heritage_object_id uuid,
  admin_unit_id uuid not null,
  category text not null,
  entry_no text not null,
  title text not null,
  dating text,
  address_text text not null,
  property_right text,
  geocode_state text default 'none' not null,
  constraint register_entry_geocode_state_ck check (geocode_state in ('none', 'approximate', 'exact', 'not_found')),
  geocoded_point geometry(Point,4326),
  legal_document_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (admin_unit_id, category, entry_no)
);
create table hrt.world_heritage (
  id uuid default uuidv7() not null,
  unesco_id integer not null,
  title core.i18n not null,
  inscribed_year smallint not null,
  criteria text,
  kind text not null,
  constraint world_heritage_kind_ck check (kind in ('cultural', 'natural', 'mixed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (unesco_id)
);
create table hrt.world_heritage_component (
  id uuid default uuidv7() not null,
  site_id uuid not null,
  heritage_object_id uuid,
  code text not null,
  title core.i18n not null,
  location geometry(Point,4326) not null,
  area_ha numeric(12,3),
  buffer_ha numeric(12,3),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (site_id, code)
);
create table hrt.phase (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  period_id uuid,
  kind text not null,
  constraint phase_kind_ck check (kind in ('construction', 'extension', 'repair', 'destruction', 'relocation', 'discovery')),
  year_from integer,
  year_to integer,
  dating_certainty text not null,
  constraint phase_dating_certainty_ck check (dating_certainty in ('exact', 'approximate', 'disputed')),
  description core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.person (
  id uuid default uuidv7() not null,
  name core.i18n not null,
  born_year integer,
  died_year integer,
  biography core.i18n,
  wikidata_id text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.person_role (
  heritage_object_id uuid not null,
  person_id uuid not null,
  role text not null,
  constraint person_role_role_ck check (role in ('patron', 'architect', 'craftsman', 'calligrapher', 'buried', 'restorer', 'scholar')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (heritage_object_id, person_id, role)
);
create table hrt.inscription (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  surface_id uuid,
  original text not null,
  script text not null,
  translation core.i18n,
  media_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.protection_zone (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  kind text not null,
  constraint protection_zone_kind_ck check (kind in ('core', 'buffer', 'landscape', 'regulated')),
  shape geometry(MultiPolygon,4326) not null,
  rules core.i18n,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.condition_survey (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  surveyed_on date not null,
  condition text not null,
  constraint condition_survey_condition_ck check (condition in ('good', 'fair', 'poor', 'critical', 'lost')),
  threats jsonb,
  surveyor_id uuid,
  report_file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.conservation_work (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  title core.i18n not null,
  started_on date,
  finished_on date,
  organisation_id uuid,
  budget bigint,
  constraint conservation_work_budget_ck check (budget >= 0),
  description core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.source_document (
  id uuid default uuidv7() not null,
  title text not null,
  author text,
  year integer,
  kind text not null,
  constraint source_document_kind_ck check (kind in ('book', 'article', 'map', 'photo', 'drawing', 'archive', 'web')),
  url text,
  media_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.heritage_source (
  heritage_object_id uuid not null,
  document_id uuid not null,
  page text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (heritage_object_id, document_id)
);
create table hrt.model (
  id uuid default uuidv7() not null,
  heritage_object_id uuid not null,
  version_id uuid not null,
  nature text not null,
  constraint model_nature_ck check (nature in ('measured', 'reconstructed', 'mixed')),
  period_id uuid,
  accuracy_mm numeric(8,2),
  reconstruction_id uuid,
  is_default boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.hypothesis (
  id uuid default uuidv7() not null,
  model_id uuid not null,
  title core.i18n not null,
  reasoning core.i18n not null,
  certainty real not null,
  author_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table hrt.hypothesis_evidence (
  hypothesis_id uuid not null,
  document_id uuid not null,
  note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (hypothesis_id, document_id)
);
create table hrt.annotation (
  id uuid default uuidv7() not null,
  model_id uuid not null,
  local_position real[] not null,
  constraint annotation_local_position_ck check (cardinality(local_position) = 3),
  title core.i18n not null,
  body core.i18n not null,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.attraction (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  title core.i18n not null,
  summary core.i18n not null,
  category_id uuid not null,
  heritage_object_id uuid,
  branch_id uuid,
  typical_minutes integer,
  best_time core.i18n,
  rating numeric(3,2),
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (feature_id)
);
create table tour.attraction_tip (
  id uuid default uuidv7() not null,
  attraction_id uuid not null,
  kind text not null,
  constraint attraction_tip_kind_ck check (kind in ('dress', 'photo', 'accessibility', 'safety', 'food', 'transport')),
  body core.i18n not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.guide (
  id uuid default uuidv7() not null,
  account_id uuid,
  character_id uuid,
  name core.i18n not null,
  languages text[] not null,
  licence_number text,
  is_ai boolean not null,
  bio core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(account_id, character_id) >= 1)
);
create table tour.tour (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  summary core.i18n not null,
  mode text not null,
  constraint tour_mode_ck check (mode in ('virtual', 'real', 'both')),
  organisation_id uuid,
  guide_id uuid,
  duration_min integer not null,
  distance_m integer,
  price bigint,
  constraint tour_price_ck check (price >= 0),
  difficulty text,
  constraint tour_difficulty_ck check (difficulty in ('easy', 'medium', 'hard')),
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.tour_stop (
  id uuid default uuidv7() not null,
  tour_id uuid not null,
  seq smallint not null,
  attraction_id uuid,
  view_point_id uuid,
  title core.i18n not null,
  narration core.i18n,
  minutes smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (tour_id, seq)
);
create table tour.tour_run (
  id uuid default uuidv7() not null,
  tour_id uuid not null,
  account_id uuid not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  last_stop smallint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.tour_group (
  id uuid default uuidv7() not null,
  tour_id uuid not null,
  guide_id uuid,
  starts_at timestamptz not null,
  capacity smallint not null,
  room_id uuid,
  state text not null,
  constraint tour_group_state_ck check (state in ('open', 'full', 'running', 'done', 'cancelled')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.audio_guide (
  id uuid default uuidv7() not null,
  attraction_id uuid not null,
  language_id uuid not null,
  title text not null,
  version integer default 1 not null,
  is_synthetic boolean not null,
  is_reviewed boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (attraction_id, language_id, version)
);
create table tour.audio_segment (
  id uuid default uuidv7() not null,
  audio_guide_id uuid not null,
  seq smallint not null,
  transcript text not null,
  file_id uuid,
  trigger_area geometry(MultiPolygon,4326),
  duration_s integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (audio_guide_id, seq)
);
create table tour.panorama (
  id uuid default uuidv7() not null,
  media_id uuid not null,
  feature_id uuid,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  taken_at timestamptz not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.panorama_link (
  from_id uuid not null,
  to_id uuid not null,
  bearing_deg numeric(5,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (from_id, to_id)
);
create table tour.ticket_type (
  id uuid default uuidv7() not null,
  attraction_id uuid not null,
  sku_id uuid,
  name core.i18n not null,
  audience text not null,
  constraint ticket_type_audience_ck check (audience in ('local', 'foreign', 'child', 'student', 'group', 'all')),
  price bigint not null,
  constraint ticket_type_price_ck check (price >= 0),
  effective tstzrange not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.ticket (
  id uuid default uuidv7() not null,
  ticket_type_id uuid not null,
  order_item_id uuid,
  account_id uuid,
  code text not null,
  valid_on date,
  state text default 'issued' not null,
  constraint ticket_state_ck check (state in ('issued', 'used', 'refunded', 'expired')),
  used_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table tour.event (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  summary core.i18n,
  feature_id uuid,
  organisation_id uuid,
  period tstzrange not null,
  is_virtual boolean default false not null,
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.itinerary (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  title text not null,
  starts_on date,
  days smallint not null,
  visibility text default 'private' not null,
  constraint itinerary_visibility_ck check (visibility in ('private', 'link', 'public')),
  made_by_ai boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table tour.itinerary_item (
  id uuid default uuidv7() not null,
  itinerary_id uuid not null,
  day_no smallint not null,
  seq smallint not null,
  attraction_id uuid,
  branch_id uuid,
  event_id uuid,
  note text,
  starts_at time,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (itinerary_id, day_no, seq)
);
create table tour.favourite (
  account_id uuid not null,
  feature_id uuid not null,
  created_at timestamptz default now() not null,
  primary key (account_id, feature_id)
);
create table tour.postcard (
  id uuid default uuidv7() not null,
  attraction_id uuid not null,
  account_id uuid not null,
  media_id uuid not null,
  score smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (attraction_id, account_id)
);
create table biz.organisation (
  id uuid default uuidv7() not null,
  name core.i18n not null,
  legal_name text,
  stir text,
  kind text not null,
  constraint organisation_kind_ck check (kind in ('company', 'sole_trader', 'state', 'ngo', 'museum', 'school', 'other')),
  website text,
  logo_media_id uuid,
  state text default 'open_data' not null,
  constraint organisation_state_ck check (state in ('open_data', 'contacted', 'verified', 'suspended')),
  verified_at timestamptz,
  parent_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (stir),
  check (stir is null or stir ~ '^[0-9]{9}$'),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table biz.member (
  organisation_id uuid not null,
  account_id uuid not null,
  role text not null,
  constraint member_role_ck check (role in ('owner', 'manager', 'editor', 'cashier', 'viewer')),
  state text default 'invited' not null,
  constraint member_state_ck check (state in ('invited', 'active', 'removed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (organisation_id, account_id)
);
create table biz.category (
  id uuid default uuidv7() not null,
  parent_id uuid,
  code text not null,
  name core.i18n not null,
  icon_asset_id uuid,
  osm_tags text[],
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table biz.branch (
  id uuid default uuidv7() not null,
  organisation_id uuid not null,
  feature_id uuid,
  address_id uuid,
  category_id uuid not null,
  name core.i18n not null,
  description core.i18n,
  price_level smallint,
  rating numeric(3,2),
  state text default 'active' not null,
  constraint branch_state_ck check (state in ('active', 'temporarily_closed', 'closed')),
  is_showcase boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.branch_category (
  branch_id uuid not null,
  category_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (branch_id, category_id)
);
create table biz.contact (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  kind text not null,
  constraint contact_kind_ck check (kind in ('phone', 'telegram', 'instagram', 'facebook', 'website', 'email')),
  value text not null,
  is_primary boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.opening_period (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  weekday smallint not null,
  opens time not null,
  closes time not null,
  is_overnight boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (weekday between 1 and 7)
);
create table biz.special_day (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  day date not null,
  is_closed boolean not null,
  opens time,
  closes time,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (branch_id, day)
);
create table biz.service_area (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  shape geometry(MultiPolygon,4326) not null,
  fee bigint,
  constraint service_area_fee_ck check (fee >= 0),
  minimum_order bigint,
  constraint service_area_minimum_order_ck check (minimum_order >= 0),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.attribute (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  attribute_id uuid not null,
  value text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (branch_id, attribute_id)
);
create table biz.claim (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  account_id uuid not null,
  method text not null,
  constraint claim_method_ck check (method in ('oneid', 'stir_document', 'phone_call', 'contract')),
  state text default 'submitted' not null,
  constraint claim_state_ck check (state in ('submitted', 'approved', 'rejected')),
  evidence_file_id uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.product (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  category_id uuid,
  name core.i18n not null,
  description core.i18n,
  kind text not null,
  constraint product_kind_ck check (kind in ('goods', 'food', 'service', 'rental')),
  price bigint not null,
  constraint product_price_ck check (price >= 0),
  mxik_code text,
  package_code text,
  barcode text,
  vat_percent numeric(4,2),
  media_id uuid,
  asset_id uuid,
  is_available boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.product_category (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  parent_id uuid,
  name core.i18n not null,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.mxik_code (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  parent_code text,
  package_codes jsonb,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table biz.offer (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  title core.i18n not null,
  percent numeric(5,2),
  amount bigint,
  constraint offer_amount_ck check (amount >= 0),
  active tstzrange not null,
  conditions core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.showcase_request (
  id uuid default uuidv7() not null,
  organisation_id uuid,
  branch_id uuid,
  contact_name text not null,
  contact_phone text not null,
  wishes text,
  state text default 'new' not null,
  constraint showcase_request_state_ck check (state in ('new', 'contacted', 'quoted', 'won', 'lost')),
  manager_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.showcase_contract (
  id uuid default uuidv7() not null,
  request_id uuid not null,
  organisation_id uuid not null,
  number text not null,
  tier_id uuid not null,
  price bigint not null,
  constraint showcase_contract_price_ck check (price >= 0),
  signed_on date,
  file_id uuid,
  state text not null,
  constraint showcase_contract_state_ck check (state in ('draft', 'signed', 'active', 'completed', 'terminated')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (number)
);
create table biz.showcase_project (
  id uuid default uuidv7() not null,
  contract_id uuid not null,
  branch_id uuid not null,
  capture_project_id uuid,
  scope jsonb not null,
  state text not null,
  constraint showcase_project_state_ck check (state in ('planning', 'capturing', 'modelling', 'review', 'live', 'archived')),
  lead_id uuid,
  due_on date,
  live_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.showcase_task (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  title text not null,
  kind text not null,
  constraint showcase_task_kind_ck check (kind in ('photo', 'exterior', 'interior', 'furniture', 'menu', 'character', 'event', 'test')),
  assignee_id uuid,
  state text default 'todo' not null,
  constraint showcase_task_state_ck check (state in ('todo', 'doing', 'review', 'done')),
  asset_version_id uuid,
  due_on date,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.showcase_review (
  id uuid default uuidv7() not null,
  project_id uuid not null,
  round smallint not null,
  verdict text not null,
  constraint showcase_review_verdict_ck check (verdict in ('changes', 'accepted')),
  comment text,
  reviewer_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (project_id, round)
);
create table biz.showcase_feature (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  kind text not null,
  constraint showcase_feature_kind_ck check (kind in ('order', 'booking', 'quest', 'coupon_drop', 'npc_seller', 'mini_game', 'live_event')),
  title core.i18n not null,
  settings jsonb default '{}' not null,
  mission_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.ad_campaign (
  id uuid default uuidv7() not null,
  organisation_id uuid not null,
  title text not null,
  goal text not null,
  constraint ad_campaign_goal_ck check (goal in ('awareness', 'visits', 'orders', 'launch')),
  budget bigint not null,
  constraint ad_campaign_budget_ck check (budget >= 0),
  daily_budget bigint,
  constraint ad_campaign_daily_budget_ck check (daily_budget >= 0),
  active tstzrange not null,
  audience jsonb default '{}' not null,
  age_mode text default 'all' not null,
  constraint ad_campaign_age_mode_ck check (age_mode in ('all', 'teen', 'adult')),
  state text default 'draft' not null,
  constraint ad_campaign_state_ck check (state in ('draft', 'review', 'running', 'paused', 'done', 'rejected')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.ad_creative (
  id uuid default uuidv7() not null,
  campaign_id uuid not null,
  kind text not null,
  constraint ad_creative_kind_ck check (kind in ('billboard', 'screen', 'audio', 'vehicle_wrap', 'product', 'quest')),
  title core.i18n not null,
  media_id uuid,
  asset_id uuid,
  target_url text,
  review_state text default 'pending' not null,
  constraint ad_creative_review_state_ck check (review_state in ('pending', 'approved', 'rejected')),
  review_note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.ad_slot (
  id uuid default uuidv7() not null,
  feature_id uuid,
  position geometry(PointZ,4326) not null,
  heading_deg numeric(5,2),
  kind text not null,
  constraint ad_slot_kind_ck check (kind in ('billboard', 'led_screen', 'poster', 'shop_front', 'vehicle', 'radio')),
  width_m numeric(6,2),
  height_m numeric(6,2),
  floor_price bigint,
  constraint ad_slot_floor_price_ck check (floor_price >= 0),
  is_active boolean default true not null,
  passport_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.outdoor_ad_passport (
  id uuid default uuidv7() not null,
  number text not null,
  location geometry(Point,4326) not null,
  valid tstzrange not null,
  owner_id uuid,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (number)
);
create table biz.ad_rule (
  id uuid default uuidv7() not null,
  feature_class text,
  zone_shape geometry(MultiPolygon,4326),
  category_id uuid,
  is_forbidden boolean default true not null,
  reason core.i18n not null,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.ad_booking (
  id uuid default uuidv7() not null,
  slot_id uuid not null,
  creative_id uuid not null,
  period tstzrange not null,
  price bigint not null,
  constraint ad_booking_price_ck check (price >= 0),
  share_percent smallint default 100 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (share_percent between 1 and 100)
);
create table biz.ad_event (
  booking_id uuid not null,
  seen_at timestamptz not null,
  viewer_hash text not null,
  kind text not null,
  constraint ad_event_kind_ck check (kind in ('view', 'click', 'visit', 'order')),
  duration_ms integer,
  distance_m numeric(7,2),
  primary key (booking_id, viewer_hash, kind, seen_at)
) partition by range (seen_at);
create table biz.ad_event_default partition of biz.ad_event default;
create table biz.ad_report_day (
  booking_id uuid not null,
  day date not null,
  views integer default 0 not null,
  clicks integer default 0 not null,
  visits integer default 0 not null,
  spend bigint default 0 not null,
  constraint ad_report_day_spend_ck check (spend >= 0),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (booking_id, day)
);
create table biz.resource (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  name core.i18n not null,
  kind text not null,
  constraint resource_kind_ck check (kind in ('table', 'room', 'seat', 'staff', 'equipment', 'vehicle')),
  capacity smallint default 1 not null,
  room_id uuid,
  slot_minutes smallint default 60 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.booking (
  id uuid default uuidv7() not null,
  resource_id uuid not null,
  account_id uuid not null,
  period tstzrange not null,
  people smallint default 1 not null,
  state text default 'pending' not null,
  constraint booking_state_ck check (state in ('pending', 'confirmed', 'cancelled', 'done', 'no_show')),
  order_id uuid,
  note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.customer_order (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  account_id uuid not null,
  purchase_id uuid,
  kind text not null,
  constraint customer_order_kind_ck check (kind in ('pickup', 'delivery', 'on_site')),
  state text default 'new' not null,
  constraint customer_order_state_ck check (state in ('new', 'accepted', 'preparing', 'ready', 'delivering', 'done', 'cancelled')),
  total bigint not null,
  constraint customer_order_total_ck check (total >= 0),
  address_id uuid,
  note text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.customer_order_item (
  id uuid default uuidv7() not null,
  customer_order_id uuid not null,
  product_id uuid not null,
  quantity numeric(10,3) not null,
  unit_price bigint not null,
  constraint customer_order_item_unit_price_ck check (unit_price >= 0),
  options jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (quantity > 0)
);
create table biz.delivery (
  id uuid default uuidv7() not null,
  customer_order_id uuid not null,
  courier_id uuid,
  state text not null,
  constraint delivery_state_ck check (state in ('waiting', 'assigned', 'picked_up', 'delivered', 'failed')),
  fee bigint not null,
  constraint delivery_fee_ck check (fee >= 0),
  distance_m integer,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (customer_order_id)
);
create table biz.review (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  branch_id uuid,
  attraction_id uuid,
  tour_id uuid,
  stars smallint not null,
  body text,
  state text default 'visible' not null,
  constraint review_state_ck check (state in ('visible', 'hidden', 'removed')),
  is_verified_visit boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (stars between 1 and 5),
  check (num_nonnulls(branch_id, attraction_id, tour_id) = 1)
);
create table biz.review_reply (
  id uuid default uuidv7() not null,
  review_id uuid not null,
  account_id uuid not null,
  body text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (review_id)
);
create table biz.estate_listing (
  id uuid default uuidv7() not null,
  organisation_id uuid,
  account_id uuid,
  building_id uuid not null,
  unit_id uuid,
  deal text not null,
  constraint estate_listing_deal_ck check (deal in ('sale', 'rent', 'daily_rent')),
  price bigint not null,
  constraint estate_listing_price_ck check (price >= 0),
  currency_id uuid not null,
  title core.i18n not null,
  description core.i18n,
  state text default 'draft' not null,
  constraint estate_listing_state_ck check (state in ('draft', 'active', 'reserved', 'closed')),
  published_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(organisation_id, account_id) = 1)
);
create table biz.estate_listing_media (
  id uuid default uuidv7() not null,
  listing_id uuid not null,
  media_id uuid,
  interior_id uuid,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.api_client (
  id uuid default uuidv7() not null,
  organisation_id uuid not null,
  name text not null,
  client_code text not null,
  scopes text[] not null,
  state text default 'test' not null,
  constraint api_client_state_ck check (state in ('test', 'live', 'suspended')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (client_code)
);
create table biz.api_key (
  id uuid default uuidv7() not null,
  client_id uuid not null,
  prefix text not null,
  secret_hash text not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (prefix)
);
create table biz.api_usage_day (
  client_id uuid not null,
  day date not null,
  endpoint text not null,
  calls bigint default 0 not null,
  errors bigint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (client_id, day, endpoint)
);
create table biz.webhook (
  id uuid default uuidv7() not null,
  client_id uuid not null,
  url text not null,
  events text[] not null,
  secret_hash text not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.webhook_delivery (
  id uuid default uuidv7() not null,
  webhook_id uuid not null,
  event_kind text not null,
  payload jsonb not null,
  attempt smallint default 1 not null,
  response_status integer,
  delivered_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.provider (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  amount_unit text not null,
  constraint provider_amount_unit_ck check (amount_unit in ('tiyin', 'som')),
  capabilities text[] not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pay.sku (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint sku_kind_ck check (kind in ('game_item', 'loot_box', 'subscription', 'ticket', 'showcase', 'advert', 'api_plan', 'booking', 'goods')),
  item_id uuid,
  loot_box_id uuid,
  plan_id uuid,
  age_mode text default 'all' not null,
  constraint sku_age_mode_ck check (age_mode in ('all', 'teen', 'adult')),
  mxik_code_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pay.price (
  id uuid default uuidv7() not null,
  sku_id uuid not null,
  currency_id uuid not null,
  amount bigint not null,
  constraint price_amount_ck check (amount >= 0),
  active tstzrange not null,
  region_code text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.promo_code (
  id uuid default uuidv7() not null,
  code text not null,
  percent numeric(5,2),
  amount bigint,
  constraint promo_code_amount_ck check (amount >= 0),
  active tstzrange not null,
  max_uses integer,
  used integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (num_nonnulls(percent, amount) = 1)
);
create table pay.purchase (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  organisation_id uuid,
  number text not null,
  currency_id uuid not null,
  subtotal bigint not null,
  constraint purchase_subtotal_ck check (subtotal >= 0),
  discount bigint default 0 not null,
  constraint purchase_discount_ck check (discount >= 0),
  total bigint not null,
  constraint purchase_total_ck check (total >= 0),
  promo_code_id uuid,
  state text default 'draft' not null,
  constraint purchase_state_ck check (state in ('draft', 'awaiting_payment', 'paid', 'fulfilled', 'cancelled', 'refunded', 'partly_refunded')),
  guardian_approval_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (number),
  check (total = subtotal - discount)
);
create table pay.order_item (
  id uuid default uuidv7() not null,
  purchase_id uuid not null,
  sku_id uuid,
  product_id uuid,
  title core.i18n not null,
  quantity numeric(10,3) not null,
  unit_price bigint not null,
  constraint order_item_unit_price_ck check (unit_price >= 0),
  vat_percent numeric(4,2) default 0 not null,
  mxik_code text,
  package_code text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (quantity > 0),
  check (num_nonnulls(sku_id, product_id) = 1)
);
create table pay.payment (
  id uuid default uuidv7() not null,
  purchase_id uuid not null,
  provider_id uuid not null,
  external_id text,
  amount bigint not null,
  constraint payment_amount_ck check (amount >= 0),
  state text default 'created' not null,
  constraint payment_state_ck check (state in ('created', 'pending', 'succeeded', 'failed', 'cancelled', 'refunded')),
  failure_code text,
  idempotency_key text not null,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (provider_id, external_id),
  unique (idempotency_key)
);
create table pay.payment_event (
  id uuid default uuidv7() not null,
  payment_id uuid,
  provider_id uuid not null,
  external_event_id text not null,
  method text not null,
  payload jsonb not null,
  signature_ok boolean not null,
  response jsonb,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (provider_id, external_event_id)
);
create table pay.card_token (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  provider_id uuid not null,
  token text not null,
  masked text not null,
  expires_on date,
  is_default boolean default false not null,
  removed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (provider_id, token)
);
create table pay.refund (
  id uuid default uuidv7() not null,
  payment_id uuid not null,
  amount bigint not null,
  constraint refund_amount_ck check (amount >= 0),
  reason text not null,
  constraint refund_reason_ck check (reason in ('customer', 'duplicate', 'fraud', 'minor', 'error')),
  state text not null,
  constraint refund_state_ck check (state in ('requested', 'processing', 'done', 'failed')),
  external_id text,
  approved_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.dispute (
  id uuid default uuidv7() not null,
  payment_id uuid not null,
  reason text not null,
  amount bigint not null,
  constraint dispute_amount_ck check (amount >= 0),
  state text not null,
  constraint dispute_state_ck check (state in ('open', 'won', 'lost')),
  due_at timestamptz,
  evidence_file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.plan (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  audience text not null,
  constraint plan_audience_ck check (audience in ('player', 'business', 'developer')),
  period text not null,
  constraint plan_period_ck check (period in ('month', 'quarter', 'year')),
  features jsonb not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pay.subscription (
  id uuid default uuidv7() not null,
  plan_id uuid not null,
  account_id uuid,
  organisation_id uuid,
  state text not null,
  constraint subscription_state_ck check (state in ('trial', 'active', 'past_due', 'paused', 'cancelled', 'expired')),
  current_period tstzrange not null,
  renews boolean default true not null,
  card_token_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(account_id, organisation_id) = 1)
);
create table pay.entitlement (
  id uuid default uuidv7() not null,
  account_id uuid,
  organisation_id uuid,
  feature_code text not null,
  origin text not null,
  constraint entitlement_origin_ck check (origin in ('purchase', 'subscription', 'gift', 'promo', 'staff')),
  order_item_id uuid,
  subscription_id uuid,
  active tstzrange not null,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(account_id, organisation_id) = 1)
);
create table pay.fiscal_receipt (
  id uuid default uuidv7() not null,
  payment_id uuid not null,
  kind text not null,
  constraint fiscal_receipt_kind_ck check (kind in ('sale', 'refund', 'advance', 'credit')),
  terminal_id text,
  receipt_no text,
  fiscal_sign text,
  qr_url text,
  issued_at timestamptz,
  total bigint not null,
  constraint fiscal_receipt_total_ck check (total >= 0),
  vat_total bigint not null,
  constraint fiscal_receipt_vat_total_ck check (vat_total >= 0),
  state text not null,
  constraint fiscal_receipt_state_ck check (state in ('pending', 'issued', 'failed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.fiscal_line (
  id uuid default uuidv7() not null,
  receipt_id uuid not null,
  seq smallint not null,
  title text not null,
  mxik_code text not null,
  package_code text not null,
  barcode text,
  quantity numeric(12,3) not null,
  price bigint not null,
  constraint fiscal_line_price_ck check (price >= 0),
  vat_percent numeric(4,2) not null,
  vat_amount bigint not null,
  constraint fiscal_line_vat_amount_ck check (vat_amount >= 0),
  committent_stir text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (receipt_id, seq)
);
create table pay.invoice (
  id uuid default uuidv7() not null,
  organisation_id uuid not null,
  number text not null,
  purchase_id uuid,
  issued_on date not null,
  due_on date,
  total bigint not null,
  constraint invoice_total_ck check (total >= 0),
  vat_total bigint not null,
  constraint invoice_vat_total_ck check (vat_total >= 0),
  state text not null,
  constraint invoice_state_ck check (state in ('draft', 'sent', 'paid', 'overdue', 'void')),
  file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (number)
);
create table pay.ledger_account (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint ledger_account_kind_ck check (kind in ('asset', 'liability', 'income', 'expense', 'equity')),
  organisation_id uuid,
  currency_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table pay.ledger_entry (
  id uuid default uuidv7() not null,
  operation_id uuid not null,
  account_id uuid not null,
  delta_amount bigint not null,
  payment_id uuid,
  refund_id uuid,
  payout_id uuid,
  memo text,
  booked_at timestamptz default now() not null,
  primary key (id),
  check (delta_amount <> 0)
);
create table pay.payout (
  id uuid default uuidv7() not null,
  organisation_id uuid not null,
  amount bigint not null,
  constraint payout_amount_ck check (amount >= 0),
  fee bigint default 0 not null,
  constraint payout_fee_ck check (fee >= 0),
  period tstzrange not null,
  state text not null,
  constraint payout_state_ck check (state in ('planned', 'approved', 'sent', 'done', 'failed')),
  approved_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pay.reconciliation (
  id uuid default uuidv7() not null,
  provider_id uuid not null,
  day date not null,
  file_id uuid,
  matched integer default 0 not null,
  missing_here integer default 0 not null,
  missing_there integer default 0 not null,
  is_closed boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (provider_id, day)
);
create table pay.spending_limit (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  scope text not null,
  constraint spending_limit_scope_ck check (scope in ('all', 'loot_box')),
  period text not null,
  constraint spending_limit_period_ck check (period in ('day', 'month')),
  amount bigint not null,
  constraint spending_limit_amount_ck check (amount >= 0),
  set_by text not null,
  constraint spending_limit_set_by_ck check (set_by in ('system', 'self', 'guardian')),
  active_from timestamptz not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, scope, period, set_by)
);
create table pay.spending_counter (
  account_id uuid not null,
  scope text not null,
  constraint spending_counter_scope_ck check (scope in ('all', 'loot_box')),
  period text not null,
  constraint spending_counter_period_ck check (period in ('day', 'month')),
  period_start date not null,
  spent bigint default 0 not null,
  constraint spending_counter_spent_ck check (spent >= 0),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (account_id, scope, period, period_start)
);
create table iam.account (
  id uuid default uuidv7() not null,
  public_code text not null,
  state text default 'guest' not null,
  constraint account_state_ck check (state in ('guest', 'active', 'suspended', 'deletion_requested', 'deleted')),
  birth_date date,
  age_mode text default 'teen' not null,
  constraint account_age_mode_ck check (age_mode in ('teen', 'adult')),
  language_id uuid,
  country_code text default 'UZ' not null,
  last_seen_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (public_code)
);
create table iam.profile (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  display_name text not null,
  handle text,
  avatar_media_id uuid,
  bio text,
  home_unit_id uuid,
  visibility text default 'public' not null,
  constraint profile_visibility_ck check (visibility in ('public', 'friends', 'private')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id),
  unique (handle)
);
create table iam.identity (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  provider text not null,
  constraint identity_provider_ck check (provider in ('phone', 'telegram', 'google', 'oneid', 'email')),
  subject text not null,
  verified_at timestamptz,
  last_used_at timestamptz,
  is_primary boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (provider, subject)
);
create table iam.phone_code (
  id uuid default uuidv7() not null,
  phone text not null,
  code_hash text not null,
  purpose text not null,
  constraint phone_code_purpose_ck check (purpose in ('login', 'link', 'confirm_payment', 'mfa')),
  attempts smallint default 0 not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  sender text,
  cost bigint,
  constraint phone_code_cost_ck check (cost >= 0),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (attempts <= 5)
);
create table iam.oneid_profile (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  pinfl_encrypted bytea not null,
  pinfl_hash text not null,
  full_name_encrypted bytea not null,
  birth_date date not null,
  verified_at timestamptz not null,
  legal_entities jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id),
  unique (pinfl_hash)
);
create table iam.age_verification (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  method text not null,
  constraint age_verification_method_ck check (method in ('oneid', 'document', 'self_declared')),
  is_adult boolean not null,
  checked_at timestamptz not null,
  expires_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table iam.guardian_link (
  id uuid default uuidv7() not null,
  guardian_id uuid not null,
  child_id uuid not null,
  state text not null,
  constraint guardian_link_state_ck check (state in ('requested', 'active', 'revoked')),
  permissions jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (guardian_id, child_id),
  check (guardian_id <> child_id)
);
create table iam.guardian_approval (
  id uuid default uuidv7() not null,
  link_id uuid not null,
  subject text not null,
  constraint guardian_approval_subject_ck check (subject in ('purchase', 'voice', 'text_chat', 'friend')),
  details jsonb not null,
  state text not null,
  constraint guardian_approval_state_ck check (state in ('pending', 'approved', 'declined', 'expired')),
  decided_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table iam.session (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  device_id uuid,
  refresh_hash text not null,
  ip inet,
  expires_at timestamptz not null,
  mfa_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (refresh_hash)
);
create table iam.device (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  kind text not null,
  constraint device_kind_ck check (kind in ('phone', 'tablet', 'desktop', 'console', 'vr')),
  platform text not null,
  gpu text,
  quality_code text,
  push_token text,
  last_seen_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table iam.role (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table iam.permission (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  mfa_within interval,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table iam.role_permission (
  role_id uuid not null,
  permission_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (role_id, permission_id)
);
create table iam.account_role (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  role_id uuid not null,
  admin_unit_id uuid,
  granted_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, role_id, admin_unit_id)
);
create table iam.consent_document (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint consent_document_kind_ck check (kind in ('terms', 'privacy', 'voice', 'marketing', 'location', 'biometric', 'minor')),
  version text not null,
  body core.i18n not null,
  published_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (kind, version)
);
create table iam.consent (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  document_id uuid not null,
  given_by_id uuid not null,
  granted_at timestamptz not null,
  withdrawn_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, document_id)
);
create table iam.data_category (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  residency text not null,
  constraint data_category_residency_ck check (residency in ('uzbekistan_only', 'any')),
  retention interval not null,
  legal_document_id uuid,
  registry_number text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table iam.data_request (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  kind text not null,
  constraint data_request_kind_ck check (kind in ('export', 'delete', 'correct', 'restrict')),
  state text not null,
  constraint data_request_state_ck check (state in ('received', 'processing', 'done', 'rejected')),
  due_at timestamptz not null,
  result_file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table iam.setting (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  scope text not null,
  constraint setting_scope_ck check (scope in ('graphics', 'sound', 'controls', 'interface', 'privacy', 'gameplay')),
  values_json jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, scope)
);
create table iam.notification (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  topic_id uuid not null,
  template_version_id uuid,
  params jsonb default '{}' not null,
  title core.i18n not null,
  body core.i18n,
  link text,
  read_at timestamptz,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table iam.notification_channel (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  channel text not null,
  constraint notification_channel_channel_ck check (channel in ('push', 'telegram', 'sms', 'email', 'in_app')),
  is_enabled boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, channel)
);
create table iam.block (
  account_id uuid not null,
  blocked_id uuid not null,
  created_at timestamptz default now() not null,
  primary key (account_id, blocked_id),
  check (account_id <> blocked_id)
);
create table iam.audit (
  id uuid default uuidv7() not null,
  actor_id uuid,
  action text not null,
  subject_kind text not null,
  subject_id uuid,
  before jsonb,
  after jsonb,
  ip inet,
  at timestamptz default now() not null,
  primary key (id, at)
) partition by range (at);
create table iam.audit_default partition of iam.audit default;
create table game.mode (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  minimum_age smallint not null,
  allows_combat boolean default false not null,
  allows_paid_loot_box boolean default false not null,
  rules jsonb default '{}' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.region_server (
  id uuid default uuidv7() not null,
  code text not null,
  mode_id uuid not null,
  admin_unit_id uuid,
  endpoint text not null,
  capacity integer not null,
  state text not null,
  constraint region_server_state_ck check (state in ('starting', 'ready', 'draining', 'stopped')),
  release_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.shard (
  id uuid default uuidv7() not null,
  server_id uuid not null,
  number smallint not null,
  online integer default 0 not null,
  time_scale real default 1 not null,
  weather_code text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (server_id, number)
);
create table game.player (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  level integer default 1 not null,
  xp bigint default 0 not null,
  reputation integer default 0 not null,
  play_seconds bigint default 0 not null,
  home_property_id uuid,
  current_outfit_id uuid,
  title_code text,
  last_position geometry(PointZ,4326),
  last_heading_deg numeric(5,2),
  trust real default 1 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id)
);
create table game.player_stat (
  player_id uuid not null,
  code text not null,
  value numeric(18,2) default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (player_id, code)
);
create table game.save_snapshot (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  revision integer not null,
  device_id uuid,
  data jsonb not null,
  bytes integer not null,
  is_conflict boolean default false not null,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (player_id, revision)
);
create table game.level_rule (
  id uuid default uuidv7() not null,
  level integer not null,
  xp_required bigint not null,
  rewards jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (level),
  unique (xp_required)
);
create table game.xp_rule (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  amount integer not null,
  daily_cap integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.xp_entry (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  rule_id uuid not null,
  amount integer not null,
  reference_id uuid,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table game.coin (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  is_purchasable boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.wallet (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  coin_id uuid not null,
  balance bigint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (player_id, coin_id),
  check (balance >= 0)
);
create table game.wallet_entry (
  id uuid default uuidv7() not null,
  wallet_id uuid not null,
  delta bigint not null,
  balance_after bigint not null,
  reason text not null,
  constraint wallet_entry_reason_ck check (reason in ('mission', 'race', 'taxi', 'delivery', 'business', 'purchase', 'sale', 'fine', 'refuel', 'repair', 'property', 'gift', 'reward', 'loot_box', 'travel', 'admin')),
  reference_id uuid,
  idempotency_key text not null,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (idempotency_key),
  check (delta <> 0)
);
create table game.item (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint item_kind_ck check (kind in ('vehicle', 'outfit', 'paint', 'decal', 'wheel', 'horn', 'home_decor', 'emote', 'pet', 'weapon', 'tool', 'consumable', 'document', 'collectible')),
  rarity text default 'common' not null,
  constraint item_rarity_ck check (rarity in ('common', 'rare', 'epic', 'legendary')),
  asset_id uuid,
  vehicle_model_id uuid,
  weapon_id uuid,
  age_mode text default 'all' not null,
  constraint item_age_mode_ck check (age_mode in ('all', 'adult')),
  is_tradeable boolean default false not null,
  is_stackable boolean default false not null,
  level_required integer default 1 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.item_price (
  id uuid default uuidv7() not null,
  item_id uuid not null,
  coin_id uuid not null,
  amount bigint not null,
  constraint item_price_amount_ck check (amount >= 0),
  active tstzrange not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.inventory (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  item_id uuid not null,
  quantity integer default 1 not null,
  origin text not null,
  constraint inventory_origin_ck check (origin in ('earned', 'bought_coin', 'bought_money', 'loot_box', 'gift', 'admin')),
  order_item_id uuid,
  expires_at timestamptz,
  is_equipped boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (quantity > 0)
);
create table game.inventory_log (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  item_id uuid not null,
  delta_quantity integer not null,
  reason text not null,
  reference_id uuid,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table game.trade (
  id uuid default uuidv7() not null,
  from_player_id uuid not null,
  to_player_id uuid not null,
  state text not null,
  constraint trade_state_ck check (state in ('offered', 'accepted', 'declined', 'cancelled')),
  coin_amount bigint default 0 not null,
  constraint trade_coin_amount_ck check (coin_amount >= 0),
  finished_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (from_player_id <> to_player_id)
);
create table game.trade_item (
  trade_id uuid not null,
  inventory_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (trade_id, inventory_id)
);
create table game.loot_box (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  age_mode text default 'adult' not null,
  constraint loot_box_age_mode_ck check (age_mode in ('all', 'adult')),
  is_sold_for_money boolean default false not null,
  asset_id uuid,
  legal_review_file_id uuid,
  is_active boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (not is_sold_for_money or age_mode = 'adult')
);
create table game.loot_box_version (
  id uuid default uuidv7() not null,
  loot_box_id uuid not null,
  version integer not null,
  published_at timestamptz,
  guarantee_after smallint,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (loot_box_id, version)
);
create table game.loot_drop (
  id uuid default uuidv7() not null,
  box_version_id uuid not null,
  item_id uuid,
  coin_id uuid,
  coin_amount bigint,
  constraint loot_drop_coin_amount_ck check (coin_amount >= 0),
  probability numeric(9,8) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (probability > 0 and probability <= 1),
  check (num_nonnulls(item_id, coin_id) = 1)
);
create table game.loot_opening (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  box_version_id uuid not null,
  drop_id uuid not null,
  order_item_id uuid,
  server_seed_hash text not null,
  roll numeric(12,11) not null,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table game.vehicle_model (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  class text not null,
  constraint vehicle_model_class_ck check (class in ('car', 'suv', 'van', 'truck', 'bus', 'minibus', 'motorcycle', 'bicycle', 'scooter', 'tram', 'train', 'metro', 'helicopter', 'plane', 'boat', 'horse', 'special')),
  asset_id uuid,
  seats smallint not null,
  year_from smallint,
  is_fictional_name boolean default true not null,
  is_player_drivable boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.vehicle_spec (
  id uuid default uuidv7() not null,
  model_id uuid not null,
  mass_kg numeric(9,2) not null,
  power_kw numeric(8,2) not null,
  torque_nm numeric(8,2),
  top_speed_kmh numeric(6,1) not null,
  acceleration_0_100_s numeric(5,2),
  brake_ms2 numeric(5,2) not null,
  wheelbase_m numeric(5,2) not null,
  length_m numeric(5,2) not null,
  width_m numeric(4,2) not null,
  height_m numeric(4,2) not null,
  grip numeric(4,2) default 1 not null,
  drive text not null,
  constraint vehicle_spec_drive_ck check (drive in ('front', 'rear', 'all')),
  gearbox text not null,
  constraint vehicle_spec_gearbox_ck check (gearbox in ('manual', 'automatic', 'electric')),
  tank_capacity numeric(8,2) not null,
  consumption_per_100km numeric(6,2) not null,
  energy_kind text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (model_id)
);
create table game.vehicle_attachment (
  id uuid default uuidv7() not null,
  model_id uuid not null,
  code text not null,
  local_position real[] not null,
  constraint vehicle_attachment_local_position_ck check (cardinality(local_position) = 3),
  local_rotation real[],
  constraint vehicle_attachment_local_rotation_ck check (cardinality(local_rotation) = 4),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (model_id, code)
);
create table game.livery (
  id uuid default uuidv7() not null,
  model_id uuid,
  code text not null,
  name core.i18n not null,
  colours jsonb not null,
  texture_id uuid,
  organisation_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.upgrade_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  max_level smallint not null,
  effects jsonb not null,
  prices jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.player_vehicle (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  model_id uuid not null,
  inventory_id uuid,
  plate text,
  livery_id uuid,
  colour text,
  odometer_km numeric(12,3) default 0 not null,
  energy_level numeric(8,2) default 0 not null,
  damage jsonb default '{}' not null,
  parked_at geometry(PointZ,4326),
  state text default 'garage' not null,
  constraint player_vehicle_state_ck check (state in ('garage', 'world', 'impounded', 'destroyed', 'sold')),
  has_gas_conversion boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (plate)
);
create table game.player_vehicle_upgrade (
  vehicle_id uuid not null,
  upgrade_type_id uuid not null,
  level smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (vehicle_id, upgrade_type_id)
);
create table game.service_visit (
  id uuid default uuidv7() not null,
  vehicle_id uuid not null,
  station_id uuid,
  kind text not null,
  constraint service_visit_kind_ck check (kind in ('refuel', 'charge', 'repair', 'wash', 'gas_conversion')),
  amount numeric(8,2),
  wallet_entry_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.driver_licence (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  points numeric(4,2) default 0 not null,
  state text default 'none' not null,
  constraint driver_licence_state_ck check (state in ('none', 'valid', 'suspended', 'revoked')),
  issued_at timestamptz,
  suspended_until timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (player_id),
  check (points >= 0)
);
create table game.exam_question (
  id uuid default uuidv7() not null,
  topic_id uuid not null,
  body core.i18n not null,
  answers jsonb not null,
  correct_index smallint not null,
  explanation core.i18n,
  media_id uuid,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.exam_exercise (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  shape geometry(MultiPolygon,4326),
  penalty_rules jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.training_course (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  price bigint not null,
  constraint training_course_price_ck check (price >= 0),
  hours smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.exam_attempt (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  kind text not null,
  constraint exam_attempt_kind_ck check (kind in ('theory', 'practice', 'training')),
  score smallint not null,
  passed boolean not null,
  answers jsonb,
  duration_s integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.violation (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  vehicle_id uuid,
  rule_id uuid not null,
  point_id uuid,
  location geometry(Point,4326) not null,
  measured_kmh numeric(5,1),
  limit_kmh smallint,
  amount bigint not null,
  constraint violation_amount_ck check (amount >= 0),
  points numeric(4,2) default 0 not null,
  evidence_media_id uuid,
  state text default 'issued' not null,
  constraint violation_state_ck check (state in ('issued', 'paid', 'paid_discount', 'appealed', 'cancelled', 'in_court')),
  due_at timestamptz not null,
  wallet_entry_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.court_case (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  violation_id uuid,
  scheduled_at timestamptz not null,
  outcome text default 'pending' not null,
  constraint court_case_outcome_ck check (outcome in ('pending', 'fined', 'suspended', 'acquitted')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.vehicle_hold (
  id uuid default uuidv7() not null,
  vehicle_id uuid not null,
  reason text not null,
  fee bigint not null,
  constraint vehicle_hold_fee_ck check (fee >= 0),
  released_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.crime_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  heat smallint not null,
  age_mode text default 'all' not null,
  constraint crime_type_age_mode_ck check (age_mode in ('all', 'adult')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.wanted_level (
  id uuid default uuidv7() not null,
  stars smallint not null,
  heat_from smallint not null,
  units smallint not null,
  tactics jsonb not null,
  cooldown_s smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (stars)
);
create table game.wanted_case (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  shard_id uuid not null,
  heat smallint not null,
  stars smallint not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  outcome text default 'active' not null,
  constraint wanted_case_outcome_ck check (outcome in ('active', 'escaped', 'busted', 'surrendered')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.patrol_stop (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  officer_id uuid,
  reason text not null,
  stage text not null,
  constraint patrol_stop_stage_ck check (stage in ('signal', 'approach', 'documents', 'record', 'returned')),
  result text,
  constraint patrol_stop_result_ck check (result in ('released', 'warned', 'fined', 'arrested', 'fled')),
  violation_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.police_unit_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  vehicle_model_id uuid not null,
  crew smallint not null,
  role text not null,
  constraint police_unit_type_role_ck check (role in ('road', 'intercept', 'guard', 'tourist', 'heavy')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.roadblock_plan (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  layout jsonb not null,
  minimum_stars smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.race_track (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint race_track_kind_ck check (kind in ('circuit', 'sprint', 'checkpoint', 'drift', 'drag')),
  path geometry(LineStringZ,4326) not null,
  length_m numeric(10,2) not null,
  par_times jsonb,
  admin_unit_id uuid,
  is_official boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.race_gate (
  id uuid default uuidv7() not null,
  track_id uuid not null,
  seq smallint not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  width_m numeric(5,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (track_id, seq)
);
create table game.race (
  id uuid default uuidv7() not null,
  track_id uuid not null,
  room_id uuid,
  laps smallint default 1 not null,
  traffic boolean default false not null,
  vehicle_rule jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  state text not null,
  constraint race_state_ck check (state in ('waiting', 'countdown', 'running', 'finished', 'cancelled')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.race_entry (
  id uuid default uuidv7() not null,
  race_id uuid not null,
  player_id uuid,
  bot_code text,
  vehicle_id uuid,
  place smallint,
  time_ms integer,
  best_lap_ms integer,
  is_valid boolean default true not null,
  prize_entry_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (race_id, player_id),
  check (num_nonnulls(player_id, bot_code) = 1)
);
create table game.replay (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  race_entry_id uuid,
  file_id uuid not null,
  duration_ms integer not null,
  share_code text,
  views integer default 0 not null,
  expires_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (share_code)
);
create table game.best_time (
  id uuid default uuidv7() not null,
  track_id uuid not null,
  player_id uuid not null,
  period text default 'all' not null,
  time_ms integer not null,
  replay_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (track_id, player_id, period)
);
create table game.taxi_service (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  class_code text not null,
  minimum_fare bigint not null,
  constraint taxi_service_minimum_fare_ck check (minimum_fare >= 0),
  per_km bigint not null,
  constraint taxi_service_per_km_ck check (per_km >= 0),
  per_wait_minute bigint not null,
  constraint taxi_service_per_wait_minute_ck check (per_wait_minute >= 0),
  minimum_rating numeric(3,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.job_order (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  kind text not null,
  constraint job_order_kind_ck check (kind in ('taxi', 'delivery', 'cargo', 'bus', 'tour', 'tow')),
  service_id uuid,
  passenger_id uuid,
  pickup geometry(PointZ,4326) not null,
  dropoff geometry(PointZ,4326) not null,
  pickup_feature_id uuid,
  dropoff_feature_id uuid,
  route_m integer not null,
  fare bigint not null,
  constraint job_order_fare_ck check (fare >= 0),
  tip bigint default 0 not null,
  constraint job_order_tip_ck check (tip >= 0),
  rating smallint,
  state text not null,
  constraint job_order_state_ck check (state in ('offered', 'accepted', 'picked_up', 'done', 'failed', 'cancelled')),
  accepted_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.mission (
  id uuid default uuidv7() not null,
  code text not null,
  title core.i18n not null,
  summary core.i18n not null,
  kind text not null,
  constraint mission_kind_ck check (kind in ('story', 'side', 'daily', 'heritage', 'business', 'tutorial', 'coop', 'heist')),
  mode_id uuid,
  level_required integer default 1 not null,
  start_feature_id uuid,
  period_id uuid,
  rewards jsonb not null,
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.mission_step (
  id uuid default uuidv7() not null,
  mission_id uuid not null,
  seq smallint not null,
  goal text not null,
  constraint mission_step_goal_ck check (goal in ('go_to', 'drive', 'walk', 'talk', 'pick_up', 'deliver', 'pay', 'photograph', 'answer', 'race', 'escape', 'build', 'find', 'wait', 'fight')),
  title core.i18n not null,
  target_feature_id uuid,
  target_point geometry(PointZ,4326),
  radius_m numeric(7,2),
  parameters jsonb default '{}' not null,
  time_limit_s integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (mission_id, seq)
);
create table game.mission_link (
  mission_id uuid not null,
  requires_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (mission_id, requires_id),
  check (mission_id <> requires_id)
);
create table game.mission_run (
  id uuid default uuidv7() not null,
  mission_id uuid not null,
  player_id uuid not null,
  room_id uuid,
  step_seq smallint default 1 not null,
  state text default 'active' not null,
  constraint mission_run_state_ck check (state in ('active', 'done', 'failed', 'abandoned')),
  medal text,
  constraint mission_run_medal_ck check (medal in ('bronze', 'silver', 'gold')),
  finished_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.story (
  id uuid default uuidv7() not null,
  code text not null,
  title core.i18n not null,
  season smallint default 1 not null,
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.story_episode (
  id uuid default uuidv7() not null,
  story_id uuid not null,
  seq smallint not null,
  mission_id uuid not null,
  title core.i18n not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (story_id, seq)
);
create table game.character (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  role_id uuid not null,
  person_id uuid,
  asset_id uuid,
  voice_pack_id uuid,
  personality jsonb default '{}' not null,
  home_feature_id uuid,
  branch_id uuid,
  schedule jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.dialogue_node (
  id uuid default uuidv7() not null,
  character_id uuid not null,
  mission_id uuid,
  code text not null,
  body core.i18n not null,
  is_start boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (character_id, code)
);
create table game.dialogue_choice (
  id uuid default uuidv7() not null,
  from_node_id uuid not null,
  to_node_id uuid,
  body core.i18n not null,
  condition jsonb,
  effects jsonb,
  sort smallint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.ai_talk (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  character_id uuid not null,
  language_id uuid not null,
  model text not null,
  started_at timestamptz not null,
  tokens integer default 0 not null,
  is_flagged boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.ai_talk_message (
  id uuid default uuidv7() not null,
  talk_id uuid not null,
  seq integer not null,
  speaker text not null,
  constraint ai_talk_message_speaker_ck check (speaker in ('player', 'character')),
  body text not null,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (talk_id, seq)
);
create table game.chatter_pack (
  id uuid default uuidv7() not null,
  admin_unit_id uuid,
  language_id uuid not null,
  version integer not null,
  lines jsonb not null,
  names jsonb not null,
  reviewed_by uuid,
  is_published boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (admin_unit_id, language_id, version)
);
create table game.crowd_profile (
  id uuid default uuidv7() not null,
  admin_unit_id uuid,
  code text not null,
  density_by_hour jsonb not null,
  look_weights jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.traffic_profile (
  id uuid default uuidv7() not null,
  admin_unit_id uuid,
  code text not null,
  density_by_hour jsonb not null,
  vehicle_weights jsonb not null,
  rush_factor numeric(4,2) default 1 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.driver_profile (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  desired_speed_factor numeric(4,2) not null,
  headway_s numeric(4,2) not null,
  minimum_gap_m numeric(4,2) not null,
  max_acceleration numeric(4,2) not null,
  comfort_brake numeric(4,2) not null,
  lane_change_patience_s numeric(5,2) not null,
  share real not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.animal_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  asset_id uuid,
  behaviour jsonb not null,
  habitats text[] not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.spawn_point (
  id uuid default uuidv7() not null,
  name core.i18n not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  kind text not null,
  constraint spawn_point_kind_ck check (kind in ('player', 'vehicle', 'npc', 'item', 'event')),
  mode_id uuid,
  admin_unit_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.travel_point (
  id uuid default uuidv7() not null,
  stop_area_id uuid,
  feature_id uuid,
  name core.i18n not null,
  kind text not null,
  constraint travel_point_kind_ck check (kind in ('rail', 'air', 'metro', 'bus', 'teleport')),
  arrival geometry(PointZ,4326) not null,
  arrival_heading_deg numeric(5,2) not null,
  unlock_rule jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (num_nonnulls(stop_area_id, feature_id) >= 1)
);
create table game.travel_link (
  id uuid default uuidv7() not null,
  from_id uuid not null,
  to_id uuid not null,
  line_id uuid,
  price bigint not null,
  constraint travel_link_price_ck check (price >= 0),
  real_minutes integer not null,
  game_seconds integer not null,
  can_ride boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (from_id, to_id, line_id),
  check (from_id <> to_id)
);
create table game.travel (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  link_id uuid not null,
  vehicle_id uuid,
  mode text not null,
  constraint travel_mode_ck check (mode in ('skip', 'ride')),
  wallet_entry_id uuid,
  arrived_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.property_rule (
  id uuid default uuidv7() not null,
  admin_unit_id uuid,
  family_id uuid,
  per_m2 bigint not null,
  constraint property_rule_per_m2_ck check (per_m2 >= 0),
  landmark_factor numeric(5,2) default 2.5 not null,
  commercial_factor numeric(5,2) default 1.2 not null,
  resale_share real default 0.7 not null,
  weekly_tax real default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.property (
  id uuid default uuidv7() not null,
  building_id uuid not null,
  unit_id uuid,
  slot_no smallint default 0 not null,
  owner_player_id uuid,
  owner_crew_id uuid,
  kind text not null,
  constraint property_kind_ck check (kind in ('home', 'shop', 'office', 'garage', 'hotel', 'factory', 'landmark')),
  price bigint not null,
  constraint property_price_ck check (price >= 0),
  bought_at timestamptz,
  is_for_sale boolean default false not null,
  asking_price bigint,
  constraint property_asking_price_ck check (asking_price >= 0),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_id, slot_no),
  check (num_nonnulls(owner_player_id, owner_crew_id) <= 1)
);
create table game.property_deal (
  id uuid default uuidv7() not null,
  property_id uuid not null,
  seller_player_id uuid,
  buyer_player_id uuid,
  buyer_crew_id uuid,
  price bigint not null,
  constraint property_deal_price_ck check (price >= 0),
  wallet_entry_id uuid,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table game.property_decor (
  id uuid default uuidv7() not null,
  property_id uuid not null,
  item_id uuid not null,
  local_position real[] not null,
  constraint property_decor_local_position_ck check (cardinality(local_position) = 3),
  local_rotation real[] not null,
  constraint property_decor_local_rotation_ck check (cardinality(local_rotation) = 4),
  placed_by uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.home_visit (
  id uuid default uuidv7() not null,
  property_id uuid not null,
  guest_id uuid not null,
  access text not null,
  constraint home_visit_access_ck check (access in ('once', 'always', 'blocked')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (property_id, guest_id)
);
create table game.business_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  setup_cost bigint not null,
  constraint business_type_setup_cost_ck check (setup_cost >= 0),
  base_income_per_hour bigint not null,
  constraint business_type_base_income_per_hour_ck check (base_income_per_hour >= 0),
  max_level smallint not null,
  level_step numeric(4,2) not null,
  needs_supplies boolean default true not null,
  icon_asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.player_business (
  id uuid default uuidv7() not null,
  property_id uuid not null,
  type_id uuid not null,
  name text not null,
  level smallint default 1 not null,
  till bigint default 0 not null,
  constraint player_business_till_ck check (till >= 0),
  supplies numeric(10,2) default 0 not null,
  morale real default 0.7 not null,
  is_open boolean default true not null,
  simulated_until timestamptz default now() not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.employee (
  id uuid default uuidv7() not null,
  business_id uuid not null,
  character_id uuid,
  name text not null,
  role text not null,
  constraint employee_role_ck check (role in ('manager', 'seller', 'cook', 'driver', 'guard')),
  wage bigint not null,
  constraint employee_wage_ck check (wage >= 0),
  skill smallint not null,
  hired_at timestamptz not null,
  left_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.employee_trait (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  effects jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.employee_trait_link (
  employee_id uuid not null,
  trait_id uuid not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (employee_id, trait_id)
);
create table game.business_hour (
  business_id uuid not null,
  hour timestamptz not null,
  income bigint not null,
  constraint business_hour_income_ck check (income >= 0),
  wages bigint not null,
  constraint business_hour_wages_ck check (wages >= 0),
  tax bigint not null,
  constraint business_hour_tax_ck check (tax >= 0),
  events jsonb,
  created_at timestamptz default now() not null,
  primary key (business_id, hour)
);
create table game.crew (
  id uuid default uuidv7() not null,
  name text not null,
  tag text not null,
  emblem_media_id uuid,
  home_unit_id uuid,
  level integer default 1 not null,
  xp bigint default 0 not null,
  max_members smallint default 30 not null,
  is_open boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (name),
  unique (tag)
);
create table game.crew_member (
  id uuid default uuidv7() not null,
  crew_id uuid not null,
  player_id uuid not null,
  role text not null,
  constraint crew_member_role_ck check (role in ('leader', 'officer', 'member')),
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  contribution bigint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (crew_id, player_id, joined_at)
);
create table game.crew_request (
  id uuid default uuidv7() not null,
  crew_id uuid not null,
  player_id uuid not null,
  direction text not null,
  constraint crew_request_direction_ck check (direction in ('apply', 'invite')),
  state text default 'pending' not null,
  constraint crew_request_state_ck check (state in ('pending', 'accepted', 'declined')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.crew_goal (
  id uuid default uuidv7() not null,
  crew_id uuid not null,
  week date not null,
  code text not null,
  target numeric(14,2) not null,
  progress numeric(14,2) default 0 not null,
  reward jsonb not null,
  claimed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (crew_id, week, code)
);
create table game.territory (
  id uuid default uuidv7() not null,
  admin_unit_id uuid not null,
  season_id uuid not null,
  holder_crew_id uuid,
  score numeric(14,2) default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (admin_unit_id, season_id)
);
create table game.war (
  id uuid default uuidv7() not null,
  territory_id uuid not null,
  attacker_id uuid not null,
  defender_id uuid,
  period tstzrange not null,
  attacker_points numeric(12,2) default 0 not null,
  defender_points numeric(12,2) default 0 not null,
  winner_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.war_contribution (
  war_id uuid not null,
  player_id uuid not null,
  points numeric(12,2) default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (war_id, player_id)
);
create table game.season (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  period tstzrange not null,
  theme core.i18n,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.season_reward (
  id uuid default uuidv7() not null,
  season_id uuid not null,
  tier smallint not null,
  points_required integer not null,
  item_id uuid,
  coin_amount bigint,
  constraint season_reward_coin_amount_ck check (coin_amount >= 0),
  is_premium boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (season_id, tier, is_premium)
);
create table game.season_progress (
  season_id uuid not null,
  player_id uuid not null,
  points integer default 0 not null,
  has_premium boolean default false not null,
  claimed_tiers integer[] default '{}' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (season_id, player_id)
);
create table game.achievement (
  id uuid default uuidv7() not null,
  code text not null,
  title core.i18n not null,
  description core.i18n not null,
  rarity text not null,
  constraint achievement_rarity_ck check (rarity in ('common', 'rare', 'epic', 'legendary')),
  xp integer default 0 not null,
  item_id uuid,
  condition jsonb not null,
  is_hidden boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.player_achievement (
  player_id uuid not null,
  achievement_id uuid not null,
  unlocked_at timestamptz default now() not null,
  primary key (player_id, achievement_id)
);
create table game.leaderboard (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  metric text not null,
  period text not null,
  constraint leaderboard_period_ck check (period in ('day', 'week', 'season', 'all_time')),
  scope text not null,
  constraint leaderboard_scope_ck check (scope in ('country', 'region', 'city', 'friends')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.leaderboard_entry (
  leaderboard_id uuid not null,
  period_key text not null,
  player_id uuid not null,
  score numeric(18,2) not null,
  rank integer,
  is_suspicious boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (leaderboard_id, period_key, player_id)
);
create table game.daily_reward (
  id uuid default uuidv7() not null,
  day_no smallint not null,
  coin_amount bigint default 0 not null,
  constraint daily_reward_coin_amount_ck check (coin_amount >= 0),
  item_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (day_no)
);
create table game.daily_claim (
  player_id uuid not null,
  day date not null,
  streak smallint not null,
  reward_id uuid not null,
  created_at timestamptz default now() not null,
  primary key (player_id, day)
);
create table game.live_event (
  id uuid default uuidv7() not null,
  code text not null,
  title core.i18n not null,
  kind text not null,
  constraint live_event_kind_ck check (kind in ('festival', 'bonus', 'sale', 'race_day', 'community', 'disaster_sandbox', 'partner')),
  period tstzrange not null,
  admin_unit_id uuid,
  effects jsonb not null,
  organisation_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.live_event_entry (
  event_id uuid not null,
  player_id uuid not null,
  score numeric(14,2) default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (event_id, player_id)
);
create table game.collectible (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  location geometry(PointZ,4326) not null,
  item_id uuid,
  heritage_object_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.discovery (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  feature_id uuid,
  collectible_id uuid,
  found_at timestamptz default now() not null,
  primary key (id),
  unique (player_id, feature_id),
  unique (player_id, collectible_id),
  check (num_nonnulls(feature_id, collectible_id) = 1)
);
create table game.outfit (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  name text not null,
  body jsonb not null,
  is_public boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.outfit_item (
  outfit_id uuid not null,
  inventory_id uuid not null,
  slot text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (outfit_id, slot)
);
create table game.weapon (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  class text not null,
  constraint weapon_class_ck check (class in ('melee', 'pistol', 'rifle', 'shotgun', 'thrown', 'non_lethal')),
  damage numeric(6,2) not null,
  range_m numeric(7,2) not null,
  rate_per_s numeric(5,2) not null,
  magazine smallint,
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.combat_event (
  id uuid default uuidv7() not null,
  shard_id uuid not null,
  attacker_id uuid,
  victim_id uuid,
  weapon_id uuid,
  damage numeric(6,2) not null,
  is_knockout boolean default false not null,
  at timestamptz default now() not null,
  primary key (id, at)
) partition by range (at);
create table game.combat_event_default partition of game.combat_event default;
create table game.heist (
  id uuid default uuidv7() not null,
  mission_id uuid not null,
  building_id uuid not null,
  preparation jsonb not null,
  loot_min bigint not null,
  constraint heist_loot_min_ck check (loot_min >= 0),
  loot_max bigint not null,
  constraint heist_loot_max_ck check (loot_max >= 0),
  players_min smallint not null,
  players_max smallint not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (mission_id)
);
create table game.physics_object (
  id uuid default uuidv7() not null,
  type_id uuid not null,
  mass_kg numeric(8,2) not null,
  break_energy_j numeric(10,2),
  friction numeric(4,2) default 0.6 not null,
  respawn_s integer,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.quality_preset (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  view_distance_m integer not null,
  unload_distance_m integer not null,
  shadow_px integer not null,
  max_vehicles smallint not null,
  max_pedestrians smallint not null,
  tree_detail_m integer not null,
  resolution_scale numeric(3,2) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.sky_preset (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  parameters jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.room (
  id uuid default uuidv7() not null,
  shard_id uuid,
  code text not null,
  kind text not null,
  constraint room_kind_ck check (kind in ('race', 'mission', 'tour', 'home', 'party', 'event')),
  host_id uuid not null,
  capacity smallint not null,
  is_private boolean default true not null,
  state text default 'open' not null,
  constraint room_state_ck check (state in ('open', 'running', 'closed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.room_player (
  id uuid default uuidv7() not null,
  room_id uuid not null,
  player_id uuid not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  is_ready boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (room_id, player_id, joined_at)
);
create table game.match_ticket (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  kind text not null,
  criteria jsonb not null,
  state text default 'waiting' not null,
  constraint match_ticket_state_ck check (state in ('waiting', 'matched', 'cancelled', 'expired')),
  room_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.presence (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  shard_id uuid not null,
  location geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  speed_ms numeric(6,2) default 0 not null,
  activity text not null,
  constraint presence_activity_ck check (activity in ('walking', 'driving', 'riding', 'flying', 'indoors', 'menu')),
  vehicle_id uuid,
  seen_at timestamptz not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (player_id)
);
create table game.ride_share (
  id uuid default uuidv7() not null,
  vehicle_id uuid not null,
  passenger_id uuid not null,
  seat smallint not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  end_reason text,
  constraint ride_share_end_reason_ck check (end_reason in ('exit', 'kick', 'driver_left', 'teleport')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.cheat_signal (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  kind text not null,
  constraint cheat_signal_kind_ck check (kind in ('teleport', 'speed', 'income', 'packet_rate', 'modified_client', 'impossible_result')),
  evidence jsonb not null,
  score real not null,
  reviewed_by uuid,
  verdict text default 'pending' not null,
  constraint cheat_signal_verdict_ck check (verdict in ('pending', 'confirmed', 'cleared')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.friendship (
  id uuid default uuidv7() not null,
  requester_id uuid not null,
  addressee_id uuid not null,
  state text default 'pending' not null,
  constraint friendship_state_ck check (state in ('pending', 'accepted', 'declined')),
  accepted_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
create table social.invite (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  code text not null,
  channel text not null,
  constraint invite_channel_ck check (channel in ('telegram', 'link', 'qr', 'sms')),
  uses integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table social.invite_use (
  id uuid default uuidv7() not null,
  invite_id uuid not null,
  new_account_id uuid not null,
  reward_entry_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (new_account_id)
);
create table social.party (
  id uuid default uuidv7() not null,
  leader_id uuid not null,
  code text not null,
  max_members smallint default 4 not null,
  closed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table social.party_member (
  party_id uuid not null,
  account_id uuid not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (party_id, account_id)
);
create table social.channel (
  id uuid default uuidv7() not null,
  kind text not null,
  constraint channel_kind_ck check (kind in ('nearby', 'party', 'crew', 'direct', 'city', 'room', 'support')),
  shard_id uuid,
  party_id uuid,
  crew_id uuid,
  room_id uuid,
  admin_unit_id uuid,
  age_mode text not null,
  constraint channel_age_mode_ck check (age_mode in ('teen', 'adult')),
  slow_mode_s smallint default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.channel_member (
  channel_id uuid not null,
  account_id uuid not null,
  last_read_at timestamptz,
  muted_until timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (channel_id, account_id)
);
create table social.message (
  id uuid default uuidv7() not null,
  channel_id uuid not null,
  sender_id uuid not null,
  sent_at timestamptz default now() not null,
  language_code text,
  body text not null,
  reply_to uuid,
  filter_state text default 'clean' not null,
  constraint message_filter_state_ck check (filter_state in ('clean', 'masked', 'held', 'removed')),
  toxicity real,
  deleted_at timestamptz,
  primary key (id, sent_at),
  check (length(body) between 1 and 1000)
) partition by range (sent_at);
create table social.message_default partition of social.message default;
create table social.quick_phrase (
  id uuid default uuidv7() not null,
  code text not null,
  body core.i18n not null,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table social.emote (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  animation_id uuid not null,
  item_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table social.word_rule (
  id uuid default uuidv7() not null,
  language_id uuid not null,
  pattern text not null,
  action text not null,
  constraint word_rule_action_ck check (action in ('mask', 'hold', 'block')),
  severity smallint not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.voice_room (
  id uuid default uuidv7() not null,
  channel_id uuid not null,
  server_region text default 'uz' not null,
  mode text not null,
  constraint voice_room_mode_ck check (mode in ('proximity', 'group')),
  hearing_range_m numeric(6,2),
  codec text default 'opus' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (channel_id)
);
create table social.voice_presence (
  id uuid default uuidv7() not null,
  voice_room_id uuid not null,
  account_id uuid not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  is_muted_by_moderator boolean default false not null,
  push_to_talk boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.voice_mute (
  account_id uuid not null,
  target_id uuid not null,
  created_at timestamptz default now() not null,
  primary key (account_id, target_id)
);
create table social.report (
  id uuid default uuidv7() not null,
  reporter_id uuid not null,
  target_account_id uuid,
  subject text not null,
  constraint report_subject_ck check (subject in ('message', 'voice', 'name', 'avatar', 'behaviour', 'cheating', 'review', 'property_decor', 'other')),
  message_id uuid,
  message_sent_at timestamptz,
  category text not null,
  constraint report_category_ck check (category in ('insult', 'threat', 'sexual', 'child_safety', 'hate', 'spam', 'fraud', 'cheating', 'privacy', 'other')),
  body text,
  location geometry(Point,4326),
  case_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.voice_clip (
  id uuid default uuidv7() not null,
  report_id uuid not null,
  file_id uuid not null,
  speaker_id uuid not null,
  duration_s smallint not null,
  recorded_at timestamptz not null,
  delete_after timestamptz not null,
  transcript text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (report_id),
  check (duration_s <= 60),
  check (delete_after <= recorded_at + interval '30 days')
);
create table social.moderation_case (
  id uuid default uuidv7() not null,
  target_account_id uuid,
  priority smallint default 3 not null,
  state text default 'open' not null,
  constraint moderation_case_state_ck check (state in ('open', 'assigned', 'decided', 'appealed', 'closed')),
  assignee_id uuid,
  ai_summary text,
  due_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.sanction (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  case_id uuid,
  kind text not null,
  constraint sanction_kind_ck check (kind in ('warning', 'text_mute', 'voice_mute', 'trade_lock', 'suspension', 'permanent_ban')),
  reason core.i18n not null,
  active tstzrange not null,
  issued_by uuid,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.appeal (
  id uuid default uuidv7() not null,
  sanction_id uuid not null,
  body text not null,
  state text default 'pending' not null,
  constraint appeal_state_ck check (state in ('pending', 'upheld', 'overturned')),
  decided_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (sanction_id)
);
create table social.post (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  body text,
  media_id uuid,
  replay_id uuid,
  feature_id uuid,
  visibility text default 'public' not null,
  constraint post_visibility_ck check (visibility in ('public', 'friends', 'crew')),
  state text default 'visible' not null,
  constraint post_state_ck check (state in ('visible', 'held', 'removed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.post_reaction (
  post_id uuid not null,
  account_id uuid not null,
  kind text not null,
  constraint post_reaction_kind_ck check (kind in ('like', 'wow', 'funny', 'sad')),
  created_at timestamptz default now() not null,
  primary key (post_id, account_id)
);
create table social.post_comment (
  id uuid default uuidv7() not null,
  post_id uuid not null,
  account_id uuid not null,
  body text not null,
  state text default 'visible' not null,
  constraint post_comment_state_ck check (state in ('visible', 'held', 'removed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table social.share_link (
  id uuid default uuidv7() not null,
  code text not null,
  account_id uuid,
  target_kind text not null,
  target_id uuid,
  camera jsonb,
  opens integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table social.gift (
  id uuid default uuidv7() not null,
  from_id uuid not null,
  to_id uuid not null,
  item_id uuid,
  coin_amount bigint default 0 not null,
  constraint gift_coin_amount_ck check (coin_amount >= 0),
  message text,
  opened_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.feature_flag (
  id uuid default uuidv7() not null,
  code text not null,
  description text not null,
  is_enabled boolean default false not null,
  rules jsonb default '{}' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ops.experiment (
  id uuid default uuidv7() not null,
  code text not null,
  hypothesis text not null,
  variants jsonb not null,
  period tstzrange,
  winner text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ops.experiment_member (
  experiment_id uuid not null,
  account_id uuid not null,
  variant text not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (experiment_id, account_id)
);
create table ops.config (
  id uuid default uuidv7() not null,
  key text not null,
  version integer not null,
  value jsonb not null,
  changed_by uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (key, version)
);
create table ops.analytics_event (
  id uuid default uuidv7() not null,
  session_hash text not null,
  name text not null,
  at timestamptz not null,
  properties jsonb default '{}' not null,
  release_version text,
  admin_unit_code text,
  primary key (id, at)
) partition by range (at);
create table ops.analytics_event_default partition of ops.analytics_event default;
create table ops.metric_day (
  day date not null,
  code text not null,
  dimension text default '' not null,
  value numeric(20,4) not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (day, code, dimension)
);
create table ops.client_error (
  id uuid default uuidv7() not null,
  fingerprint text not null,
  message text not null,
  first_release text,
  last_release text,
  occurrences bigint default 0 not null,
  sessions bigint default 0 not null,
  state text default 'open' not null,
  constraint client_error_state_ck check (state in ('open', 'fixed', 'ignored')),
  last_seen_at timestamptz not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (fingerprint)
);
create table ops.client_error_sample (
  id uuid default uuidv7() not null,
  error_id uuid not null,
  device text,
  context jsonb not null,
  stack text,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table ops.perf_sample (
  id uuid default uuidv7() not null,
  session_hash text not null,
  at timestamptz not null,
  tile_id uuid,
  quality_code text,
  fps_p50 numeric(5,1),
  fps_p5 numeric(5,1),
  memory_mb integer,
  load_ms integer,
  gpu text,
  primary key (id, at)
) partition by range (at);
create table ops.perf_sample_default partition of ops.perf_sample default;
create table ops.support_ticket (
  id uuid default uuidv7() not null,
  account_id uuid,
  organisation_id uuid,
  topic text not null,
  constraint support_ticket_topic_ck check (topic in ('payment', 'account', 'bug', 'business', 'legal', 'idea', 'other')),
  title text not null,
  state text default 'open' not null,
  constraint support_ticket_state_ck check (state in ('open', 'waiting', 'solved', 'closed')),
  assignee_id uuid,
  priority smallint default 3 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.support_message (
  id uuid default uuidv7() not null,
  ticket_id uuid not null,
  author_id uuid,
  body text not null,
  file_id uuid,
  is_internal boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.job (
  id uuid default uuidv7() not null,
  kind text not null,
  payload jsonb not null,
  state text default 'queued' not null,
  constraint job_state_ck check (state in ('queued', 'running', 'done', 'failed', 'dead')),
  attempts smallint default 0 not null,
  run_after timestamptz default now() not null,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.schedule (
  id uuid default uuidv7() not null,
  code text not null,
  cron text not null,
  job_kind text not null,
  payload jsonb default '{}' not null,
  is_active boolean default true not null,
  last_run_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ops.rate_limit (
  scope text not null,
  subject text not null,
  bucket_start timestamptz not null,
  used integer default 0 not null,
  primary key (scope, subject, bucket_start)
);
create table ops.external_service (
  id uuid default uuidv7() not null,
  code text not null,
  name text not null,
  purpose text not null,
  monthly_quota bigint,
  monthly_budget bigint,
  constraint external_service_monthly_budget_ck check (monthly_budget >= 0),
  used bigint default 0 not null,
  is_healthy boolean default true not null,
  checked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ops.deployment (
  id uuid default uuidv7() not null,
  component text not null,
  version text not null,
  environment text not null,
  constraint deployment_environment_ck check (environment in ('staging', 'production')),
  deployed_by uuid,
  deployed_at timestamptz not null,
  rolled_back_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.maintenance (
  id uuid default uuidv7() not null,
  title core.i18n not null,
  period tstzrange not null,
  affects text[] not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.backup (
  id uuid default uuidv7() not null,
  target text not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  bytes bigint,
  storage_key text not null,
  restore_tested_at timestamptz,
  state text not null,
  constraint backup_state_ck check (state in ('running', 'done', 'failed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table ops.incident (
  id uuid default uuidv7() not null,
  title text not null,
  severity smallint not null,
  started_at timestamptz not null,
  resolved_at timestamptz,
  root_cause text,
  actions jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table pipe.attribution_line (
  id uuid default uuidv7() not null,
  release_id uuid not null,
  data_source_id uuid not null,
  body core.i18n not null,
  link text,
  sort integer default 0 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (release_id, data_source_id)
);
create table pipe.imagery_scene (
  id uuid default uuidv7() not null,
  dataset_id uuid not null,
  scene_code text not null,
  taken_at timestamptz not null,
  cloud_percent numeric(5,2),
  resolution_m numeric(6,2) not null,
  footprint geometry(MultiPolygon,4326) not null,
  file_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (scene_code)
);
create table geo.sport_ground (
  id uuid not null,
  sport_id uuid not null,
  shape geometry(MultiPolygon,4326) not null,
  surface_id uuid,
  heading_deg numeric(5,2),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table geo.ground_area (
  id uuid default uuidv7() not null,
  shape geometry(MultiPolygon,4326) not null,
  material_id uuid not null,
  layer_order smallint default 0 not null,
  tile_id uuid,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.range_rule (
  id uuid default uuidv7() not null,
  segment_id uuid not null,
  kind text not null,
  constraint range_rule_kind_ck check (kind in ('width', 'surface', 'level', 'flag', 'subclass')),
  value text not null,
  from_ratio real default 0 not null,
  to_ratio real default 1 not null,
  source_id uuid,
  source_ref text,
  confidence real,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (from_ratio >= 0 and to_ratio <= 1 and to_ratio > from_ratio),
  check (confidence between 0 and 1),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create table road.destination_sign (
  id uuid default uuidv7() not null,
  from_segment_id uuid not null,
  to_segment_id uuid not null,
  destination_unit_id uuid,
  body core.i18n not null,
  distance_km numeric(7,1),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table road.plate_format (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  pattern text not null,
  colours jsonb not null,
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table road.fleet_vehicle (
  id uuid default uuidv7() not null,
  operator_id uuid not null,
  vehicle_model_id uuid,
  fleet_number text not null,
  is_accessible boolean,
  in_service_from date,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (operator_id, fleet_number)
);
create table biz.brand (
  id uuid default uuidv7() not null,
  name core.i18n not null,
  organisation_id uuid,
  logo_media_id uuid,
  colours jsonb,
  wikidata_id text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (wikidata_id)
);
create table biz.shop_sign (
  id uuid default uuidv7() not null,
  branch_id uuid not null,
  facade_id uuid,
  body text not null,
  text_colour text not null,
  background text not null,
  width_m numeric(6,2),
  height_m numeric(5,2),
  is_lit boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table biz.oauth_grant (
  id uuid default uuidv7() not null,
  client_id uuid not null,
  account_id uuid not null,
  scopes text[] not null,
  token_hash text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (token_hash)
);
create table pay.tax_rate (
  id uuid default uuidv7() not null,
  code text not null,
  percent numeric(5,2) not null,
  effective tstzrange not null,
  legal_document_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code, effective)
);
create table game.stunt_zone (
  id uuid default uuidv7() not null,
  code text not null,
  kind text not null,
  constraint stunt_zone_kind_ck check (kind in ('ramp', 'boost', 'drift', 'loop', 'gap')),
  position geometry(PointZ,4326) not null,
  heading_deg numeric(5,2) not null,
  asset_id uuid,
  score_rule jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.stunt_score (
  zone_id uuid not null,
  player_id uuid not null,
  best_score numeric(12,2) not null,
  replay_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (zone_id, player_id)
);
create table game.map_marker (
  id uuid default uuidv7() not null,
  player_id uuid not null,
  location geometry(Point,4326) not null,
  label text,
  colour text,
  is_shared_with_party boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id)
);
create table game.metro_design (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  stop_area_id uuid,
  hall text not null,
  constraint metro_design_hall_ck check (hall in ('columns', 'arches', 'single_vault')),
  colours jsonb not null,
  asset_id uuid,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table game.parked_vehicle_rule (
  id uuid default uuidv7() not null,
  admin_unit_id uuid,
  road_class text not null,
  share real not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (admin_unit_id, road_class)
);
create table ai.provider (
  id uuid default uuidv7() not null,
  code text not null,
  name text not null,
  kind text not null,
  constraint provider_kind_ck check (kind in ('cloud', 'local')),
  service_id uuid,
  base_url text,
  sends_data_abroad boolean default true not null,
  state text default 'active' not null,
  constraint provider_state_ck check (state in ('active', 'disabled', 'retired')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  unique (service_id),
  check (kind = 'cloud' or not sends_data_abroad)
);
create table ai.model (
  id uuid default uuidv7() not null,
  provider_id uuid not null,
  code text not null,
  name text not null,
  task text not null,
  constraint model_task_ck check (task in ('text', 'vision', 'speech', 'recognition', 'translation', 'embedding', 'moderation')),
  modalities text[] not null,
  context_tokens integer,
  max_output_tokens integer,
  input_usd_per_million numeric(12,6),
  output_usd_per_million numeric(12,6),
  supports_tools boolean default false not null,
  supports_streaming boolean default false not null,
  is_enabled boolean default true not null,
  sort integer default 100 not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (context_tokens > 0 and max_output_tokens > 0),
  check (input_usd_per_million >= 0 and output_usd_per_million >= 0)
);
create table ai.model_version (
  id uuid default uuidv7() not null,
  model_id uuid not null,
  version text not null,
  dimensions integer,
  is_current boolean default false not null,
  file_id uuid,
  released_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (model_id, version),
  check (dimensions between 32 and 4096),
  check (retired_at is null or released_at is null or retired_at >= released_at)
);
create table ai.route (
  id uuid default uuidv7() not null,
  code text not null,
  name text not null,
  task text not null,
  constraint route_task_ck check (task in ('text', 'vision', 'speech', 'recognition', 'translation', 'embedding', 'moderation')),
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ai.route_step (
  id uuid default uuidv7() not null,
  route_id uuid not null,
  seq smallint not null,
  model_id uuid not null,
  max_latency_ms integer,
  max_cost_usd numeric(14,8),
  condition jsonb default '{}' not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (route_id, seq),
  check (seq >= 1),
  check (max_latency_ms > 0 and max_cost_usd >= 0)
);
create table ai.prompt (
  id uuid default uuidv7() not null,
  code text not null,
  name text not null,
  route_id uuid not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code)
);
create table ai.prompt_version (
  id uuid default uuidv7() not null,
  prompt_id uuid not null,
  number integer not null,
  system_text text,
  user_text text not null,
  output_schema jsonb,
  made_by uuid,
  published_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (prompt_id, number),
  check (number >= 1)
);
create table ai.call (
  id uuid default uuidv7() not null,
  at timestamptz default now() not null,
  account_id uuid,
  organisation_id uuid,
  model_version_id uuid not null,
  prompt_version_id uuid,
  task text not null,
  constraint call_task_ck check (task in ('text', 'vision', 'speech', 'recognition', 'translation', 'embedding', 'moderation')),
  input_hash bytea not null,
  input_summary text,
  output_text text,
  output jsonb,
  tokens_in integer default 0 not null,
  tokens_out integer default 0 not null,
  cost_usd numeric(14,8) default 0 not null,
  latency_ms integer,
  state text not null,
  constraint call_state_ck check (state in ('ok', 'error', 'timeout', 'blocked')),
  trace_id text,
  primary key (id, at),
  check (octet_length(input_hash) = 32),
  check (tokens_in >= 0 and tokens_out >= 0 and cost_usd >= 0 and latency_ms >= 0)
) partition by range (at);
create table ai.call_default partition of ai.call default;
create table ai.usage_day (
  account_id uuid not null,
  model_id uuid not null,
  day date not null,
  tokens_in bigint default 0 not null,
  tokens_out bigint default 0 not null,
  calls integer default 0 not null,
  cost_usd numeric(14,8) default 0 not null,
  primary key (account_id, model_id, day)
);
create table ai.result_cache (
  input_hash bytea not null,
  model_version_id uuid not null,
  output jsonb not null,
  hits integer default 0 not null,
  last_hit_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz default now() not null,
  primary key (input_hash, model_version_id),
  check (octet_length(input_hash) = 32),
  check (expires_at > created_at)
);
create table ai.translation (
  id uuid default uuidv7() not null,
  source_hash bytea not null,
  source_language_id uuid not null,
  target_language_id uuid not null,
  model_version_id uuid,
  source_text text not null,
  target_text text not null,
  confidence real,
  reviewed_by uuid,
  reviewed_at timestamptz,
  hits integer default 0 not null,
  last_hit_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (octet_length(source_hash) = 32),
  check (source_language_id <> target_language_id),
  check (confidence between 0 and 1),
  check ((reviewed_by is null) = (reviewed_at is null))
);
create table ai.translation_job (
  id uuid default uuidv7() not null,
  target_table text not null,
  target_id uuid not null,
  target_column text not null,
  source_language_id uuid not null,
  target_language_id uuid not null,
  state text default 'pending' not null,
  constraint translation_job_state_ck check (state in ('pending', 'running', 'review', 'done', 'failed', 'cancelled')),
  translation_id uuid,
  error text,
  finished_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (source_language_id <> target_language_id),
  check (state <> 'done' or translation_id is not null)
);
create table ai.text_embedding (
  id uuid default uuidv7() not null,
  feature_id uuid,
  source_kind text not null,
  constraint text_embedding_source_kind_ck check (source_kind in ('feature', 'heritage', 'attraction', 'branch', 'event', 'review', 'article')),
  source_id uuid not null,
  language_id uuid not null,
  chunk_no integer default 0 not null,
  chunk_text text not null,
  text_hash bytea not null,
  model_version_id uuid not null,
  embedding vector(1024) not null,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (source_kind, source_id, language_id, chunk_no, model_version_id),
  check (chunk_no >= 0),
  check (length(chunk_text) > 0),
  check (octet_length(text_hash) = 32)
);
create table ai.image_embedding (
  id uuid default uuidv7() not null,
  media_id uuid not null,
  feature_id uuid,
  model_version_id uuid not null,
  embedding vector(768) not null,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (media_id, model_version_id)
);
create table ai.embedding_job (
  id uuid default uuidv7() not null,
  model_version_id uuid not null,
  target text not null,
  constraint embedding_job_target_ck check (target in ('text', 'image')),
  state text default 'pending' not null,
  constraint embedding_job_state_ck check (state in ('pending', 'running', 'done', 'failed')),
  rows_total bigint,
  rows_done bigint default 0 not null,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (rows_done >= 0 and rows_done <= rows_total)
);
create table asset.signing_key (
  id uuid default uuidv7() not null,
  code text not null,
  public_key bytea not null,
  valid_from timestamptz default now() not null,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (octet_length(public_key) = 32)
);
create table asset.offline_pack (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  kind text not null,
  constraint offline_pack_kind_ck check (kind in ('base', 'country', 'region', 'city', 'heritage_site', 'tour', 'language')),
  admin_unit_id uuid,
  heritage_object_id uuid,
  tour_id uuid,
  language_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (kind not in ('country','region','city') or admin_unit_id is not null),
  check (kind <> 'heritage_site' or heritage_object_id is not null),
  check (kind <> 'tour' or tour_id is not null),
  check (kind <> 'language' or language_id is not null)
);
create table asset.offline_pack_language (
  pack_id uuid not null,
  language_id uuid not null,
  created_at timestamptz default now() not null,
  primary key (pack_id, language_id)
);
create table asset.offline_pack_version (
  id uuid default uuidv7() not null,
  pack_id uuid not null,
  number integer not null,
  map_release_id uuid,
  bytes bigint not null,
  file_count integer not null,
  manifest_file_id uuid not null,
  manifest_sha256 bytea not null,
  signing_key_id uuid,
  signature bytea,
  delta_from_id uuid,
  published_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (pack_id, number),
  check (number > 0 and bytes >= 0 and file_count >= 0),
  check (octet_length(manifest_sha256) = 32),
  check (octet_length(signature) = 64),
  check ((signature is null) = (signing_key_id is null)),
  check (published_at is null or signature is not null),
  check (retired_at >= published_at),
  check (delta_from_id <> id)
);
create table asset.offline_pack_file (
  version_id uuid not null,
  file_id uuid not null,
  path text not null,
  tier smallint not null,
  is_required boolean default true not null,
  created_at timestamptz default now() not null,
  primary key (version_id, file_id),
  unique (version_id, path),
  check (tier between 1 and 3)
);
create table asset.offline_download (
  id uuid default uuidv7() not null,
  started_at timestamptz default now() not null,
  version_id uuid not null,
  account_id uuid,
  device_id uuid,
  state text default 'started' not null,
  constraint offline_download_state_ck check (state in ('started', 'completed', 'failed', 'aborted')),
  bytes bigint default 0 not null,
  finished_at timestamptz,
  primary key (id, started_at),
  check (bytes >= 0),
  check (finished_at >= started_at)
) partition by range (started_at);
create table asset.offline_download_default partition of asset.offline_download default;
create table tour.ar_anchor (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  provider text not null,
  constraint ar_anchor_provider_ck check (provider in ('arcore_cloud', 'arcore_geospatial', 'arkit', 'marker')),
  anchor_code text not null,
  position geometry(PointZ,4326) not null,
  heading_deg numeric(5,2),
  data jsonb default '{}' not null,
  expires_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (provider, anchor_code)
);
create table tour.ar_overlay (
  id uuid default uuidv7() not null,
  feature_id uuid not null,
  anchor_id uuid,
  kind text not null,
  constraint ar_overlay_kind_ck check (kind in ('info_card', 'historic_photo', 'model', 'reconstruction', 'audio', 'measure')),
  title core.i18n not null,
  body core.i18n,
  media_id uuid,
  asset_id uuid,
  hypothesis_id uuid,
  local_position real[] default '{0,0,0}' not null,
  constraint ar_overlay_local_position_ck check (cardinality(local_position) = 3),
  local_rotation real[] default '{0,0,0,1}' not null,
  constraint ar_overlay_local_rotation_ck check (cardinality(local_rotation) = 4),
  scale real default 1 not null,
  shown tstzrange,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  check (scale > 0),
  check (kind not in ('historic_photo','audio') or media_id is not null),
  check (kind <> 'model' or asset_id is not null),
  check (kind <> 'reconstruction' or (asset_id is not null and hypothesis_id is not null))
);
create table tour.ar_challenge (
  id uuid default uuidv7() not null,
  code text not null,
  feature_id uuid not null,
  anchor_id uuid,
  title core.i18n not null,
  clue core.i18n not null,
  hint core.i18n,
  kind text not null,
  constraint ar_challenge_kind_ck check (kind in ('riddle', 'object_hunt', 'reconstruction_quiz', 'photo_spot', 'period_guess')),
  difficulty text not null,
  constraint ar_challenge_difficulty_ck check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  period_id uuid,
  position geometry(PointZ,4326) not null,
  trigger_radius_m numeric(6,1) default 50 not null,
  time_limit_s integer,
  answer jsonb not null,
  xp integer default 50 not null,
  item_id uuid,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (trigger_radius_m > 0 and xp >= 0),
  check (time_limit_s > 0)
);
create table tour.ar_challenge_run (
  id uuid default uuidv7() not null,
  challenge_id uuid not null,
  account_id uuid not null,
  location geometry(Point,4326) not null,
  duration_s integer not null,
  score smallint not null,
  is_hint_used boolean default false not null,
  photo_media_id uuid,
  xp_entry_id uuid,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (challenge_id, account_id),
  unique (xp_entry_id),
  check (duration_s >= 0),
  check (score between 0 and 100)
);
create table tour.ar_session (
  id uuid default uuidv7() not null,
  host_id uuid not null,
  feature_id uuid,
  kind text not null,
  constraint ar_session_kind_ck check (kind in ('solo', 'group')),
  join_code text,
  max_members smallint default 1 not null,
  ended_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (join_code),
  check (max_members between 1 and 20),
  check ((kind = 'group' and join_code is not null and max_members > 1) or (kind = 'solo' and join_code is null and max_members = 1))
);
create table tour.ar_session_member (
  session_id uuid not null,
  account_id uuid not null,
  joined_at timestamptz default now() not null,
  left_at timestamptz,
  primary key (session_id, account_id),
  check (left_at >= joined_at)
);
create table iam.notification_topic (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  description core.i18n,
  is_on_by_default boolean default true not null,
  is_critical boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (is_on_by_default or not is_critical)
);
create table iam.notification_template (
  id uuid default uuidv7() not null,
  topic_id uuid not null,
  code text not null,
  channels text[] not null,
  priority smallint default 5 not null,
  is_active boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (priority between 1 and 10),
  check (cardinality(channels) > 0 and channels <@ array['push','telegram','sms','email','in_app'])
);
create table iam.notification_template_version (
  id uuid default uuidv7() not null,
  template_id uuid not null,
  number integer not null,
  title core.i18n not null,
  body core.i18n not null,
  short_body core.i18n,
  link_template text,
  published_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (template_id, number),
  check (number > 0)
);
create table iam.notification_preference (
  account_id uuid not null,
  topic_id uuid not null,
  channel text not null,
  constraint notification_preference_channel_ck check (channel in ('push', 'telegram', 'sms', 'email', 'in_app')),
  is_enabled boolean not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (account_id, topic_id, channel)
);
create table iam.quiet_hours (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  time_zone text default 'Asia/Tashkent' not null,
  starts_at time default '22:00' not null,
  ends_at time default '08:00' not null,
  weekdays integer[] default '{1,2,3,4,5,6,7}' not null,
  is_enabled boolean default true not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id),
  check (starts_at <> ends_at),
  check (cardinality(weekdays) > 0 and weekdays <@ array[1,2,3,4,5,6,7])
);
create table iam.notification_delivery (
  id uuid default uuidv7() not null,
  queued_at timestamptz default now() not null,
  notification_id uuid not null,
  channel text not null,
  constraint notification_delivery_channel_ck check (channel in ('push', 'telegram', 'sms', 'email', 'in_app')),
  service_id uuid,
  external_id text,
  state text default 'queued' not null,
  constraint notification_delivery_state_ck check (state in ('queued', 'held', 'sent', 'delivered', 'bounced', 'failed', 'clicked')),
  hold_until timestamptz,
  attempt smallint default 1 not null,
  cost bigint default 0 not null,
  constraint notification_delivery_cost_ck check (cost >= 0),
  error text,
  delivered_at timestamptz,
  opened_at timestamptz,
  primary key (id, queued_at),
  check (attempt >= 1),
  check (state <> 'held' or hold_until is not null)
) partition by range (queued_at);
create table iam.notification_delivery_default partition of iam.notification_delivery default;
create table iam.notification_bounce (
  id uuid default uuidv7() not null,
  account_id uuid,
  channel text not null,
  constraint notification_bounce_channel_ck check (channel in ('push', 'telegram', 'sms', 'email')),
  address_hash text not null,
  kind text not null,
  constraint notification_bounce_kind_ck check (kind in ('hard', 'soft', 'complaint')),
  service_id uuid,
  error text,
  created_at timestamptz default now() not null,
  primary key (id)
);
create table iam.mfa_method (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  kind text not null,
  constraint mfa_method_kind_ck check (kind in ('totp', 'passkey', 'backup_codes', 'sms')),
  label text default '' not null,
  state text default 'pending' not null,
  constraint mfa_method_state_ck check (state in ('pending', 'active', 'disabled')),
  secret_encrypted bytea,
  credential_id bytea,
  public_key bytea,
  sign_count bigint default 0 not null,
  transports text[],
  enrolled_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, kind, label),
  unique (credential_id),
  check (kind <> 'totp' or secret_encrypted is not null),
  check (kind <> 'passkey' or (credential_id is not null and public_key is not null)),
  check (state <> 'active' or enrolled_at is not null),
  check (sign_count >= 0)
);
create table iam.mfa_backup_code (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  code_hash bytea not null,
  used_at timestamptz,
  created_at timestamptz default now() not null,
  primary key (id),
  unique (account_id, code_hash)
);
create table iam.mfa_challenge (
  id uuid default uuidv7() not null,
  account_id uuid not null,
  session_id uuid,
  method_id uuid,
  purpose text not null,
  constraint mfa_challenge_purpose_ck check (purpose in ('login', 'payment', 'admin', 'security_change')),
  challenge bytea,
  attempts smallint default 0 not null,
  expires_at timestamptz default now()+interval'5minutes' not null,
  completed_at timestamptz,
  created_at timestamptz default now() not null,
  primary key (id),
  check (attempts between 0 and 5),
  check (completed_at is null or completed_at <= expires_at)
);
create table ops.event_type (
  id uuid default uuidv7() not null,
  code text not null,
  name core.i18n not null,
  payload_schema jsonb,
  retention interval default '90 days' not null,
  is_retired boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (code),
  check (code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+\.v[0-9]+$')
);
create table ops.event_outbox (
  id uuid default uuidv7() not null,
  event_type_id uuid not null,
  subject_kind text not null,
  subject_id uuid,
  payload jsonb not null,
  headers jsonb default '{}' not null,
  trace_id text,
  run_after timestamptz default now() not null,
  locked_until timestamptz,
  attempts smallint default 0 not null,
  last_error text,
  created_at timestamptz default now() not null,
  primary key (id),
  check (attempts >= 0)
);
create table ops.event_log (
  id uuid default uuidv7() not null,
  published_at timestamptz default now() not null,
  event_type_id uuid not null,
  subject_kind text not null,
  subject_id uuid,
  payload jsonb not null,
  headers jsonb default '{}' not null,
  trace_id text,
  primary key (id, published_at)
) partition by range (published_at);
create table ops.event_log_default partition of ops.event_log default;
alter table core.code_value add constraint code_value_list_id_fk foreign key (list_id) references core.code_list (id);
alter table core.code_value add constraint code_value_parent_id_fk foreign key (parent_id) references core.code_value (id);
alter table core.legal_constant add constraint legal_constant_unit_id_fk foreign key (unit_id) references core.unit (id);
alter table core.legal_constant add constraint legal_constant_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table pipe.dataset add constraint dataset_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table pipe.dataset_release add constraint dataset_release_dataset_id_fk foreign key (dataset_id) references pipe.dataset (id);
alter table pipe.download_file add constraint download_file_release_id_fk foreign key (release_id) references pipe.dataset_release (id);
alter table pipe.layer add constraint layer_quality_tier_id_fk foreign key (quality_tier_id) references core.quality_tier (id);
alter table pipe.layer_dataset add constraint layer_dataset_layer_id_fk foreign key (layer_id) references pipe.layer (id);
alter table pipe.layer_dataset add constraint layer_dataset_dataset_id_fk foreign key (dataset_id) references pipe.dataset (id);
alter table pipe.import_run add constraint import_run_release_id_fk foreign key (release_id) references pipe.dataset_release (id);
alter table pipe.import_run add constraint import_run_layer_id_fk foreign key (layer_id) references pipe.layer (id);
alter table pipe.import_error add constraint import_error_import_run_id_fk foreign key (import_run_id) references pipe.import_run (id);
alter table pipe.source_record add constraint source_record_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table pipe.source_record add constraint source_record_dataset_id_fk foreign key (dataset_id) references pipe.dataset (id);
alter table pipe.source_record add constraint source_record_first_import_id_fk foreign key (first_import_id) references pipe.import_run (id);
alter table pipe.source_record add constraint source_record_last_import_id_fk foreign key (last_import_id) references pipe.import_run (id);
alter table pipe.feature_match add constraint feature_match_kept_record_id_fk foreign key (kept_record_id) references pipe.source_record (id);
alter table pipe.feature_match add constraint feature_match_merged_record_id_fk foreign key (merged_record_id) references pipe.source_record (id);
alter table pipe.feature_match add constraint feature_match_decided_by_fk foreign key (decided_by) references iam.account (id);
alter table pipe.field_provenance add constraint field_provenance_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table pipe.field_provenance add constraint field_provenance_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table pipe.validation_rule add constraint validation_rule_layer_id_fk foreign key (layer_id) references pipe.layer (id);
alter table pipe.validation_result add constraint validation_result_rule_id_fk foreign key (rule_id) references pipe.validation_rule (id);
alter table pipe.validation_result add constraint validation_result_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table pipe.validation_result add constraint validation_result_build_id_fk foreign key (build_id) references pipe.build (id);
alter table pipe.validation_result add constraint validation_result_resolved_by_fk foreign key (resolved_by) references iam.account (id);
alter table pipe.build add constraint build_triggered_by_fk foreign key (triggered_by) references iam.account (id);
alter table pipe.build_step add constraint build_step_build_id_fk foreign key (build_id) references pipe.build (id);
alter table pipe.release add constraint release_build_id_fk foreign key (build_id) references pipe.build (id);
alter table pipe.release add constraint release_published_by_fk foreign key (published_by) references iam.account (id);
alter table pipe.release_area add constraint release_area_release_id_fk foreign key (release_id) references pipe.release (id);
alter table pipe.release_area add constraint release_area_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table pipe.release_area add constraint release_area_quality_tier_id_fk foreign key (quality_tier_id) references core.quality_tier (id);
alter table pipe.release_area add constraint release_area_reviewed_by_fk foreign key (reviewed_by) references iam.account (id);
alter table pipe.feature_revision add constraint feature_revision_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table pipe.feature_revision add constraint feature_revision_changed_by_fk foreign key (changed_by) references iam.account (id);
alter table pipe.feature_revision add constraint feature_revision_import_run_id_fk foreign key (import_run_id) references pipe.import_run (id);
alter table pipe.feature_revision add constraint feature_revision_suggestion_id_fk foreign key (suggestion_id) references pipe.edit_suggestion (id);
alter table pipe.edit_suggestion add constraint edit_suggestion_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table pipe.edit_suggestion add constraint edit_suggestion_account_id_fk foreign key (account_id) references iam.account (id);
alter table pipe.edit_suggestion add constraint edit_suggestion_duplicate_of_fk foreign key (duplicate_of) references pipe.edit_suggestion (id);
alter table pipe.suggestion_evidence add constraint suggestion_evidence_suggestion_id_fk foreign key (suggestion_id) references pipe.edit_suggestion (id);
alter table pipe.suggestion_evidence add constraint suggestion_evidence_media_id_fk foreign key (media_id) references asset.media (id);
alter table pipe.suggestion_review add constraint suggestion_review_suggestion_id_fk foreign key (suggestion_id) references pipe.edit_suggestion (id);
alter table pipe.suggestion_review add constraint suggestion_review_reviewer_id_fk foreign key (reviewer_id) references iam.account (id);
alter table pipe.contributor_score add constraint contributor_score_account_id_fk foreign key (account_id) references iam.account (id);
alter table pipe.contribution_reward add constraint contribution_reward_suggestion_id_fk foreign key (suggestion_id) references pipe.edit_suggestion (id);
alter table pipe.contribution_reward add constraint contribution_reward_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
alter table pipe.contribution_reward add constraint contribution_reward_item_id_fk foreign key (item_id) references game.item (id);
alter table geo.feature add constraint feature_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table geo.feature add constraint feature_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table geo.feature add constraint feature_quality_tier_id_fk foreign key (quality_tier_id) references core.quality_tier (id);
alter table geo.feature add constraint feature_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.feature_name add constraint feature_name_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table geo.feature_name add constraint feature_name_language_id_fk foreign key (language_id) references core.language (id);
alter table geo.feature_tag add constraint feature_tag_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table geo.feature_link add constraint feature_link_from_id_fk foreign key (from_id) references geo.feature (id);
alter table geo.feature_link add constraint feature_link_to_id_fk foreign key (to_id) references geo.feature (id);
alter table geo.admin_unit add constraint admin_unit_parent_id_fk foreign key (parent_id) references geo.admin_unit (id);
alter table geo.admin_unit add constraint admin_unit_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.admin_unit_code add constraint admin_unit_code_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table geo.street add constraint street_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table geo.street add constraint street_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.address add constraint address_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table geo.address add constraint address_street_id_fk foreign key (street_id) references geo.street (id);
alter table geo.address add constraint address_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.feature_address add constraint feature_address_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table geo.feature_address add constraint feature_address_address_id_fk foreign key (address_id) references geo.address (id);
alter table geo.parcel add constraint parcel_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.parcel add constraint parcel_land_use_id_fk foreign key (land_use_id) references core.code_value (id);
alter table geo.parcel add constraint parcel_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.land_use_area add constraint land_use_area_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.land_use_area add constraint land_use_area_use_id_fk foreign key (use_id) references core.code_value (id);
alter table geo.land_cover_area add constraint land_cover_area_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table geo.land_cover_area add constraint land_cover_area_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.water_body add constraint water_body_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.waterway add constraint waterway_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.green_area add constraint green_area_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.tree_species add constraint tree_species_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table geo.tree add constraint tree_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.tree add constraint tree_species_id_fk foreign key (species_id) references geo.tree_species (id);
alter table geo.planting_rule add constraint planting_rule_species_id_fk foreign key (species_id) references geo.tree_species (id);
alter table geo.elevation_layer add constraint elevation_layer_dataset_id_fk foreign key (dataset_id) references pipe.dataset (id);
alter table geo.elevation_tile add constraint elevation_tile_layer_id_fk foreign key (layer_id) references geo.elevation_layer (id);
alter table geo.elevation_tile add constraint elevation_tile_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table geo.elevation_tile add constraint elevation_tile_file_id_fk foreign key (file_id) references asset.file (id);
alter table geo.terrain_edit add constraint terrain_edit_build_id_fk foreign key (build_id) references pipe.build (id);
alter table geo.tile add constraint tile_parent_id_fk foreign key (parent_id) references geo.tile (id);
alter table geo.poi add constraint poi_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.poi add constraint poi_category_id_fk foreign key (category_id) references biz.category (id);
alter table geo.poi add constraint poi_building_id_fk foreign key (building_id) references bld.building (id);
alter table geo.poi add constraint poi_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table geo.poi add constraint poi_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table geo.street_object add constraint street_object_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.street_object add constraint street_object_type_id_fk foreign key (type_id) references core.code_value (id);
alter table geo.street_object add constraint street_object_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table geo.street_light add constraint street_light_id_fk foreign key (id) references geo.street_object (id) on delete cascade;
alter table geo.search_entry add constraint search_entry_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table geo.search_entry add constraint search_entry_address_id_fk foreign key (address_id) references geo.address (id);
alter table geo.search_entry add constraint search_entry_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table bld.family add constraint family_default_roof_id_fk foreign key (default_roof_id) references core.code_value (id);
alter table bld.family add constraint family_facade_style_id_fk foreign key (facade_style_id) references bld.facade_style (id);
alter table bld.family_rule add constraint family_rule_family_id_fk foreign key (family_id) references bld.family (id);
alter table bld.family_rule add constraint family_rule_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table bld.building add constraint building_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table bld.building add constraint building_family_id_fk foreign key (family_id) references bld.family (id);
alter table bld.building add constraint building_use_id_fk foreign key (use_id) references core.code_value (id);
alter table bld.building add constraint building_parcel_id_fk foreign key (parcel_id) references geo.parcel (id);
alter table bld.height_estimate add constraint height_estimate_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.height_estimate add constraint height_estimate_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table bld.building_part add constraint building_part_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table bld.building_part add constraint building_part_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.building_solid add constraint building_solid_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.building_solid add constraint building_solid_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.surface add constraint surface_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.surface add constraint surface_parent_id_fk foreign key (parent_id) references bld.surface (id);
alter table bld.surface add constraint surface_material_id_fk foreign key (material_id) references asset.material (id);
alter table bld.roof add constraint roof_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.roof add constraint roof_shape_id_fk foreign key (shape_id) references core.code_value (id);
alter table bld.roof add constraint roof_material_id_fk foreign key (material_id) references asset.material (id);
alter table bld.roof add constraint roof_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.appearance add constraint appearance_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.appearance add constraint appearance_facade_style_id_fk foreign key (facade_style_id) references bld.facade_style (id);
alter table bld.appearance add constraint appearance_wall_material_id_fk foreign key (wall_material_id) references asset.material (id);
alter table bld.appearance add constraint appearance_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.facade_style add constraint facade_style_ornament_id_fk foreign key (ornament_id) references asset.ornament (id);
alter table bld.facade add constraint facade_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.facade add constraint facade_photo_reference_id_fk foreign key (photo_reference_id) references capture.photo_reference (id);
alter table bld.facade add constraint facade_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.facade_element add constraint facade_element_facade_id_fk foreign key (facade_id) references bld.facade (id);
alter table bld.facade_element add constraint facade_element_kind_id_fk foreign key (kind_id) references core.code_value (id);
alter table bld.facade_element add constraint facade_element_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table bld.entrance add constraint entrance_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.entrance add constraint entrance_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.building_use add constraint building_use_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.building_use add constraint building_use_use_id_fk foreign key (use_id) references core.code_value (id);
alter table bld.building_use add constraint building_use_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.unit add constraint unit_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.risk add constraint risk_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.risk add constraint risk_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table bld.building_operation add constraint building_operation_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.building_operation add constraint building_operation_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table bld.structure add constraint structure_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table bld.landmark add constraint landmark_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table bld.landmark add constraint landmark_category_id_fk foreign key (category_id) references core.code_value (id);
alter table bld.landmark add constraint landmark_quality_tier_id_fk foreign key (quality_tier_id) references core.quality_tier (id);
alter table bld.landmark add constraint landmark_card_media_id_fk foreign key (card_media_id) references asset.media (id);
alter table bld.landmark_part add constraint landmark_part_landmark_id_fk foreign key (landmark_id) references bld.landmark (id);
alter table bld.landmark_part add constraint landmark_part_material_id_fk foreign key (material_id) references asset.material (id);
alter table bld.landmark_fact add constraint landmark_fact_landmark_id_fk foreign key (landmark_id) references bld.landmark (id);
alter table bld.interior add constraint interior_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table bld.interior add constraint interior_building_id_fk foreign key (building_id) references bld.building (id);
alter table bld.interior add constraint interior_rule_id_fk foreign key (rule_id) references bld.interior_rule (id);
alter table bld.interior add constraint interior_asset_version_id_fk foreign key (asset_version_id) references asset.version (id);
alter table bld.interior_rule add constraint interior_rule_use_id_fk foreign key (use_id) references core.code_value (id);
alter table bld.floor add constraint floor_interior_id_fk foreign key (interior_id) references bld.interior (id);
alter table bld.room add constraint room_floor_id_fk foreign key (floor_id) references bld.floor (id);
alter table bld.room add constraint room_use_id_fk foreign key (use_id) references core.code_value (id);
alter table bld.room add constraint room_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table bld.wall add constraint wall_floor_id_fk foreign key (floor_id) references bld.floor (id);
alter table bld.wall add constraint wall_material_id_fk foreign key (material_id) references asset.material (id);
alter table bld.opening add constraint opening_wall_id_fk foreign key (wall_id) references bld.wall (id);
alter table bld.opening add constraint opening_room_a_id_fk foreign key (room_a_id) references bld.room (id);
alter table bld.opening add constraint opening_room_b_id_fk foreign key (room_b_id) references bld.room (id);
alter table bld.vertical_link add constraint vertical_link_interior_id_fk foreign key (interior_id) references bld.interior (id);
alter table bld.vertical_link add constraint vertical_link_from_floor_id_fk foreign key (from_floor_id) references bld.floor (id);
alter table bld.vertical_link add constraint vertical_link_to_floor_id_fk foreign key (to_floor_id) references bld.floor (id);
alter table bld.furniture_type add constraint furniture_type_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table bld.furniture add constraint furniture_room_id_fk foreign key (room_id) references bld.room (id);
alter table bld.furniture add constraint furniture_type_id_fk foreign key (type_id) references bld.furniture_type (id);
alter table bld.interior_measurement add constraint interior_measurement_interior_id_fk foreign key (interior_id) references bld.interior (id);
alter table bld.interior_measurement add constraint interior_measurement_photo_reference_id_fk foreign key (photo_reference_id) references capture.photo_reference (id);
alter table bld.waypoint add constraint waypoint_floor_id_fk foreign key (floor_id) references bld.floor (id);
alter table bld.waypoint_link add constraint waypoint_link_from_id_fk foreign key (from_id) references bld.waypoint (id);
alter table bld.waypoint_link add constraint waypoint_link_to_id_fk foreign key (to_id) references bld.waypoint (id);
alter table asset.asset add constraint asset_current_version_id_fk foreign key (current_version_id) references asset.version (id);
alter table asset.version add constraint version_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table asset.version add constraint version_made_by_fk foreign key (made_by) references iam.account (id);
alter table asset.version add constraint version_approved_by_fk foreign key (approved_by) references iam.account (id);
alter table asset.lod add constraint lod_version_id_fk foreign key (version_id) references asset.version (id);
alter table asset.lod add constraint lod_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.material add constraint material_texture_id_fk foreign key (texture_id) references asset.texture (id);
alter table asset.texture add constraint texture_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table asset.texture add constraint texture_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.ornament add constraint ornament_period_id_fk foreign key (period_id) references hrt.period (id);
alter table asset.ornament add constraint ornament_texture_id_fk foreign key (texture_id) references asset.texture (id);
alter table asset.animation add constraint animation_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table asset.animation add constraint animation_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.sound add constraint sound_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table asset.sound add constraint sound_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.music_track add constraint music_track_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.radio_station add constraint radio_station_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table asset.radio_item add constraint radio_item_station_id_fk foreign key (station_id) references asset.radio_station (id);
alter table asset.radio_item add constraint radio_item_track_id_fk foreign key (track_id) references asset.music_track (id);
alter table asset.radio_item add constraint radio_item_creative_id_fk foreign key (creative_id) references biz.ad_creative (id);
alter table asset.speech_pack add constraint speech_pack_language_id_fk foreign key (language_id) references core.language (id);
alter table asset.speech_pack add constraint speech_pack_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.media add constraint media_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.media add constraint media_uploaded_by_fk foreign key (uploaded_by) references iam.account (id);
alter table asset.feature_media add constraint feature_media_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table asset.feature_media add constraint feature_media_media_id_fk foreign key (media_id) references asset.media (id);
alter table asset.placement add constraint placement_asset_version_id_fk foreign key (asset_version_id) references asset.version (id);
alter table asset.placement add constraint placement_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table asset.tileset add constraint tileset_release_id_fk foreign key (release_id) references pipe.release (id);
alter table asset.tileset add constraint tileset_layer_id_fk foreign key (layer_id) references pipe.layer (id);
alter table asset.tile_content add constraint tile_content_tileset_id_fk foreign key (tileset_id) references asset.tileset (id);
alter table asset.tile_content add constraint tile_content_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table asset.tile_content add constraint tile_content_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.splat add constraint splat_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table asset.splat add constraint splat_version_id_fk foreign key (version_id) references asset.version (id);
alter table asset.point_cloud add constraint point_cloud_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table asset.point_cloud add constraint point_cloud_capture_session_id_fk foreign key (capture_session_id) references capture.session (id);
alter table asset.point_cloud add constraint point_cloud_file_id_fk foreign key (file_id) references asset.file (id);
alter table capture.project add constraint project_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table capture.project add constraint project_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table capture.project add constraint project_target_tier_id_fk foreign key (target_tier_id) references core.quality_tier (id);
alter table capture.project add constraint project_lead_id_fk foreign key (lead_id) references iam.account (id);
alter table capture.permit add constraint permit_project_id_fk foreign key (project_id) references capture.project (id);
alter table capture.permit add constraint permit_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table capture.permit add constraint permit_file_id_fk foreign key (file_id) references asset.file (id);
alter table capture.restricted_zone add constraint restricted_zone_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table capture.grid_cell add constraint grid_cell_project_id_fk foreign key (project_id) references capture.project (id);
alter table capture.session add constraint session_project_id_fk foreign key (project_id) references capture.project (id);
alter table capture.session add constraint session_cell_id_fk foreign key (cell_id) references capture.grid_cell (id);
alter table capture.session add constraint session_device_id_fk foreign key (device_id) references capture.device (id);
alter table capture.session add constraint session_permit_id_fk foreign key (permit_id) references capture.permit (id);
alter table capture.session add constraint session_operator_id_fk foreign key (operator_id) references iam.account (id);
alter table capture.frame add constraint frame_session_id_fk foreign key (session_id) references capture.session (id);
alter table capture.frame add constraint frame_media_id_fk foreign key (media_id) references asset.media (id);
alter table capture.control_point add constraint control_point_project_id_fk foreign key (project_id) references capture.project (id);
alter table capture.photo_reference add constraint photo_reference_media_id_fk foreign key (media_id) references asset.media (id);
alter table capture.photo_reference add constraint photo_reference_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table capture.detection add constraint detection_frame_id_fk foreign key (frame_id) references capture.frame (id);
alter table capture.detection add constraint detection_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table capture.anonymisation_run add constraint anonymisation_run_session_id_fk foreign key (session_id) references capture.session (id);
alter table capture.anonymisation_run add constraint anonymisation_run_checked_by_fk foreign key (checked_by) references iam.account (id);
alter table capture.commission_review add constraint commission_review_session_id_fk foreign key (session_id) references capture.session (id);
alter table capture.reconstruction add constraint reconstruction_project_id_fk foreign key (project_id) references capture.project (id);
alter table capture.reconstruction add constraint reconstruction_output_version_id_fk foreign key (output_version_id) references asset.version (id);
alter table capture.reconstruction_input add constraint reconstruction_input_reconstruction_id_fk foreign key (reconstruction_id) references capture.reconstruction (id);
alter table capture.reconstruction_input add constraint reconstruction_input_session_id_fk foreign key (session_id) references capture.session (id);
alter table capture.visual_check add constraint visual_check_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table capture.visual_check add constraint visual_check_photo_reference_id_fk foreign key (photo_reference_id) references capture.photo_reference (id);
alter table capture.visual_check add constraint visual_check_render_media_id_fk foreign key (render_media_id) references asset.media (id);
alter table capture.visual_check add constraint visual_check_release_id_fk foreign key (release_id) references pipe.release (id);
alter table road.node add constraint node_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.node add constraint node_junction_id_fk foreign key (junction_id) references road.junction (id);
alter table road.segment add constraint segment_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.segment add constraint segment_from_node_id_fk foreign key (from_node_id) references road.node (id);
alter table road.segment add constraint segment_to_node_id_fk foreign key (to_node_id) references road.node (id);
alter table road.segment add constraint segment_street_id_fk foreign key (street_id) references geo.street (id);
alter table road.segment add constraint segment_surface_id_fk foreign key (surface_id) references core.code_value (id);
alter table road.segment add constraint segment_structure_id_fk foreign key (structure_id) references bld.structure (id);
alter table road.class_default add constraint class_default_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table road.lane add constraint lane_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.lane_boundary add constraint lane_boundary_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.lane_boundary add constraint lane_boundary_left_lane_id_fk foreign key (left_lane_id) references road.lane (id);
alter table road.lane_boundary add constraint lane_boundary_right_lane_id_fk foreign key (right_lane_id) references road.lane (id);
alter table road.lane_connection add constraint lane_connection_from_lane_id_fk foreign key (from_lane_id) references road.lane (id);
alter table road.lane_connection add constraint lane_connection_to_lane_id_fk foreign key (to_lane_id) references road.lane (id);
alter table road.lane_connection add constraint lane_connection_via_junction_id_fk foreign key (via_junction_id) references road.junction (id);
alter table road.junction add constraint junction_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.conflict add constraint conflict_junction_id_fk foreign key (junction_id) references road.junction (id);
alter table road.conflict add constraint conflict_connection_a_id_fk foreign key (connection_a_id) references road.lane_connection (id);
alter table road.conflict add constraint conflict_connection_b_id_fk foreign key (connection_b_id) references road.lane_connection (id);
alter table road.turn_restriction add constraint turn_restriction_from_segment_id_fk foreign key (from_segment_id) references road.segment (id);
alter table road.turn_restriction add constraint turn_restriction_via_node_id_fk foreign key (via_node_id) references road.node (id);
alter table road.turn_restriction add constraint turn_restriction_to_segment_id_fk foreign key (to_segment_id) references road.segment (id);
alter table road.turn_restriction add constraint turn_restriction_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.speed_limit add constraint speed_limit_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.speed_limit add constraint speed_limit_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.access_rule add constraint access_rule_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.access_rule add constraint access_rule_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.crossing add constraint crossing_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.crossing add constraint crossing_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.surface_area add constraint surface_area_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.surface_area add constraint surface_area_material_id_fk foreign key (material_id) references asset.material (id);
alter table road.surface_area add constraint surface_area_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.marking add constraint marking_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.marking add constraint marking_kind_id_fk foreign key (kind_id) references core.code_value (id);
alter table road.sign_type add constraint sign_type_face_asset_id_fk foreign key (face_asset_id) references asset.asset (id);
alter table road.sign_type add constraint sign_type_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table road.sign add constraint sign_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.sign add constraint sign_type_id_fk foreign key (type_id) references road.sign_type (id);
alter table road.sign add constraint sign_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.signal_controller add constraint signal_controller_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.signal_controller add constraint signal_controller_junction_id_fk foreign key (junction_id) references road.junction (id);
alter table road.signal_controller add constraint signal_controller_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.signal_group add constraint signal_group_controller_id_fk foreign key (controller_id) references road.signal_controller (id);
alter table road.signal_head add constraint signal_head_signal_group_id_fk foreign key (signal_group_id) references road.signal_group (id);
alter table road.signal_head add constraint signal_head_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table road.signal_group_connection add constraint signal_group_connection_signal_group_id_fk foreign key (signal_group_id) references road.signal_group (id);
alter table road.signal_group_connection add constraint signal_group_connection_connection_id_fk foreign key (connection_id) references road.lane_connection (id);
alter table road.signal_plan add constraint signal_plan_controller_id_fk foreign key (controller_id) references road.signal_controller (id);
alter table road.signal_phase add constraint signal_phase_plan_id_fk foreign key (plan_id) references road.signal_plan (id);
alter table road.parking add constraint parking_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.parking add constraint parking_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table road.parking_space add constraint parking_space_parking_id_fk foreign key (parking_id) references road.parking (id);
alter table road.tariff add constraint tariff_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table road.tariff add constraint tariff_currency_id_fk foreign key (currency_id) references core.currency (id);
alter table road.toll_gate add constraint toll_gate_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.toll_gate add constraint toll_gate_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.toll_gate add constraint toll_gate_tariff_id_fk foreign key (tariff_id) references road.tariff (id);
alter table road.energy_station add constraint energy_station_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.energy_station add constraint energy_station_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table road.energy_connector add constraint energy_connector_station_id_fk foreign key (station_id) references road.energy_station (id);
alter table road.energy_price add constraint energy_price_station_id_fk foreign key (station_id) references road.energy_station (id);
alter table road.energy_price add constraint energy_price_unit_id_fk foreign key (unit_id) references core.unit (id);
alter table road.energy_price add constraint energy_price_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.enforcement_point add constraint enforcement_point_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.enforcement_point add constraint enforcement_point_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.enforcement_point add constraint enforcement_point_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.fine_rule add constraint fine_rule_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table road.closure add constraint closure_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.closure add constraint closure_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.accident add constraint accident_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.accident add constraint accident_cause_id_fk foreign key (cause_id) references core.code_value (id);
alter table road.accident add constraint accident_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.rail_segment add constraint rail_segment_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.rail_switch add constraint rail_switch_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.rail_signal add constraint rail_signal_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.operator add constraint operator_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table road.line add constraint line_operator_id_fk foreign key (operator_id) references road.operator (id);
alter table road.stop_area add constraint stop_area_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.stop_area add constraint stop_area_interior_id_fk foreign key (interior_id) references bld.interior (id);
alter table road.stop add constraint stop_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.stop add constraint stop_area_id_fk foreign key (area_id) references road.stop_area (id);
alter table road.stop add constraint stop_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.stop_entrance add constraint stop_entrance_area_id_fk foreign key (area_id) references road.stop_area (id);
alter table road.pattern add constraint pattern_line_id_fk foreign key (line_id) references road.line (id);
alter table road.pattern_stop add constraint pattern_stop_pattern_id_fk foreign key (pattern_id) references road.pattern (id);
alter table road.pattern_stop add constraint pattern_stop_stop_id_fk foreign key (stop_id) references road.stop (id);
alter table road.pattern_segment add constraint pattern_segment_pattern_id_fk foreign key (pattern_id) references road.pattern (id);
alter table road.pattern_segment add constraint pattern_segment_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table road.calendar_exception add constraint calendar_exception_calendar_id_fk foreign key (calendar_id) references road.calendar (id);
alter table road.trip add constraint trip_pattern_id_fk foreign key (pattern_id) references road.pattern (id);
alter table road.trip add constraint trip_calendar_id_fk foreign key (calendar_id) references road.calendar (id);
alter table road.trip add constraint trip_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.stop_time add constraint stop_time_trip_id_fk foreign key (trip_id) references road.trip (id);
alter table road.fare add constraint fare_operator_id_fk foreign key (operator_id) references road.operator (id);
alter table road.vehicle_position add constraint vehicle_position_line_id_fk foreign key (line_id) references road.line (id);
alter table road.vehicle_position add constraint vehicle_position_trip_id_fk foreign key (trip_id) references road.trip (id);
alter table road.service_alert add constraint service_alert_line_id_fk foreign key (line_id) references road.line (id);
alter table road.service_alert add constraint service_alert_stop_id_fk foreign key (stop_id) references road.stop (id);
alter table road.airport add constraint airport_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.airport add constraint airport_stop_area_id_fk foreign key (stop_area_id) references road.stop_area (id);
alter table road.airport_area add constraint airport_area_airport_id_fk foreign key (airport_id) references road.airport (id);
alter table road.airport_area add constraint airport_area_surface_id_fk foreign key (surface_id) references core.code_value (id);
alter table road.airport_gate add constraint airport_gate_airport_id_fk foreign key (airport_id) references road.airport (id);
alter table road.cableway add constraint cableway_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.cableway add constraint cableway_line_id_fk foreign key (line_id) references road.line (id);
alter table road.shared_vehicle_station add constraint shared_vehicle_station_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table road.shared_vehicle_station add constraint shared_vehicle_station_operator_id_fk foreign key (operator_id) references road.operator (id);
alter table road.traffic_count add constraint traffic_count_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.od_flow add constraint od_flow_from_unit_id_fk foreign key (from_unit_id) references geo.admin_unit (id);
alter table road.od_flow add constraint od_flow_to_unit_id_fk foreign key (to_unit_id) references geo.admin_unit (id);
alter table road.od_flow add constraint od_flow_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table twin.thing add constraint thing_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table twin.thing add constraint thing_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table twin.thing add constraint thing_gateway_id_fk foreign key (gateway_id) references twin.gateway (id);
alter table twin.thing_location add constraint thing_location_thing_id_fk foreign key (thing_id) references twin.thing (id);
alter table twin.datastream add constraint datastream_thing_id_fk foreign key (thing_id) references twin.thing (id);
alter table twin.datastream add constraint datastream_sensor_id_fk foreign key (sensor_id) references twin.sensor (id);
alter table twin.datastream add constraint datastream_property_id_fk foreign key (property_id) references twin.observed_property (id);
alter table twin.datastream add constraint datastream_unit_id_fk foreign key (unit_id) references core.unit (id);
alter table twin.observation add constraint observation_datastream_id_fk foreign key (datastream_id) references twin.datastream (id);
alter table twin.observation_hour add constraint observation_hour_datastream_id_fk foreign key (datastream_id) references twin.datastream (id);
alter table twin.weather add constraint weather_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.weather add constraint weather_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table twin.weather_alert add constraint weather_alert_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.weather_alert add constraint weather_alert_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table twin.alert add constraint alert_datastream_id_fk foreign key (datastream_id) references twin.datastream (id);
alter table twin.alert add constraint alert_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table twin.alert add constraint alert_rule_id_fk foreign key (rule_id) references twin.alert_rule (id);
alter table twin.alert add constraint alert_acknowledged_by_fk foreign key (acknowledged_by) references iam.account (id);
alter table twin.alert_rule add constraint alert_rule_datastream_id_fk foreign key (datastream_id) references twin.datastream (id);
alter table twin.hazard_zone add constraint hazard_zone_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table twin.utility_network add constraint utility_network_owner_id_fk foreign key (owner_id) references biz.organisation (id);
alter table twin.utility_node add constraint utility_node_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table twin.utility_node add constraint utility_node_network_id_fk foreign key (network_id) references twin.utility_network (id);
alter table twin.utility_node add constraint utility_node_kind_id_fk foreign key (kind_id) references core.code_value (id);
alter table twin.utility_segment add constraint utility_segment_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table twin.utility_segment add constraint utility_segment_network_id_fk foreign key (network_id) references twin.utility_network (id);
alter table twin.utility_segment add constraint utility_segment_from_node_id_fk foreign key (from_node_id) references twin.utility_node (id);
alter table twin.utility_segment add constraint utility_segment_to_node_id_fk foreign key (to_node_id) references twin.utility_node (id);
alter table twin.project add constraint project_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.project add constraint project_owner_id_fk foreign key (owner_id) references biz.organisation (id);
alter table twin.project_member add constraint project_member_project_id_fk foreign key (project_id) references twin.project (id);
alter table twin.project_member add constraint project_member_account_id_fk foreign key (account_id) references iam.account (id);
alter table twin.variant add constraint variant_project_id_fk foreign key (project_id) references twin.project (id);
alter table twin.variant_object add constraint variant_object_variant_id_fk foreign key (variant_id) references twin.variant (id);
alter table twin.variant_object add constraint variant_object_replaces_feature_id_fk foreign key (replaces_feature_id) references geo.feature (id);
alter table twin.variant_object add constraint variant_object_asset_version_id_fk foreign key (asset_version_id) references asset.version (id);
alter table twin.project_document add constraint project_document_project_id_fk foreign key (project_id) references twin.project (id);
alter table twin.project_document add constraint project_document_file_id_fk foreign key (file_id) references asset.file (id);
alter table twin.project_comment add constraint project_comment_project_id_fk foreign key (project_id) references twin.project (id);
alter table twin.project_comment add constraint project_comment_variant_id_fk foreign key (variant_id) references twin.variant (id);
alter table twin.project_comment add constraint project_comment_account_id_fk foreign key (account_id) references iam.account (id);
alter table twin.scenario add constraint scenario_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.scenario add constraint scenario_variant_id_fk foreign key (variant_id) references twin.variant (id);
alter table twin.scenario add constraint scenario_created_by_fk foreign key (created_by) references iam.account (id);
alter table twin.scenario_run add constraint scenario_run_scenario_id_fk foreign key (scenario_id) references twin.scenario (id);
alter table twin.scenario_run add constraint scenario_run_result_file_id_fk foreign key (result_file_id) references asset.file (id);
alter table twin.scenario_result add constraint scenario_result_run_id_fk foreign key (run_id) references twin.scenario_run (id);
alter table twin.scenario_result add constraint scenario_result_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table twin.citizen_report add constraint citizen_report_account_id_fk foreign key (account_id) references iam.account (id);
alter table twin.citizen_report add constraint citizen_report_category_id_fk foreign key (category_id) references core.code_value (id);
alter table twin.citizen_report add constraint citizen_report_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table twin.citizen_report add constraint citizen_report_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.citizen_report add constraint citizen_report_assigned_org_id_fk foreign key (assigned_org_id) references biz.organisation (id);
alter table twin.citizen_report_event add constraint citizen_report_event_report_id_fk foreign key (report_id) references twin.citizen_report (id);
alter table twin.citizen_report_event add constraint citizen_report_event_media_id_fk foreign key (media_id) references asset.media (id);
alter table twin.citizen_report_event add constraint citizen_report_event_actor_id_fk foreign key (actor_id) references iam.account (id);
alter table twin.maintenance_work add constraint maintenance_work_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table twin.maintenance_work add constraint maintenance_work_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table twin.maintenance_work add constraint maintenance_work_report_id_fk foreign key (report_id) references twin.citizen_report (id);
alter table twin.camera add constraint camera_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table twin.camera add constraint camera_thing_id_fk foreign key (thing_id) references twin.thing (id);
alter table twin.indicator add constraint indicator_unit_id_fk foreign key (unit_id) references core.unit (id);
alter table twin.indicator add constraint indicator_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table twin.indicator_value add constraint indicator_value_indicator_id_fk foreign key (indicator_id) references twin.indicator (id);
alter table twin.indicator_value add constraint indicator_value_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table twin.view_point add constraint view_point_owner_id_fk foreign key (owner_id) references iam.account (id);
alter table twin.view_point add constraint view_point_project_id_fk foreign key (project_id) references twin.project (id);
alter table twin.layer_style add constraint layer_style_layer_id_fk foreign key (layer_id) references pipe.layer (id);
alter table hrt.period add constraint period_parent_id_fk foreign key (parent_id) references hrt.period (id);
alter table hrt.heritage_object add constraint heritage_object_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table hrt.heritage_object add constraint heritage_object_main_period_id_fk foreign key (main_period_id) references hrt.period (id);
alter table hrt.register_entry add constraint register_entry_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.register_entry add constraint register_entry_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table hrt.register_entry add constraint register_entry_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table hrt.world_heritage_component add constraint world_heritage_component_site_id_fk foreign key (site_id) references hrt.world_heritage (id);
alter table hrt.world_heritage_component add constraint world_heritage_component_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.phase add constraint phase_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.phase add constraint phase_period_id_fk foreign key (period_id) references hrt.period (id);
alter table hrt.person_role add constraint person_role_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.person_role add constraint person_role_person_id_fk foreign key (person_id) references hrt.person (id);
alter table hrt.inscription add constraint inscription_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.inscription add constraint inscription_surface_id_fk foreign key (surface_id) references bld.surface (id);
alter table hrt.inscription add constraint inscription_media_id_fk foreign key (media_id) references asset.media (id);
alter table hrt.protection_zone add constraint protection_zone_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.protection_zone add constraint protection_zone_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table hrt.condition_survey add constraint condition_survey_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.condition_survey add constraint condition_survey_surveyor_id_fk foreign key (surveyor_id) references iam.account (id);
alter table hrt.condition_survey add constraint condition_survey_report_file_id_fk foreign key (report_file_id) references asset.file (id);
alter table hrt.conservation_work add constraint conservation_work_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.conservation_work add constraint conservation_work_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table hrt.source_document add constraint source_document_media_id_fk foreign key (media_id) references asset.media (id);
alter table hrt.heritage_source add constraint heritage_source_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.heritage_source add constraint heritage_source_document_id_fk foreign key (document_id) references hrt.source_document (id);
alter table hrt.model add constraint model_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table hrt.model add constraint model_version_id_fk foreign key (version_id) references asset.version (id);
alter table hrt.model add constraint model_period_id_fk foreign key (period_id) references hrt.period (id);
alter table hrt.model add constraint model_reconstruction_id_fk foreign key (reconstruction_id) references capture.reconstruction (id);
alter table hrt.hypothesis add constraint hypothesis_model_id_fk foreign key (model_id) references hrt.model (id);
alter table hrt.hypothesis add constraint hypothesis_author_id_fk foreign key (author_id) references iam.account (id);
alter table hrt.hypothesis_evidence add constraint hypothesis_evidence_hypothesis_id_fk foreign key (hypothesis_id) references hrt.hypothesis (id);
alter table hrt.hypothesis_evidence add constraint hypothesis_evidence_document_id_fk foreign key (document_id) references hrt.source_document (id);
alter table hrt.annotation add constraint annotation_model_id_fk foreign key (model_id) references hrt.model (id);
alter table tour.attraction add constraint attraction_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.attraction add constraint attraction_category_id_fk foreign key (category_id) references core.code_value (id);
alter table tour.attraction add constraint attraction_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table tour.attraction add constraint attraction_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table tour.attraction_tip add constraint attraction_tip_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.guide add constraint guide_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.guide add constraint guide_character_id_fk foreign key (character_id) references game.character (id);
alter table tour.tour add constraint tour_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table tour.tour add constraint tour_guide_id_fk foreign key (guide_id) references tour.guide (id);
alter table tour.tour_stop add constraint tour_stop_tour_id_fk foreign key (tour_id) references tour.tour (id);
alter table tour.tour_stop add constraint tour_stop_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.tour_stop add constraint tour_stop_view_point_id_fk foreign key (view_point_id) references twin.view_point (id);
alter table tour.tour_run add constraint tour_run_tour_id_fk foreign key (tour_id) references tour.tour (id);
alter table tour.tour_run add constraint tour_run_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.tour_group add constraint tour_group_tour_id_fk foreign key (tour_id) references tour.tour (id);
alter table tour.tour_group add constraint tour_group_guide_id_fk foreign key (guide_id) references tour.guide (id);
alter table tour.tour_group add constraint tour_group_room_id_fk foreign key (room_id) references game.room (id);
alter table tour.audio_guide add constraint audio_guide_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.audio_guide add constraint audio_guide_language_id_fk foreign key (language_id) references core.language (id);
alter table tour.audio_segment add constraint audio_segment_audio_guide_id_fk foreign key (audio_guide_id) references tour.audio_guide (id);
alter table tour.audio_segment add constraint audio_segment_file_id_fk foreign key (file_id) references asset.file (id);
alter table tour.panorama add constraint panorama_media_id_fk foreign key (media_id) references asset.media (id);
alter table tour.panorama add constraint panorama_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.panorama_link add constraint panorama_link_from_id_fk foreign key (from_id) references tour.panorama (id);
alter table tour.panorama_link add constraint panorama_link_to_id_fk foreign key (to_id) references tour.panorama (id);
alter table tour.ticket_type add constraint ticket_type_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.ticket_type add constraint ticket_type_sku_id_fk foreign key (sku_id) references pay.sku (id);
alter table tour.ticket add constraint ticket_ticket_type_id_fk foreign key (ticket_type_id) references tour.ticket_type (id);
alter table tour.ticket add constraint ticket_order_item_id_fk foreign key (order_item_id) references pay.order_item (id);
alter table tour.ticket add constraint ticket_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.event add constraint event_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.event add constraint event_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table tour.itinerary add constraint itinerary_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.itinerary_item add constraint itinerary_item_itinerary_id_fk foreign key (itinerary_id) references tour.itinerary (id);
alter table tour.itinerary_item add constraint itinerary_item_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.itinerary_item add constraint itinerary_item_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table tour.itinerary_item add constraint itinerary_item_event_id_fk foreign key (event_id) references tour.event (id);
alter table tour.favourite add constraint favourite_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.favourite add constraint favourite_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.postcard add constraint postcard_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table tour.postcard add constraint postcard_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.postcard add constraint postcard_media_id_fk foreign key (media_id) references asset.media (id);
alter table biz.organisation add constraint organisation_logo_media_id_fk foreign key (logo_media_id) references asset.media (id);
alter table biz.organisation add constraint organisation_parent_id_fk foreign key (parent_id) references biz.organisation (id);
alter table biz.organisation add constraint organisation_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table biz.member add constraint member_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.member add constraint member_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.category add constraint category_parent_id_fk foreign key (parent_id) references biz.category (id);
alter table biz.category add constraint category_icon_asset_id_fk foreign key (icon_asset_id) references asset.asset (id);
alter table biz.branch add constraint branch_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.branch add constraint branch_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table biz.branch add constraint branch_address_id_fk foreign key (address_id) references geo.address (id);
alter table biz.branch add constraint branch_category_id_fk foreign key (category_id) references biz.category (id);
alter table biz.branch_category add constraint branch_category_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.branch_category add constraint branch_category_category_id_fk foreign key (category_id) references biz.category (id);
alter table biz.contact add constraint contact_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.opening_period add constraint opening_period_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.special_day add constraint special_day_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.service_area add constraint service_area_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.attribute add constraint attribute_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.attribute add constraint attribute_attribute_id_fk foreign key (attribute_id) references core.code_value (id);
alter table biz.claim add constraint claim_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.claim add constraint claim_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.claim add constraint claim_evidence_file_id_fk foreign key (evidence_file_id) references asset.file (id);
alter table biz.claim add constraint claim_decided_by_fk foreign key (decided_by) references iam.account (id);
alter table biz.product add constraint product_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.product add constraint product_category_id_fk foreign key (category_id) references biz.product_category (id);
alter table biz.product add constraint product_media_id_fk foreign key (media_id) references asset.media (id);
alter table biz.product add constraint product_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table biz.product_category add constraint product_category_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.product_category add constraint product_category_parent_id_fk foreign key (parent_id) references biz.product_category (id);
alter table biz.offer add constraint offer_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.showcase_request add constraint showcase_request_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.showcase_request add constraint showcase_request_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.showcase_request add constraint showcase_request_manager_id_fk foreign key (manager_id) references iam.account (id);
alter table biz.showcase_contract add constraint showcase_contract_request_id_fk foreign key (request_id) references biz.showcase_request (id);
alter table biz.showcase_contract add constraint showcase_contract_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.showcase_contract add constraint showcase_contract_tier_id_fk foreign key (tier_id) references core.quality_tier (id);
alter table biz.showcase_contract add constraint showcase_contract_file_id_fk foreign key (file_id) references asset.file (id);
alter table biz.showcase_project add constraint showcase_project_contract_id_fk foreign key (contract_id) references biz.showcase_contract (id);
alter table biz.showcase_project add constraint showcase_project_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.showcase_project add constraint showcase_project_capture_project_id_fk foreign key (capture_project_id) references capture.project (id);
alter table biz.showcase_project add constraint showcase_project_lead_id_fk foreign key (lead_id) references iam.account (id);
alter table biz.showcase_task add constraint showcase_task_project_id_fk foreign key (project_id) references biz.showcase_project (id);
alter table biz.showcase_task add constraint showcase_task_assignee_id_fk foreign key (assignee_id) references iam.account (id);
alter table biz.showcase_task add constraint showcase_task_asset_version_id_fk foreign key (asset_version_id) references asset.version (id);
alter table biz.showcase_review add constraint showcase_review_project_id_fk foreign key (project_id) references biz.showcase_project (id);
alter table biz.showcase_review add constraint showcase_review_reviewer_id_fk foreign key (reviewer_id) references iam.account (id);
alter table biz.showcase_feature add constraint showcase_feature_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.showcase_feature add constraint showcase_feature_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table biz.ad_campaign add constraint ad_campaign_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.ad_creative add constraint ad_creative_campaign_id_fk foreign key (campaign_id) references biz.ad_campaign (id);
alter table biz.ad_creative add constraint ad_creative_media_id_fk foreign key (media_id) references asset.media (id);
alter table biz.ad_creative add constraint ad_creative_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table biz.ad_slot add constraint ad_slot_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table biz.ad_slot add constraint ad_slot_passport_id_fk foreign key (passport_id) references biz.outdoor_ad_passport (id);
alter table biz.outdoor_ad_passport add constraint outdoor_ad_passport_owner_id_fk foreign key (owner_id) references biz.organisation (id);
alter table biz.outdoor_ad_passport add constraint outdoor_ad_passport_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table biz.ad_rule add constraint ad_rule_category_id_fk foreign key (category_id) references biz.category (id);
alter table biz.ad_rule add constraint ad_rule_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table biz.ad_booking add constraint ad_booking_slot_id_fk foreign key (slot_id) references biz.ad_slot (id);
alter table biz.ad_booking add constraint ad_booking_creative_id_fk foreign key (creative_id) references biz.ad_creative (id);
alter table biz.ad_event add constraint ad_event_booking_id_fk foreign key (booking_id) references biz.ad_booking (id);
alter table biz.ad_report_day add constraint ad_report_day_booking_id_fk foreign key (booking_id) references biz.ad_booking (id);
alter table biz.resource add constraint resource_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.resource add constraint resource_room_id_fk foreign key (room_id) references bld.room (id);
alter table biz.booking add constraint booking_resource_id_fk foreign key (resource_id) references biz.resource (id);
alter table biz.booking add constraint booking_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.booking add constraint booking_order_id_fk foreign key (order_id) references pay.purchase (id);
alter table biz.customer_order add constraint customer_order_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.customer_order add constraint customer_order_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.customer_order add constraint customer_order_purchase_id_fk foreign key (purchase_id) references pay.purchase (id);
alter table biz.customer_order add constraint customer_order_address_id_fk foreign key (address_id) references geo.address (id);
alter table biz.customer_order_item add constraint customer_order_item_customer_order_id_fk foreign key (customer_order_id) references biz.customer_order (id);
alter table biz.customer_order_item add constraint customer_order_item_product_id_fk foreign key (product_id) references biz.product (id);
alter table biz.delivery add constraint delivery_customer_order_id_fk foreign key (customer_order_id) references biz.customer_order (id);
alter table biz.delivery add constraint delivery_courier_id_fk foreign key (courier_id) references iam.account (id);
alter table biz.review add constraint review_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.review add constraint review_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.review add constraint review_attraction_id_fk foreign key (attraction_id) references tour.attraction (id);
alter table biz.review add constraint review_tour_id_fk foreign key (tour_id) references tour.tour (id);
alter table biz.review_reply add constraint review_reply_review_id_fk foreign key (review_id) references biz.review (id);
alter table biz.review_reply add constraint review_reply_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.estate_listing add constraint estate_listing_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.estate_listing add constraint estate_listing_account_id_fk foreign key (account_id) references iam.account (id);
alter table biz.estate_listing add constraint estate_listing_building_id_fk foreign key (building_id) references bld.building (id);
alter table biz.estate_listing add constraint estate_listing_unit_id_fk foreign key (unit_id) references bld.unit (id);
alter table biz.estate_listing add constraint estate_listing_currency_id_fk foreign key (currency_id) references core.currency (id);
alter table biz.estate_listing_media add constraint estate_listing_media_listing_id_fk foreign key (listing_id) references biz.estate_listing (id);
alter table biz.estate_listing_media add constraint estate_listing_media_media_id_fk foreign key (media_id) references asset.media (id);
alter table biz.estate_listing_media add constraint estate_listing_media_interior_id_fk foreign key (interior_id) references bld.interior (id);
alter table biz.api_client add constraint api_client_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.api_key add constraint api_key_client_id_fk foreign key (client_id) references biz.api_client (id);
alter table biz.api_usage_day add constraint api_usage_day_client_id_fk foreign key (client_id) references biz.api_client (id);
alter table biz.webhook add constraint webhook_client_id_fk foreign key (client_id) references biz.api_client (id);
alter table biz.webhook_delivery add constraint webhook_delivery_webhook_id_fk foreign key (webhook_id) references biz.webhook (id);
alter table pay.sku add constraint sku_item_id_fk foreign key (item_id) references game.item (id);
alter table pay.sku add constraint sku_loot_box_id_fk foreign key (loot_box_id) references game.loot_box (id);
alter table pay.sku add constraint sku_plan_id_fk foreign key (plan_id) references pay.plan (id);
alter table pay.sku add constraint sku_mxik_code_id_fk foreign key (mxik_code_id) references biz.mxik_code (id);
alter table pay.price add constraint price_sku_id_fk foreign key (sku_id) references pay.sku (id);
alter table pay.price add constraint price_currency_id_fk foreign key (currency_id) references core.currency (id);
alter table pay.purchase add constraint purchase_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.purchase add constraint purchase_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.purchase add constraint purchase_currency_id_fk foreign key (currency_id) references core.currency (id);
alter table pay.purchase add constraint purchase_promo_code_id_fk foreign key (promo_code_id) references pay.promo_code (id);
alter table pay.purchase add constraint purchase_guardian_approval_id_fk foreign key (guardian_approval_id) references iam.guardian_approval (id);
alter table pay.order_item add constraint order_item_purchase_id_fk foreign key (purchase_id) references pay.purchase (id);
alter table pay.order_item add constraint order_item_sku_id_fk foreign key (sku_id) references pay.sku (id);
alter table pay.order_item add constraint order_item_product_id_fk foreign key (product_id) references biz.product (id);
alter table pay.payment add constraint payment_purchase_id_fk foreign key (purchase_id) references pay.purchase (id);
alter table pay.payment add constraint payment_provider_id_fk foreign key (provider_id) references pay.provider (id);
alter table pay.payment_event add constraint payment_event_payment_id_fk foreign key (payment_id) references pay.payment (id);
alter table pay.payment_event add constraint payment_event_provider_id_fk foreign key (provider_id) references pay.provider (id);
alter table pay.card_token add constraint card_token_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.card_token add constraint card_token_provider_id_fk foreign key (provider_id) references pay.provider (id);
alter table pay.refund add constraint refund_payment_id_fk foreign key (payment_id) references pay.payment (id);
alter table pay.refund add constraint refund_approved_by_fk foreign key (approved_by) references iam.account (id);
alter table pay.dispute add constraint dispute_payment_id_fk foreign key (payment_id) references pay.payment (id);
alter table pay.dispute add constraint dispute_evidence_file_id_fk foreign key (evidence_file_id) references asset.file (id);
alter table pay.subscription add constraint subscription_plan_id_fk foreign key (plan_id) references pay.plan (id);
alter table pay.subscription add constraint subscription_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.subscription add constraint subscription_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.subscription add constraint subscription_card_token_id_fk foreign key (card_token_id) references pay.card_token (id);
alter table pay.entitlement add constraint entitlement_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.entitlement add constraint entitlement_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.entitlement add constraint entitlement_order_item_id_fk foreign key (order_item_id) references pay.order_item (id);
alter table pay.entitlement add constraint entitlement_subscription_id_fk foreign key (subscription_id) references pay.subscription (id);
alter table pay.fiscal_receipt add constraint fiscal_receipt_payment_id_fk foreign key (payment_id) references pay.payment (id);
alter table pay.fiscal_line add constraint fiscal_line_receipt_id_fk foreign key (receipt_id) references pay.fiscal_receipt (id);
alter table pay.invoice add constraint invoice_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.invoice add constraint invoice_purchase_id_fk foreign key (purchase_id) references pay.purchase (id);
alter table pay.invoice add constraint invoice_file_id_fk foreign key (file_id) references asset.file (id);
alter table pay.ledger_account add constraint ledger_account_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.ledger_account add constraint ledger_account_currency_id_fk foreign key (currency_id) references core.currency (id);
alter table pay.ledger_entry add constraint ledger_entry_account_id_fk foreign key (account_id) references pay.ledger_account (id);
alter table pay.ledger_entry add constraint ledger_entry_payment_id_fk foreign key (payment_id) references pay.payment (id);
alter table pay.ledger_entry add constraint ledger_entry_refund_id_fk foreign key (refund_id) references pay.refund (id);
alter table pay.ledger_entry add constraint ledger_entry_payout_id_fk foreign key (payout_id) references pay.payout (id);
alter table pay.payout add constraint payout_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table pay.payout add constraint payout_approved_by_fk foreign key (approved_by) references iam.account (id);
alter table pay.reconciliation add constraint reconciliation_provider_id_fk foreign key (provider_id) references pay.provider (id);
alter table pay.reconciliation add constraint reconciliation_file_id_fk foreign key (file_id) references asset.file (id);
alter table pay.spending_limit add constraint spending_limit_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.spending_counter add constraint spending_counter_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.account add constraint account_language_id_fk foreign key (language_id) references core.language (id);
alter table iam.profile add constraint profile_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.profile add constraint profile_avatar_media_id_fk foreign key (avatar_media_id) references asset.media (id);
alter table iam.profile add constraint profile_home_unit_id_fk foreign key (home_unit_id) references geo.admin_unit (id);
alter table iam.identity add constraint identity_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.oneid_profile add constraint oneid_profile_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.age_verification add constraint age_verification_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.guardian_link add constraint guardian_link_guardian_id_fk foreign key (guardian_id) references iam.account (id);
alter table iam.guardian_link add constraint guardian_link_child_id_fk foreign key (child_id) references iam.account (id);
alter table iam.guardian_approval add constraint guardian_approval_link_id_fk foreign key (link_id) references iam.guardian_link (id);
alter table iam.session add constraint session_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.session add constraint session_device_id_fk foreign key (device_id) references iam.device (id);
alter table iam.device add constraint device_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.role_permission add constraint role_permission_role_id_fk foreign key (role_id) references iam.role (id);
alter table iam.role_permission add constraint role_permission_permission_id_fk foreign key (permission_id) references iam.permission (id);
alter table iam.account_role add constraint account_role_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.account_role add constraint account_role_role_id_fk foreign key (role_id) references iam.role (id);
alter table iam.account_role add constraint account_role_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table iam.account_role add constraint account_role_granted_by_fk foreign key (granted_by) references iam.account (id);
alter table iam.consent add constraint consent_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.consent add constraint consent_document_id_fk foreign key (document_id) references iam.consent_document (id);
alter table iam.consent add constraint consent_given_by_id_fk foreign key (given_by_id) references iam.account (id);
alter table iam.data_category add constraint data_category_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table iam.data_request add constraint data_request_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.data_request add constraint data_request_result_file_id_fk foreign key (result_file_id) references asset.file (id);
alter table iam.setting add constraint setting_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification add constraint notification_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification add constraint notification_topic_id_fk foreign key (topic_id) references iam.notification_topic (id);
alter table iam.notification add constraint notification_template_version_id_fk foreign key (template_version_id) references iam.notification_template_version (id);
alter table iam.notification_channel add constraint notification_channel_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.block add constraint block_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.block add constraint block_blocked_id_fk foreign key (blocked_id) references iam.account (id);
alter table iam.audit add constraint audit_actor_id_fk foreign key (actor_id) references iam.account (id);
alter table game.region_server add constraint region_server_mode_id_fk foreign key (mode_id) references game.mode (id);
alter table game.region_server add constraint region_server_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.region_server add constraint region_server_release_id_fk foreign key (release_id) references pipe.release (id);
alter table game.shard add constraint shard_server_id_fk foreign key (server_id) references game.region_server (id);
alter table game.player add constraint player_account_id_fk foreign key (account_id) references iam.account (id);
alter table game.player add constraint player_home_property_id_fk foreign key (home_property_id) references game.property (id);
alter table game.player add constraint player_current_outfit_id_fk foreign key (current_outfit_id) references game.outfit (id);
alter table game.player_stat add constraint player_stat_player_id_fk foreign key (player_id) references game.player (id);
alter table game.save_snapshot add constraint save_snapshot_player_id_fk foreign key (player_id) references game.player (id);
alter table game.save_snapshot add constraint save_snapshot_device_id_fk foreign key (device_id) references iam.device (id);
alter table game.xp_entry add constraint xp_entry_player_id_fk foreign key (player_id) references game.player (id);
alter table game.xp_entry add constraint xp_entry_rule_id_fk foreign key (rule_id) references game.xp_rule (id);
alter table game.wallet add constraint wallet_player_id_fk foreign key (player_id) references game.player (id);
alter table game.wallet add constraint wallet_coin_id_fk foreign key (coin_id) references game.coin (id);
alter table game.wallet_entry add constraint wallet_entry_wallet_id_fk foreign key (wallet_id) references game.wallet (id);
alter table game.item add constraint item_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.item add constraint item_vehicle_model_id_fk foreign key (vehicle_model_id) references game.vehicle_model (id);
alter table game.item add constraint item_weapon_id_fk foreign key (weapon_id) references game.weapon (id);
alter table game.item_price add constraint item_price_item_id_fk foreign key (item_id) references game.item (id);
alter table game.item_price add constraint item_price_coin_id_fk foreign key (coin_id) references game.coin (id);
alter table game.inventory add constraint inventory_player_id_fk foreign key (player_id) references game.player (id);
alter table game.inventory add constraint inventory_item_id_fk foreign key (item_id) references game.item (id);
alter table game.inventory add constraint inventory_order_item_id_fk foreign key (order_item_id) references pay.order_item (id);
alter table game.inventory_log add constraint inventory_log_player_id_fk foreign key (player_id) references game.player (id);
alter table game.inventory_log add constraint inventory_log_item_id_fk foreign key (item_id) references game.item (id);
alter table game.trade add constraint trade_from_player_id_fk foreign key (from_player_id) references game.player (id);
alter table game.trade add constraint trade_to_player_id_fk foreign key (to_player_id) references game.player (id);
alter table game.trade_item add constraint trade_item_trade_id_fk foreign key (trade_id) references game.trade (id);
alter table game.trade_item add constraint trade_item_inventory_id_fk foreign key (inventory_id) references game.inventory (id);
alter table game.loot_box add constraint loot_box_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.loot_box add constraint loot_box_legal_review_file_id_fk foreign key (legal_review_file_id) references asset.file (id);
alter table game.loot_box_version add constraint loot_box_version_loot_box_id_fk foreign key (loot_box_id) references game.loot_box (id);
alter table game.loot_drop add constraint loot_drop_box_version_id_fk foreign key (box_version_id) references game.loot_box_version (id);
alter table game.loot_drop add constraint loot_drop_item_id_fk foreign key (item_id) references game.item (id);
alter table game.loot_drop add constraint loot_drop_coin_id_fk foreign key (coin_id) references game.coin (id);
alter table game.loot_opening add constraint loot_opening_player_id_fk foreign key (player_id) references game.player (id);
alter table game.loot_opening add constraint loot_opening_box_version_id_fk foreign key (box_version_id) references game.loot_box_version (id);
alter table game.loot_opening add constraint loot_opening_drop_id_fk foreign key (drop_id) references game.loot_drop (id);
alter table game.loot_opening add constraint loot_opening_order_item_id_fk foreign key (order_item_id) references pay.order_item (id);
alter table game.vehicle_model add constraint vehicle_model_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.vehicle_spec add constraint vehicle_spec_model_id_fk foreign key (model_id) references game.vehicle_model (id);
alter table game.vehicle_attachment add constraint vehicle_attachment_model_id_fk foreign key (model_id) references game.vehicle_model (id);
alter table game.livery add constraint livery_model_id_fk foreign key (model_id) references game.vehicle_model (id);
alter table game.livery add constraint livery_texture_id_fk foreign key (texture_id) references asset.texture (id);
alter table game.livery add constraint livery_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table game.player_vehicle add constraint player_vehicle_player_id_fk foreign key (player_id) references game.player (id);
alter table game.player_vehicle add constraint player_vehicle_model_id_fk foreign key (model_id) references game.vehicle_model (id);
alter table game.player_vehicle add constraint player_vehicle_inventory_id_fk foreign key (inventory_id) references game.inventory (id);
alter table game.player_vehicle add constraint player_vehicle_livery_id_fk foreign key (livery_id) references game.livery (id);
alter table game.player_vehicle_upgrade add constraint player_vehicle_upgrade_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.player_vehicle_upgrade add constraint player_vehicle_upgrade_upgrade_type_id_fk foreign key (upgrade_type_id) references game.upgrade_type (id);
alter table game.service_visit add constraint service_visit_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.service_visit add constraint service_visit_station_id_fk foreign key (station_id) references road.energy_station (id);
alter table game.service_visit add constraint service_visit_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
alter table game.driver_licence add constraint driver_licence_player_id_fk foreign key (player_id) references game.player (id);
alter table game.exam_question add constraint exam_question_topic_id_fk foreign key (topic_id) references core.code_value (id);
alter table game.exam_question add constraint exam_question_media_id_fk foreign key (media_id) references asset.media (id);
alter table game.exam_question add constraint exam_question_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table game.exam_attempt add constraint exam_attempt_player_id_fk foreign key (player_id) references game.player (id);
alter table game.violation add constraint violation_player_id_fk foreign key (player_id) references game.player (id);
alter table game.violation add constraint violation_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.violation add constraint violation_rule_id_fk foreign key (rule_id) references road.fine_rule (id);
alter table game.violation add constraint violation_point_id_fk foreign key (point_id) references road.enforcement_point (id);
alter table game.violation add constraint violation_evidence_media_id_fk foreign key (evidence_media_id) references asset.media (id);
alter table game.violation add constraint violation_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
alter table game.court_case add constraint court_case_player_id_fk foreign key (player_id) references game.player (id);
alter table game.court_case add constraint court_case_violation_id_fk foreign key (violation_id) references game.violation (id);
alter table game.vehicle_hold add constraint vehicle_hold_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.wanted_case add constraint wanted_case_player_id_fk foreign key (player_id) references game.player (id);
alter table game.wanted_case add constraint wanted_case_shard_id_fk foreign key (shard_id) references game.shard (id);
alter table game.patrol_stop add constraint patrol_stop_player_id_fk foreign key (player_id) references game.player (id);
alter table game.patrol_stop add constraint patrol_stop_officer_id_fk foreign key (officer_id) references game.character (id);
alter table game.patrol_stop add constraint patrol_stop_violation_id_fk foreign key (violation_id) references game.violation (id);
alter table game.police_unit_type add constraint police_unit_type_vehicle_model_id_fk foreign key (vehicle_model_id) references game.vehicle_model (id);
alter table game.roadblock_plan add constraint roadblock_plan_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table game.race_track add constraint race_track_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.race_gate add constraint race_gate_track_id_fk foreign key (track_id) references game.race_track (id);
alter table game.race add constraint race_track_id_fk foreign key (track_id) references game.race_track (id);
alter table game.race add constraint race_room_id_fk foreign key (room_id) references game.room (id);
alter table game.race_entry add constraint race_entry_race_id_fk foreign key (race_id) references game.race (id);
alter table game.race_entry add constraint race_entry_player_id_fk foreign key (player_id) references game.player (id);
alter table game.race_entry add constraint race_entry_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.race_entry add constraint race_entry_prize_entry_id_fk foreign key (prize_entry_id) references game.wallet_entry (id);
alter table game.replay add constraint replay_player_id_fk foreign key (player_id) references game.player (id);
alter table game.replay add constraint replay_race_entry_id_fk foreign key (race_entry_id) references game.race_entry (id);
alter table game.replay add constraint replay_file_id_fk foreign key (file_id) references asset.file (id);
alter table game.best_time add constraint best_time_track_id_fk foreign key (track_id) references game.race_track (id);
alter table game.best_time add constraint best_time_player_id_fk foreign key (player_id) references game.player (id);
alter table game.best_time add constraint best_time_replay_id_fk foreign key (replay_id) references game.replay (id);
alter table game.job_order add constraint job_order_player_id_fk foreign key (player_id) references game.player (id);
alter table game.job_order add constraint job_order_service_id_fk foreign key (service_id) references game.taxi_service (id);
alter table game.job_order add constraint job_order_passenger_id_fk foreign key (passenger_id) references game.character (id);
alter table game.job_order add constraint job_order_pickup_feature_id_fk foreign key (pickup_feature_id) references geo.feature (id);
alter table game.job_order add constraint job_order_dropoff_feature_id_fk foreign key (dropoff_feature_id) references geo.feature (id);
alter table game.mission add constraint mission_mode_id_fk foreign key (mode_id) references game.mode (id);
alter table game.mission add constraint mission_start_feature_id_fk foreign key (start_feature_id) references geo.feature (id);
alter table game.mission add constraint mission_period_id_fk foreign key (period_id) references hrt.period (id);
alter table game.mission_step add constraint mission_step_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.mission_step add constraint mission_step_target_feature_id_fk foreign key (target_feature_id) references geo.feature (id);
alter table game.mission_link add constraint mission_link_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.mission_link add constraint mission_link_requires_id_fk foreign key (requires_id) references game.mission (id);
alter table game.mission_run add constraint mission_run_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.mission_run add constraint mission_run_player_id_fk foreign key (player_id) references game.player (id);
alter table game.mission_run add constraint mission_run_room_id_fk foreign key (room_id) references game.room (id);
alter table game.story_episode add constraint story_episode_story_id_fk foreign key (story_id) references game.story (id);
alter table game.story_episode add constraint story_episode_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.character add constraint character_role_id_fk foreign key (role_id) references core.code_value (id);
alter table game.character add constraint character_person_id_fk foreign key (person_id) references hrt.person (id);
alter table game.character add constraint character_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.character add constraint character_voice_pack_id_fk foreign key (voice_pack_id) references asset.speech_pack (id);
alter table game.character add constraint character_home_feature_id_fk foreign key (home_feature_id) references geo.feature (id);
alter table game.character add constraint character_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table game.dialogue_node add constraint dialogue_node_character_id_fk foreign key (character_id) references game.character (id);
alter table game.dialogue_node add constraint dialogue_node_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.dialogue_choice add constraint dialogue_choice_from_node_id_fk foreign key (from_node_id) references game.dialogue_node (id);
alter table game.dialogue_choice add constraint dialogue_choice_to_node_id_fk foreign key (to_node_id) references game.dialogue_node (id);
alter table game.ai_talk add constraint ai_talk_player_id_fk foreign key (player_id) references game.player (id);
alter table game.ai_talk add constraint ai_talk_character_id_fk foreign key (character_id) references game.character (id);
alter table game.ai_talk add constraint ai_talk_language_id_fk foreign key (language_id) references core.language (id);
alter table game.ai_talk_message add constraint ai_talk_message_talk_id_fk foreign key (talk_id) references game.ai_talk (id);
alter table game.chatter_pack add constraint chatter_pack_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.chatter_pack add constraint chatter_pack_language_id_fk foreign key (language_id) references core.language (id);
alter table game.chatter_pack add constraint chatter_pack_reviewed_by_fk foreign key (reviewed_by) references iam.account (id);
alter table game.crowd_profile add constraint crowd_profile_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.traffic_profile add constraint traffic_profile_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.animal_type add constraint animal_type_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.spawn_point add constraint spawn_point_mode_id_fk foreign key (mode_id) references game.mode (id);
alter table game.spawn_point add constraint spawn_point_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.travel_point add constraint travel_point_stop_area_id_fk foreign key (stop_area_id) references road.stop_area (id);
alter table game.travel_point add constraint travel_point_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table game.travel_link add constraint travel_link_from_id_fk foreign key (from_id) references game.travel_point (id);
alter table game.travel_link add constraint travel_link_to_id_fk foreign key (to_id) references game.travel_point (id);
alter table game.travel_link add constraint travel_link_line_id_fk foreign key (line_id) references road.line (id);
alter table game.travel add constraint travel_player_id_fk foreign key (player_id) references game.player (id);
alter table game.travel add constraint travel_link_id_fk foreign key (link_id) references game.travel_link (id);
alter table game.travel add constraint travel_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.travel add constraint travel_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
alter table game.property_rule add constraint property_rule_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.property_rule add constraint property_rule_family_id_fk foreign key (family_id) references bld.family (id);
alter table game.property add constraint property_building_id_fk foreign key (building_id) references bld.building (id);
alter table game.property add constraint property_unit_id_fk foreign key (unit_id) references bld.unit (id);
alter table game.property add constraint property_owner_player_id_fk foreign key (owner_player_id) references game.player (id);
alter table game.property add constraint property_owner_crew_id_fk foreign key (owner_crew_id) references game.crew (id);
alter table game.property_deal add constraint property_deal_property_id_fk foreign key (property_id) references game.property (id);
alter table game.property_deal add constraint property_deal_seller_player_id_fk foreign key (seller_player_id) references game.player (id);
alter table game.property_deal add constraint property_deal_buyer_player_id_fk foreign key (buyer_player_id) references game.player (id);
alter table game.property_deal add constraint property_deal_buyer_crew_id_fk foreign key (buyer_crew_id) references game.crew (id);
alter table game.property_deal add constraint property_deal_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
alter table game.property_decor add constraint property_decor_property_id_fk foreign key (property_id) references game.property (id);
alter table game.property_decor add constraint property_decor_item_id_fk foreign key (item_id) references game.item (id);
alter table game.property_decor add constraint property_decor_placed_by_fk foreign key (placed_by) references game.player (id);
alter table game.home_visit add constraint home_visit_property_id_fk foreign key (property_id) references game.property (id);
alter table game.home_visit add constraint home_visit_guest_id_fk foreign key (guest_id) references game.player (id);
alter table game.business_type add constraint business_type_icon_asset_id_fk foreign key (icon_asset_id) references asset.asset (id);
alter table game.player_business add constraint player_business_property_id_fk foreign key (property_id) references game.property (id);
alter table game.player_business add constraint player_business_type_id_fk foreign key (type_id) references game.business_type (id);
alter table game.employee add constraint employee_business_id_fk foreign key (business_id) references game.player_business (id);
alter table game.employee add constraint employee_character_id_fk foreign key (character_id) references game.character (id);
alter table game.employee_trait_link add constraint employee_trait_link_employee_id_fk foreign key (employee_id) references game.employee (id);
alter table game.employee_trait_link add constraint employee_trait_link_trait_id_fk foreign key (trait_id) references game.employee_trait (id);
alter table game.business_hour add constraint business_hour_business_id_fk foreign key (business_id) references game.player_business (id);
alter table game.crew add constraint crew_emblem_media_id_fk foreign key (emblem_media_id) references asset.media (id);
alter table game.crew add constraint crew_home_unit_id_fk foreign key (home_unit_id) references geo.admin_unit (id);
alter table game.crew_member add constraint crew_member_crew_id_fk foreign key (crew_id) references game.crew (id);
alter table game.crew_member add constraint crew_member_player_id_fk foreign key (player_id) references game.player (id);
alter table game.crew_request add constraint crew_request_crew_id_fk foreign key (crew_id) references game.crew (id);
alter table game.crew_request add constraint crew_request_player_id_fk foreign key (player_id) references game.player (id);
alter table game.crew_goal add constraint crew_goal_crew_id_fk foreign key (crew_id) references game.crew (id);
alter table game.territory add constraint territory_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.territory add constraint territory_season_id_fk foreign key (season_id) references game.season (id);
alter table game.territory add constraint territory_holder_crew_id_fk foreign key (holder_crew_id) references game.crew (id);
alter table game.war add constraint war_territory_id_fk foreign key (territory_id) references game.territory (id);
alter table game.war add constraint war_attacker_id_fk foreign key (attacker_id) references game.crew (id);
alter table game.war add constraint war_defender_id_fk foreign key (defender_id) references game.crew (id);
alter table game.war add constraint war_winner_id_fk foreign key (winner_id) references game.crew (id);
alter table game.war_contribution add constraint war_contribution_war_id_fk foreign key (war_id) references game.war (id);
alter table game.war_contribution add constraint war_contribution_player_id_fk foreign key (player_id) references game.player (id);
alter table game.season_reward add constraint season_reward_season_id_fk foreign key (season_id) references game.season (id);
alter table game.season_reward add constraint season_reward_item_id_fk foreign key (item_id) references game.item (id);
alter table game.season_progress add constraint season_progress_season_id_fk foreign key (season_id) references game.season (id);
alter table game.season_progress add constraint season_progress_player_id_fk foreign key (player_id) references game.player (id);
alter table game.achievement add constraint achievement_item_id_fk foreign key (item_id) references game.item (id);
alter table game.player_achievement add constraint player_achievement_player_id_fk foreign key (player_id) references game.player (id);
alter table game.player_achievement add constraint player_achievement_achievement_id_fk foreign key (achievement_id) references game.achievement (id);
alter table game.leaderboard_entry add constraint leaderboard_entry_leaderboard_id_fk foreign key (leaderboard_id) references game.leaderboard (id);
alter table game.leaderboard_entry add constraint leaderboard_entry_player_id_fk foreign key (player_id) references game.player (id);
alter table game.daily_reward add constraint daily_reward_item_id_fk foreign key (item_id) references game.item (id);
alter table game.daily_claim add constraint daily_claim_player_id_fk foreign key (player_id) references game.player (id);
alter table game.daily_claim add constraint daily_claim_reward_id_fk foreign key (reward_id) references game.daily_reward (id);
alter table game.live_event add constraint live_event_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table game.live_event add constraint live_event_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table game.live_event_entry add constraint live_event_entry_event_id_fk foreign key (event_id) references game.live_event (id);
alter table game.live_event_entry add constraint live_event_entry_player_id_fk foreign key (player_id) references game.player (id);
alter table game.collectible add constraint collectible_item_id_fk foreign key (item_id) references game.item (id);
alter table game.collectible add constraint collectible_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table game.discovery add constraint discovery_player_id_fk foreign key (player_id) references game.player (id);
alter table game.discovery add constraint discovery_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table game.discovery add constraint discovery_collectible_id_fk foreign key (collectible_id) references game.collectible (id);
alter table game.outfit add constraint outfit_player_id_fk foreign key (player_id) references game.player (id);
alter table game.outfit_item add constraint outfit_item_outfit_id_fk foreign key (outfit_id) references game.outfit (id);
alter table game.outfit_item add constraint outfit_item_inventory_id_fk foreign key (inventory_id) references game.inventory (id);
alter table game.weapon add constraint weapon_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.combat_event add constraint combat_event_shard_id_fk foreign key (shard_id) references game.shard (id);
alter table game.combat_event add constraint combat_event_attacker_id_fk foreign key (attacker_id) references game.player (id);
alter table game.combat_event add constraint combat_event_victim_id_fk foreign key (victim_id) references game.player (id);
alter table game.combat_event add constraint combat_event_weapon_id_fk foreign key (weapon_id) references game.weapon (id);
alter table game.heist add constraint heist_mission_id_fk foreign key (mission_id) references game.mission (id);
alter table game.heist add constraint heist_building_id_fk foreign key (building_id) references bld.building (id);
alter table game.physics_object add constraint physics_object_type_id_fk foreign key (type_id) references core.code_value (id);
alter table game.room add constraint room_shard_id_fk foreign key (shard_id) references game.shard (id);
alter table game.room add constraint room_host_id_fk foreign key (host_id) references game.player (id);
alter table game.room_player add constraint room_player_room_id_fk foreign key (room_id) references game.room (id);
alter table game.room_player add constraint room_player_player_id_fk foreign key (player_id) references game.player (id);
alter table game.match_ticket add constraint match_ticket_player_id_fk foreign key (player_id) references game.player (id);
alter table game.match_ticket add constraint match_ticket_room_id_fk foreign key (room_id) references game.room (id);
alter table game.presence add constraint presence_player_id_fk foreign key (player_id) references game.player (id);
alter table game.presence add constraint presence_shard_id_fk foreign key (shard_id) references game.shard (id);
alter table game.presence add constraint presence_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.ride_share add constraint ride_share_vehicle_id_fk foreign key (vehicle_id) references game.player_vehicle (id);
alter table game.ride_share add constraint ride_share_passenger_id_fk foreign key (passenger_id) references game.player (id);
alter table game.cheat_signal add constraint cheat_signal_player_id_fk foreign key (player_id) references game.player (id);
alter table game.cheat_signal add constraint cheat_signal_reviewed_by_fk foreign key (reviewed_by) references iam.account (id);
alter table social.friendship add constraint friendship_requester_id_fk foreign key (requester_id) references iam.account (id);
alter table social.friendship add constraint friendship_addressee_id_fk foreign key (addressee_id) references iam.account (id);
alter table social.invite add constraint invite_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.invite_use add constraint invite_use_invite_id_fk foreign key (invite_id) references social.invite (id);
alter table social.invite_use add constraint invite_use_new_account_id_fk foreign key (new_account_id) references iam.account (id);
alter table social.invite_use add constraint invite_use_reward_entry_id_fk foreign key (reward_entry_id) references game.wallet_entry (id);
alter table social.party add constraint party_leader_id_fk foreign key (leader_id) references iam.account (id);
alter table social.party_member add constraint party_member_party_id_fk foreign key (party_id) references social.party (id);
alter table social.party_member add constraint party_member_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.channel add constraint channel_shard_id_fk foreign key (shard_id) references game.shard (id);
alter table social.channel add constraint channel_party_id_fk foreign key (party_id) references social.party (id);
alter table social.channel add constraint channel_crew_id_fk foreign key (crew_id) references game.crew (id);
alter table social.channel add constraint channel_room_id_fk foreign key (room_id) references game.room (id);
alter table social.channel add constraint channel_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table social.channel_member add constraint channel_member_channel_id_fk foreign key (channel_id) references social.channel (id);
alter table social.channel_member add constraint channel_member_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.message add constraint message_channel_id_fk foreign key (channel_id) references social.channel (id);
alter table social.message add constraint message_sender_id_fk foreign key (sender_id) references iam.account (id);
alter table social.emote add constraint emote_animation_id_fk foreign key (animation_id) references asset.animation (id);
alter table social.emote add constraint emote_item_id_fk foreign key (item_id) references game.item (id);
alter table social.word_rule add constraint word_rule_language_id_fk foreign key (language_id) references core.language (id);
alter table social.voice_room add constraint voice_room_channel_id_fk foreign key (channel_id) references social.channel (id);
alter table social.voice_presence add constraint voice_presence_voice_room_id_fk foreign key (voice_room_id) references social.voice_room (id);
alter table social.voice_presence add constraint voice_presence_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.voice_mute add constraint voice_mute_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.voice_mute add constraint voice_mute_target_id_fk foreign key (target_id) references iam.account (id);
alter table social.report add constraint report_reporter_id_fk foreign key (reporter_id) references iam.account (id);
alter table social.report add constraint report_target_account_id_fk foreign key (target_account_id) references iam.account (id);
alter table social.report add constraint report_case_id_fk foreign key (case_id) references social.moderation_case (id);
alter table social.voice_clip add constraint voice_clip_report_id_fk foreign key (report_id) references social.report (id);
alter table social.voice_clip add constraint voice_clip_file_id_fk foreign key (file_id) references asset.file (id);
alter table social.voice_clip add constraint voice_clip_speaker_id_fk foreign key (speaker_id) references iam.account (id);
alter table social.moderation_case add constraint moderation_case_target_account_id_fk foreign key (target_account_id) references iam.account (id);
alter table social.moderation_case add constraint moderation_case_assignee_id_fk foreign key (assignee_id) references iam.account (id);
alter table social.sanction add constraint sanction_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.sanction add constraint sanction_case_id_fk foreign key (case_id) references social.moderation_case (id);
alter table social.sanction add constraint sanction_issued_by_fk foreign key (issued_by) references iam.account (id);
alter table social.appeal add constraint appeal_sanction_id_fk foreign key (sanction_id) references social.sanction (id);
alter table social.appeal add constraint appeal_decided_by_fk foreign key (decided_by) references iam.account (id);
alter table social.post add constraint post_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.post add constraint post_media_id_fk foreign key (media_id) references asset.media (id);
alter table social.post add constraint post_replay_id_fk foreign key (replay_id) references game.replay (id);
alter table social.post add constraint post_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table social.post_reaction add constraint post_reaction_post_id_fk foreign key (post_id) references social.post (id);
alter table social.post_reaction add constraint post_reaction_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.post_comment add constraint post_comment_post_id_fk foreign key (post_id) references social.post (id);
alter table social.post_comment add constraint post_comment_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.share_link add constraint share_link_account_id_fk foreign key (account_id) references iam.account (id);
alter table social.gift add constraint gift_from_id_fk foreign key (from_id) references iam.account (id);
alter table social.gift add constraint gift_to_id_fk foreign key (to_id) references iam.account (id);
alter table social.gift add constraint gift_item_id_fk foreign key (item_id) references game.item (id);
alter table ops.experiment_member add constraint experiment_member_experiment_id_fk foreign key (experiment_id) references ops.experiment (id);
alter table ops.experiment_member add constraint experiment_member_account_id_fk foreign key (account_id) references iam.account (id);
alter table ops.config add constraint config_changed_by_fk foreign key (changed_by) references iam.account (id);
alter table ops.client_error_sample add constraint client_error_sample_error_id_fk foreign key (error_id) references ops.client_error (id);
alter table ops.perf_sample add constraint perf_sample_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table ops.support_ticket add constraint support_ticket_account_id_fk foreign key (account_id) references iam.account (id);
alter table ops.support_ticket add constraint support_ticket_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table ops.support_ticket add constraint support_ticket_assignee_id_fk foreign key (assignee_id) references iam.account (id);
alter table ops.support_message add constraint support_message_ticket_id_fk foreign key (ticket_id) references ops.support_ticket (id);
alter table ops.support_message add constraint support_message_author_id_fk foreign key (author_id) references iam.account (id);
alter table ops.support_message add constraint support_message_file_id_fk foreign key (file_id) references asset.file (id);
alter table ops.deployment add constraint deployment_deployed_by_fk foreign key (deployed_by) references iam.account (id);
alter table pipe.attribution_line add constraint attribution_line_release_id_fk foreign key (release_id) references pipe.release (id);
alter table pipe.attribution_line add constraint attribution_line_data_source_id_fk foreign key (data_source_id) references pipe.data_source (id);
alter table pipe.imagery_scene add constraint imagery_scene_dataset_id_fk foreign key (dataset_id) references pipe.dataset (id);
alter table pipe.imagery_scene add constraint imagery_scene_file_id_fk foreign key (file_id) references asset.file (id);
alter table geo.sport_ground add constraint sport_ground_id_fk foreign key (id) references geo.feature (id) on delete cascade;
alter table geo.sport_ground add constraint sport_ground_sport_id_fk foreign key (sport_id) references core.code_value (id);
alter table geo.sport_ground add constraint sport_ground_surface_id_fk foreign key (surface_id) references core.code_value (id);
alter table geo.ground_area add constraint ground_area_material_id_fk foreign key (material_id) references asset.material (id);
alter table geo.ground_area add constraint ground_area_tile_id_fk foreign key (tile_id) references geo.tile (id);
alter table geo.ground_area add constraint ground_area_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.range_rule add constraint range_rule_segment_id_fk foreign key (segment_id) references road.segment (id);
alter table road.range_rule add constraint range_rule_source_id_fk foreign key (source_id) references pipe.data_source (id);
alter table road.destination_sign add constraint destination_sign_from_segment_id_fk foreign key (from_segment_id) references road.segment (id);
alter table road.destination_sign add constraint destination_sign_to_segment_id_fk foreign key (to_segment_id) references road.segment (id);
alter table road.destination_sign add constraint destination_sign_destination_unit_id_fk foreign key (destination_unit_id) references geo.admin_unit (id);
alter table road.plate_format add constraint plate_format_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table road.fleet_vehicle add constraint fleet_vehicle_operator_id_fk foreign key (operator_id) references road.operator (id);
alter table road.fleet_vehicle add constraint fleet_vehicle_vehicle_model_id_fk foreign key (vehicle_model_id) references game.vehicle_model (id);
alter table biz.brand add constraint brand_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table biz.brand add constraint brand_logo_media_id_fk foreign key (logo_media_id) references asset.media (id);
alter table biz.shop_sign add constraint shop_sign_branch_id_fk foreign key (branch_id) references biz.branch (id);
alter table biz.shop_sign add constraint shop_sign_facade_id_fk foreign key (facade_id) references bld.facade (id);
alter table biz.oauth_grant add constraint oauth_grant_client_id_fk foreign key (client_id) references biz.api_client (id);
alter table biz.oauth_grant add constraint oauth_grant_account_id_fk foreign key (account_id) references iam.account (id);
alter table pay.tax_rate add constraint tax_rate_legal_document_id_fk foreign key (legal_document_id) references core.legal_document (id);
alter table game.stunt_zone add constraint stunt_zone_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.stunt_score add constraint stunt_score_zone_id_fk foreign key (zone_id) references game.stunt_zone (id);
alter table game.stunt_score add constraint stunt_score_player_id_fk foreign key (player_id) references game.player (id);
alter table game.stunt_score add constraint stunt_score_replay_id_fk foreign key (replay_id) references game.replay (id);
alter table game.map_marker add constraint map_marker_player_id_fk foreign key (player_id) references game.player (id);
alter table game.metro_design add constraint metro_design_stop_area_id_fk foreign key (stop_area_id) references road.stop_area (id);
alter table game.metro_design add constraint metro_design_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table game.parked_vehicle_rule add constraint parked_vehicle_rule_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table ai.provider add constraint provider_service_id_fk foreign key (service_id) references ops.external_service (id);
alter table ai.model add constraint model_provider_id_fk foreign key (provider_id) references ai.provider (id);
alter table ai.model_version add constraint model_version_model_id_fk foreign key (model_id) references ai.model (id);
alter table ai.model_version add constraint model_version_file_id_fk foreign key (file_id) references asset.file (id);
alter table ai.route_step add constraint route_step_route_id_fk foreign key (route_id) references ai.route (id);
alter table ai.route_step add constraint route_step_model_id_fk foreign key (model_id) references ai.model (id);
alter table ai.prompt add constraint prompt_route_id_fk foreign key (route_id) references ai.route (id);
alter table ai.prompt_version add constraint prompt_version_prompt_id_fk foreign key (prompt_id) references ai.prompt (id);
alter table ai.prompt_version add constraint prompt_version_made_by_fk foreign key (made_by) references iam.account (id);
alter table ai.call add constraint call_account_id_fk foreign key (account_id) references iam.account (id);
alter table ai.call add constraint call_organisation_id_fk foreign key (organisation_id) references biz.organisation (id);
alter table ai.call add constraint call_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table ai.call add constraint call_prompt_version_id_fk foreign key (prompt_version_id) references ai.prompt_version (id);
alter table ai.usage_day add constraint usage_day_account_id_fk foreign key (account_id) references iam.account (id);
alter table ai.usage_day add constraint usage_day_model_id_fk foreign key (model_id) references ai.model (id);
alter table ai.result_cache add constraint result_cache_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table ai.translation add constraint translation_source_language_id_fk foreign key (source_language_id) references core.language (id);
alter table ai.translation add constraint translation_target_language_id_fk foreign key (target_language_id) references core.language (id);
alter table ai.translation add constraint translation_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table ai.translation add constraint translation_reviewed_by_fk foreign key (reviewed_by) references iam.account (id);
alter table ai.translation_job add constraint translation_job_source_language_id_fk foreign key (source_language_id) references core.language (id);
alter table ai.translation_job add constraint translation_job_target_language_id_fk foreign key (target_language_id) references core.language (id);
alter table ai.translation_job add constraint translation_job_translation_id_fk foreign key (translation_id) references ai.translation (id);
alter table ai.text_embedding add constraint text_embedding_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table ai.text_embedding add constraint text_embedding_language_id_fk foreign key (language_id) references core.language (id);
alter table ai.text_embedding add constraint text_embedding_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table ai.image_embedding add constraint image_embedding_media_id_fk foreign key (media_id) references asset.media (id);
alter table ai.image_embedding add constraint image_embedding_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table ai.image_embedding add constraint image_embedding_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table ai.embedding_job add constraint embedding_job_model_version_id_fk foreign key (model_version_id) references ai.model_version (id);
alter table asset.offline_pack add constraint offline_pack_admin_unit_id_fk foreign key (admin_unit_id) references geo.admin_unit (id);
alter table asset.offline_pack add constraint offline_pack_heritage_object_id_fk foreign key (heritage_object_id) references hrt.heritage_object (id);
alter table asset.offline_pack add constraint offline_pack_tour_id_fk foreign key (tour_id) references tour.tour (id);
alter table asset.offline_pack add constraint offline_pack_language_id_fk foreign key (language_id) references core.language (id);
alter table asset.offline_pack_language add constraint offline_pack_language_pack_id_fk foreign key (pack_id) references asset.offline_pack (id);
alter table asset.offline_pack_language add constraint offline_pack_language_language_id_fk foreign key (language_id) references core.language (id);
alter table asset.offline_pack_version add constraint offline_pack_version_pack_id_fk foreign key (pack_id) references asset.offline_pack (id);
alter table asset.offline_pack_version add constraint offline_pack_version_map_release_id_fk foreign key (map_release_id) references pipe.release (id);
alter table asset.offline_pack_version add constraint offline_pack_version_manifest_file_id_fk foreign key (manifest_file_id) references asset.file (id);
alter table asset.offline_pack_version add constraint offline_pack_version_signing_key_id_fk foreign key (signing_key_id) references asset.signing_key (id);
alter table asset.offline_pack_version add constraint offline_pack_version_delta_from_id_fk foreign key (delta_from_id) references asset.offline_pack_version (id);
alter table asset.offline_pack_file add constraint offline_pack_file_version_id_fk foreign key (version_id) references asset.offline_pack_version (id);
alter table asset.offline_pack_file add constraint offline_pack_file_file_id_fk foreign key (file_id) references asset.file (id);
alter table asset.offline_download add constraint offline_download_version_id_fk foreign key (version_id) references asset.offline_pack_version (id);
alter table asset.offline_download add constraint offline_download_account_id_fk foreign key (account_id) references iam.account (id);
alter table asset.offline_download add constraint offline_download_device_id_fk foreign key (device_id) references iam.device (id);
alter table tour.ar_anchor add constraint ar_anchor_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.ar_overlay add constraint ar_overlay_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.ar_overlay add constraint ar_overlay_anchor_id_fk foreign key (anchor_id) references tour.ar_anchor (id);
alter table tour.ar_overlay add constraint ar_overlay_media_id_fk foreign key (media_id) references asset.media (id);
alter table tour.ar_overlay add constraint ar_overlay_asset_id_fk foreign key (asset_id) references asset.asset (id);
alter table tour.ar_overlay add constraint ar_overlay_hypothesis_id_fk foreign key (hypothesis_id) references hrt.hypothesis (id);
alter table tour.ar_challenge add constraint ar_challenge_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.ar_challenge add constraint ar_challenge_anchor_id_fk foreign key (anchor_id) references tour.ar_anchor (id);
alter table tour.ar_challenge add constraint ar_challenge_period_id_fk foreign key (period_id) references hrt.period (id);
alter table tour.ar_challenge add constraint ar_challenge_item_id_fk foreign key (item_id) references game.item (id);
alter table tour.ar_challenge_run add constraint ar_challenge_run_challenge_id_fk foreign key (challenge_id) references tour.ar_challenge (id);
alter table tour.ar_challenge_run add constraint ar_challenge_run_account_id_fk foreign key (account_id) references iam.account (id);
alter table tour.ar_challenge_run add constraint ar_challenge_run_photo_media_id_fk foreign key (photo_media_id) references asset.media (id);
alter table tour.ar_challenge_run add constraint ar_challenge_run_xp_entry_id_fk foreign key (xp_entry_id) references game.xp_entry (id);
alter table tour.ar_session add constraint ar_session_host_id_fk foreign key (host_id) references iam.account (id);
alter table tour.ar_session add constraint ar_session_feature_id_fk foreign key (feature_id) references geo.feature (id);
alter table tour.ar_session_member add constraint ar_session_member_session_id_fk foreign key (session_id) references tour.ar_session (id);
alter table tour.ar_session_member add constraint ar_session_member_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification_template add constraint notification_template_topic_id_fk foreign key (topic_id) references iam.notification_topic (id);
alter table iam.notification_template_version add constraint notification_template_version_template_id_fk foreign key (template_id) references iam.notification_template (id);
alter table iam.notification_preference add constraint notification_preference_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification_preference add constraint notification_preference_topic_id_fk foreign key (topic_id) references iam.notification_topic (id);
alter table iam.quiet_hours add constraint quiet_hours_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification_delivery add constraint notification_delivery_notification_id_fk foreign key (notification_id) references iam.notification (id);
alter table iam.notification_delivery add constraint notification_delivery_service_id_fk foreign key (service_id) references ops.external_service (id);
alter table iam.notification_bounce add constraint notification_bounce_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.notification_bounce add constraint notification_bounce_service_id_fk foreign key (service_id) references ops.external_service (id);
alter table iam.mfa_method add constraint mfa_method_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.mfa_backup_code add constraint mfa_backup_code_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.mfa_challenge add constraint mfa_challenge_account_id_fk foreign key (account_id) references iam.account (id);
alter table iam.mfa_challenge add constraint mfa_challenge_session_id_fk foreign key (session_id) references iam.session (id);
alter table iam.mfa_challenge add constraint mfa_challenge_method_id_fk foreign key (method_id) references iam.mfa_method (id);
alter table ops.event_outbox add constraint event_outbox_event_type_id_fk foreign key (event_type_id) references ops.event_type (id);
alter table ops.event_log add constraint event_log_event_type_id_fk foreign key (event_type_id) references ops.event_type (id);
create index on core.code_value (parent_id);
create index on core.legal_constant (unit_id);
create index on core.legal_constant (legal_document_id);
create index on pipe.dataset (data_source_id);
create index on pipe.dataset using gist (coverage);
create index on pipe.layer (quality_tier_id);
create index on pipe.layer_dataset (dataset_id);
create index on pipe.import_run (release_id);
create index on pipe.import_run (layer_id);
create index on pipe.import_error (import_run_id);
create index on pipe.source_record (feature_id);
create index on pipe.source_record (first_import_id);
create index on pipe.source_record (last_import_id);
create index on pipe.feature_match (merged_record_id);
create index on pipe.feature_match (decided_by);
create index on pipe.field_provenance (data_source_id);
create index on pipe.validation_rule (layer_id);
create index on pipe.validation_result (rule_id);
create index on pipe.validation_result (feature_id);
create index on pipe.validation_result (build_id);
create index on pipe.validation_result (resolved_by);
create index on pipe.build (triggered_by);
create index on pipe.release (build_id);
create index on pipe.release (published_by);
create index on pipe.release_area (admin_unit_id);
create index on pipe.release_area (quality_tier_id);
create index on pipe.release_area (reviewed_by);
create index on pipe.feature_revision (changed_by);
create index on pipe.feature_revision (import_run_id);
create index on pipe.feature_revision (suggestion_id);
create index on pipe.edit_suggestion (feature_id);
create index on pipe.edit_suggestion (account_id);
create index on pipe.edit_suggestion using gist (location);
create index on pipe.edit_suggestion (duplicate_of);
create index on pipe.edit_suggestion (state, created_at);
create index on pipe.suggestion_evidence (suggestion_id);
create index on pipe.suggestion_evidence (media_id);
create index on pipe.suggestion_evidence using gist (location);
create index on pipe.suggestion_review (reviewer_id);
create index on pipe.contribution_reward (wallet_entry_id);
create index on pipe.contribution_reward (item_id);
create index on geo.feature (admin_unit_id);
create index on geo.feature (tile_id);
create index on geo.feature (quality_tier_id);
create index on geo.feature using gist (centroid);
create index on geo.feature (class, admin_unit_id);
create index on geo.feature (source_id, source_ref);
create index on geo.feature_name (language_id);
create index on geo.feature_name (search_key);
create index on geo.feature_link (to_id);
create index on geo.admin_unit (parent_id);
create index on geo.admin_unit using gist (boundary);
create index on geo.admin_unit using gist (label_point);
create index on geo.admin_unit (source_id);
create index on geo.admin_unit_code (admin_unit_id);
create index on geo.street (admin_unit_id);
create index on geo.street (search_key);
create index on geo.street (source_id);
create index on geo.address (admin_unit_id);
create index on geo.address using gist (location);
create index on geo.address (source_id);
create index on geo.address (street_id, house_number);
create index on geo.feature_address (address_id);
create index on geo.parcel using gist (shape);
create index on geo.parcel (land_use_id);
create index on geo.parcel (source_id);
create index on geo.land_use_area (use_id);
create index on geo.land_use_area using gist (shape);
create index on geo.land_cover_area using gist (shape);
create index on geo.land_cover_area (tile_id);
create index on geo.land_cover_area (source_id);
create index on geo.water_body using gist (shape);
create index on geo.waterway using gist (path);
create index on geo.green_area using gist (shape);
create index on geo.tree_species (asset_id);
create index on geo.tree (species_id);
create index on geo.tree using gist (location);
create index on geo.planting_rule (species_id);
create index on geo.elevation_layer (dataset_id);
create index on geo.elevation_layer using gist (coverage);
create index on geo.elevation_tile (tile_id);
create index on geo.elevation_tile (file_id);
create index on geo.terrain_edit using gist (shape);
create index on geo.terrain_edit (build_id);
create index on geo.tile (parent_id);
create index on geo.tile using gist (bounds);
create index on geo.tile using gist (origin);
create index on geo.poi (category_id);
create index on geo.poi using gist (location);
create index on geo.poi (building_id);
create index on geo.poi (branch_id);
create index on geo.poi (source_id);
create index on geo.street_object (type_id);
create index on geo.street_object using gist (location);
create index on geo.street_object (asset_id);
create index on geo.search_entry (feature_id);
create index on geo.search_entry (address_id);
create index on geo.search_entry (admin_unit_id);
create index on geo.search_entry using gist (location);
create index on bld.family (default_roof_id);
create index on bld.family (facade_style_id);
create index on bld.family_rule (family_id);
create index on bld.family_rule (admin_unit_id);
create index on bld.building using gist (footprint);
create index on bld.building (floors);
create index on bld.building (family_id);
create index on bld.building (use_id);
create index on bld.building (parcel_id);
create index on bld.building (cadastre_number);
create index on bld.height_estimate (data_source_id);
create index on bld.building_part (building_id);
create index on bld.building_part using gist (footprint);
create index on bld.building_solid using gist (shape);
create index on bld.building_solid (source_id);
create index on bld.surface (building_id);
create index on bld.surface (parent_id);
create index on bld.surface using gist (shape);
create index on bld.surface (material_id);
create index on bld.roof (shape_id);
create index on bld.roof (material_id);
create index on bld.roof (source_id);
create index on bld.appearance (facade_style_id);
create index on bld.appearance (wall_material_id);
create index on bld.appearance (source_id);
create index on bld.facade_style (ornament_id);
create index on bld.facade (photo_reference_id);
create index on bld.facade (source_id);
create index on bld.facade_element (facade_id);
create index on bld.facade_element (kind_id);
create index on bld.facade_element (asset_id);
create index on bld.entrance (building_id);
create index on bld.entrance using gist (location);
create index on bld.entrance (source_id);
create index on bld.building_use (building_id);
create index on bld.building_use (use_id);
create index on bld.building_use (source_id);
create index on bld.risk (data_source_id);
create index on bld.building_operation (building_id);
create index on bld.building_operation (source_id);
create index on bld.structure using gist (shape);
create index on bld.landmark (category_id);
create index on bld.landmark (quality_tier_id);
create index on bld.landmark (card_media_id);
create index on bld.landmark_part (material_id);
create index on bld.landmark_fact (landmark_id);
create index on bld.interior (building_id);
create index on bld.interior (rule_id);
create index on bld.interior (asset_version_id);
create index on bld.interior_rule (use_id);
create index on bld.floor using gist (outline);
create index on bld.room (use_id);
create index on bld.room using gist (outline);
create index on bld.room (organisation_id);
create index on bld.wall (floor_id);
create index on bld.wall (material_id);
create index on bld.opening (wall_id);
create index on bld.opening (room_a_id);
create index on bld.opening (room_b_id);
create index on bld.vertical_link (interior_id);
create index on bld.vertical_link (from_floor_id);
create index on bld.vertical_link (to_floor_id);
create index on bld.furniture_type (asset_id);
create index on bld.furniture (room_id);
create index on bld.furniture (type_id);
create index on bld.interior_measurement (interior_id);
create index on bld.interior_measurement (photo_reference_id);
create index on bld.waypoint (floor_id);
create index on bld.waypoint_link (to_id);
create index on asset.file (sha256);
create index on asset.asset (current_version_id);
create index on asset.version (made_by);
create index on asset.version (approved_by);
create index on asset.lod (file_id);
create index on asset.material (texture_id);
create index on asset.texture (asset_id);
create index on asset.texture (file_id);
create index on asset.ornament (period_id);
create index on asset.ornament (texture_id);
create index on asset.animation (asset_id);
create index on asset.animation (file_id);
create index on asset.sound (asset_id);
create index on asset.sound (file_id);
create index on asset.music_track (file_id);
create index on asset.radio_station (admin_unit_id);
create index on asset.radio_item (track_id);
create index on asset.radio_item (creative_id);
create index on asset.speech_pack (language_id);
create index on asset.speech_pack (file_id);
create index on asset.media (file_id);
create index on asset.media using gist (location);
create index on asset.media (uploaded_by);
create index on asset.feature_media (media_id);
create index on asset.placement (asset_version_id);
create index on asset.placement (feature_id);
create index on asset.placement using gist (position);
create index on asset.tileset (layer_id);
create index on asset.tile_content (tile_id);
create index on asset.tile_content (file_id);
create index on asset.splat (feature_id);
create index on asset.splat (version_id);
create index on asset.point_cloud (feature_id);
create index on asset.point_cloud (capture_session_id);
create index on asset.point_cloud (file_id);
create index on asset.point_cloud using gist (coverage);
create index on capture.project (feature_id);
create index on capture.project (admin_unit_id);
create index on capture.project (target_tier_id);
create index on capture.project (lead_id);
create index on capture.permit (project_id);
create index on capture.permit using gist (area);
create index on capture.permit (legal_document_id);
create index on capture.permit (file_id);
create index on capture.restricted_zone using gist (shape);
create index on capture.restricted_zone (legal_document_id);
create index on capture.grid_cell using gist (shape);
create index on capture.session (project_id);
create index on capture.session (cell_id);
create index on capture.session (device_id);
create index on capture.session (permit_id);
create index on capture.session (operator_id);
create index on capture.session using gist (track);
create index on capture.frame (media_id);
create index on capture.frame using gist (position);
create index on capture.control_point using gist (position);
create index on capture.photo_reference (media_id);
create index on capture.photo_reference (feature_id);
create index on capture.detection (frame_id);
create index on capture.detection (feature_id);
create index on capture.anonymisation_run (session_id);
create index on capture.anonymisation_run (checked_by);
create index on capture.commission_review (session_id);
create index on capture.commission_review using gist (cut_area);
create index on capture.reconstruction (project_id);
create index on capture.reconstruction (output_version_id);
create index on capture.reconstruction_input (session_id);
create index on capture.visual_check (feature_id);
create index on capture.visual_check (photo_reference_id);
create index on capture.visual_check (render_media_id);
create index on capture.visual_check (release_id);
create index on road.node using gist (location);
create index on road.node (junction_id);
create index on road.segment (from_node_id);
create index on road.segment (to_node_id);
create index on road.segment (street_id);
create index on road.segment using gist (path);
create index on road.segment (surface_id);
create index on road.segment (structure_id);
create index on road.class_default (legal_document_id);
create index on road.lane using gist (path);
create index on road.lane_boundary (segment_id);
create index on road.lane_boundary (left_lane_id);
create index on road.lane_boundary (right_lane_id);
create index on road.lane_boundary using gist (path);
create index on road.lane_connection (to_lane_id);
create index on road.lane_connection (via_junction_id);
create index on road.lane_connection using gist (path);
create index on road.junction using gist (shape);
create index on road.conflict (junction_id);
create index on road.conflict (connection_b_id);
create index on road.turn_restriction (from_segment_id);
create index on road.turn_restriction (via_node_id);
create index on road.turn_restriction (to_segment_id);
create index on road.turn_restriction (source_id);
create index on road.speed_limit (segment_id);
create index on road.speed_limit (source_id);
create index on road.access_rule (segment_id);
create index on road.access_rule (source_id);
create index on road.crossing (segment_id);
create index on road.crossing using gist (location);
create index on road.surface_area using gist (shape);
create index on road.surface_area (material_id);
create index on road.surface_area (segment_id);
create index on road.marking (segment_id);
create index on road.marking (kind_id);
create index on road.marking using gist (shape);
create index on road.sign_type (face_asset_id);
create index on road.sign_type (legal_document_id);
create index on road.sign (type_id);
create index on road.sign using gist (location);
create index on road.sign (segment_id);
create index on road.signal_controller (junction_id);
create index on road.signal_controller (source_id);
create index on road.signal_head (signal_group_id);
create index on road.signal_head using gist (location);
create index on road.signal_head (asset_id);
create index on road.signal_group_connection (connection_id);
create index on road.parking using gist (shape);
create index on road.parking (organisation_id);
create index on road.parking_space (parking_id);
create index on road.parking_space using gist (shape);
create index on road.tariff (organisation_id);
create index on road.tariff (currency_id);
create index on road.toll_gate (segment_id);
create index on road.toll_gate (tariff_id);
create index on road.energy_station (branch_id);
create index on road.energy_station using gist (location);
create index on road.energy_price (station_id);
create index on road.energy_price (unit_id);
create index on road.energy_price (source_id);
create index on road.enforcement_point using gist (location);
create index on road.enforcement_point (segment_id);
create index on road.enforcement_point (source_id);
create index on road.fine_rule (legal_document_id);
create index on road.closure (segment_id);
create index on road.closure (source_id);
create index on road.accident using gist (location);
create index on road.accident (segment_id);
create index on road.accident (cause_id);
create index on road.accident (source_id);
create index on road.rail_segment using gist (path);
create index on road.rail_switch using gist (location);
create index on road.rail_signal using gist (location);
create index on road.operator (organisation_id);
create index on road.stop_area (interior_id);
create index on road.stop (area_id);
create index on road.stop using gist (location);
create index on road.stop (segment_id);
create index on road.stop_entrance (area_id);
create index on road.stop_entrance using gist (location);
create index on road.pattern (line_id);
create index on road.pattern using gist (path);
create index on road.pattern_stop (stop_id);
create index on road.pattern_segment (feature_id);
create index on road.trip (pattern_id);
create index on road.trip (calendar_id);
create index on road.trip (source_id);
create index on road.fare (operator_id);
create index on road.vehicle_position (line_id);
create index on road.vehicle_position (trip_id);
create index on road.vehicle_position using gist (location);
create index on road.service_alert (line_id);
create index on road.service_alert (stop_id);
create index on road.airport (stop_area_id);
create index on road.airport_area using gist (shape);
create index on road.airport_area (surface_id);
create index on road.airport_gate using gist (location);
create index on road.cableway using gist (path);
create index on road.cableway (line_id);
create index on road.shared_vehicle_station (operator_id);
create index on road.shared_vehicle_station using gist (location);
create index on road.od_flow (to_unit_id);
create index on road.od_flow (data_source_id);
create index on twin.thing (feature_id);
create index on twin.thing (organisation_id);
create index on twin.thing (gateway_id);
create index on twin.gateway using gist (location);
create index on twin.thing_location (thing_id);
create index on twin.thing_location using gist (location);
create index on twin.datastream (sensor_id);
create index on twin.datastream (property_id);
create index on twin.datastream (unit_id);
create index on twin.weather (data_source_id);
create index on twin.weather_alert (admin_unit_id);
create index on twin.weather_alert (data_source_id);
create index on twin.alert (datastream_id);
create index on twin.alert (feature_id);
create index on twin.alert (rule_id);
create index on twin.alert (acknowledged_by);
create index on twin.alert_rule (datastream_id);
create index on twin.hazard_zone using gist (shape);
create index on twin.hazard_zone (source_id);
create index on twin.utility_network (owner_id);
create index on twin.utility_node (network_id);
create index on twin.utility_node (kind_id);
create index on twin.utility_node using gist (location);
create index on twin.utility_segment (network_id);
create index on twin.utility_segment (from_node_id);
create index on twin.utility_segment (to_node_id);
create index on twin.utility_segment using gist (path);
create index on twin.project (admin_unit_id);
create index on twin.project (owner_id);
create index on twin.project using gist (shape);
create index on twin.project_member (account_id);
create index on twin.variant_object (variant_id);
create index on twin.variant_object (replaces_feature_id);
create index on twin.variant_object using gist (shape);
create index on twin.variant_object (asset_version_id);
create index on twin.project_document (project_id);
create index on twin.project_document (file_id);
create index on twin.project_comment (project_id);
create index on twin.project_comment (variant_id);
create index on twin.project_comment (account_id);
create index on twin.project_comment using gist (location);
create index on twin.scenario (admin_unit_id);
create index on twin.scenario (variant_id);
create index on twin.scenario (created_by);
create index on twin.scenario_run (scenario_id);
create index on twin.scenario_run (result_file_id);
create index on twin.scenario_result (feature_id);
create index on twin.citizen_report (account_id);
create index on twin.citizen_report (category_id);
create index on twin.citizen_report (feature_id);
create index on twin.citizen_report (admin_unit_id);
create index on twin.citizen_report using gist (location);
create index on twin.citizen_report (assigned_org_id);
create index on twin.citizen_report_event (report_id);
create index on twin.citizen_report_event (media_id);
create index on twin.citizen_report_event (actor_id);
create index on twin.maintenance_work (feature_id);
create index on twin.maintenance_work (organisation_id);
create index on twin.maintenance_work (report_id);
create index on twin.camera (thing_id);
create index on twin.camera using gist (location);
create index on twin.indicator (unit_id);
create index on twin.indicator (source_id);
create index on twin.indicator_value (admin_unit_id);
create index on twin.view_point (owner_id);
create index on twin.view_point (project_id);
create index on twin.view_point using gist (camera);
create index on hrt.period (parent_id);
create index on hrt.heritage_object (main_period_id);
create index on hrt.register_entry (heritage_object_id);
create index on hrt.register_entry using gist (geocoded_point);
create index on hrt.register_entry (legal_document_id);
create index on hrt.world_heritage_component (heritage_object_id);
create index on hrt.world_heritage_component using gist (location);
create index on hrt.phase (heritage_object_id);
create index on hrt.phase (period_id);
create index on hrt.person_role (person_id);
create index on hrt.inscription (heritage_object_id);
create index on hrt.inscription (surface_id);
create index on hrt.inscription (media_id);
create index on hrt.protection_zone (heritage_object_id);
create index on hrt.protection_zone using gist (shape);
create index on hrt.protection_zone (legal_document_id);
create index on hrt.condition_survey (heritage_object_id);
create index on hrt.condition_survey (surveyor_id);
create index on hrt.condition_survey (report_file_id);
create index on hrt.conservation_work (heritage_object_id);
create index on hrt.conservation_work (organisation_id);
create index on hrt.source_document (media_id);
create index on hrt.heritage_source (document_id);
create index on hrt.model (heritage_object_id);
create index on hrt.model (version_id);
create index on hrt.model (period_id);
create index on hrt.model (reconstruction_id);
create index on hrt.hypothesis (model_id);
create index on hrt.hypothesis (author_id);
create index on hrt.hypothesis_evidence (document_id);
create index on hrt.annotation (model_id);
create index on tour.attraction (category_id);
create index on tour.attraction (heritage_object_id);
create index on tour.attraction (branch_id);
create index on tour.attraction_tip (attraction_id);
create index on tour.guide (account_id);
create index on tour.guide (character_id);
create index on tour.tour (organisation_id);
create index on tour.tour (guide_id);
create index on tour.tour_stop (attraction_id);
create index on tour.tour_stop (view_point_id);
create index on tour.tour_run (tour_id);
create index on tour.tour_run (account_id);
create index on tour.tour_group (tour_id);
create index on tour.tour_group (guide_id);
create index on tour.tour_group (room_id);
create index on tour.audio_guide (language_id);
create index on tour.audio_segment (file_id);
create index on tour.audio_segment using gist (trigger_area);
create index on tour.panorama (media_id);
create index on tour.panorama (feature_id);
create index on tour.panorama using gist (location);
create index on tour.panorama_link (to_id);
create index on tour.ticket_type (attraction_id);
create index on tour.ticket_type (sku_id);
create index on tour.ticket (ticket_type_id);
create index on tour.ticket (order_item_id);
create index on tour.ticket (account_id);
create index on tour.event (feature_id);
create index on tour.event (organisation_id);
create index on tour.itinerary (account_id);
create index on tour.itinerary_item (attraction_id);
create index on tour.itinerary_item (branch_id);
create index on tour.itinerary_item (event_id);
create index on tour.favourite (feature_id);
create index on tour.postcard (account_id);
create index on tour.postcard (media_id);
create index on biz.organisation (logo_media_id);
create index on biz.organisation (parent_id);
create index on biz.organisation (source_id);
create index on biz.member (account_id);
create index on biz.category (parent_id);
create index on biz.category (icon_asset_id);
create index on biz.branch (organisation_id);
create index on biz.branch (feature_id);
create index on biz.branch (address_id);
create index on biz.branch (category_id);
create index on biz.branch_category (category_id);
create index on biz.contact (branch_id);
create index on biz.opening_period (branch_id);
create index on biz.service_area (branch_id);
create index on biz.service_area using gist (shape);
create index on biz.attribute (attribute_id);
create index on biz.claim (branch_id);
create index on biz.claim (account_id);
create index on biz.claim (evidence_file_id);
create index on biz.claim (decided_by);
create index on biz.product (branch_id);
create index on biz.product (category_id);
create index on biz.product (media_id);
create index on biz.product (asset_id);
create index on biz.product_category (branch_id);
create index on biz.product_category (parent_id);
create index on biz.offer (branch_id);
create index on biz.showcase_request (organisation_id);
create index on biz.showcase_request (branch_id);
create index on biz.showcase_request (manager_id);
create index on biz.showcase_contract (request_id);
create index on biz.showcase_contract (organisation_id);
create index on biz.showcase_contract (tier_id);
create index on biz.showcase_contract (file_id);
create index on biz.showcase_project (contract_id);
create index on biz.showcase_project (branch_id);
create index on biz.showcase_project (capture_project_id);
create index on biz.showcase_project (lead_id);
create index on biz.showcase_task (project_id);
create index on biz.showcase_task (assignee_id);
create index on biz.showcase_task (asset_version_id);
create index on biz.showcase_review (reviewer_id);
create index on biz.showcase_feature (branch_id);
create index on biz.showcase_feature (mission_id);
create index on biz.ad_campaign (organisation_id);
create index on biz.ad_creative (campaign_id);
create index on biz.ad_creative (media_id);
create index on biz.ad_creative (asset_id);
create index on biz.ad_slot (feature_id);
create index on biz.ad_slot using gist (position);
create index on biz.ad_slot (passport_id);
create index on biz.outdoor_ad_passport using gist (location);
create index on biz.outdoor_ad_passport (owner_id);
create index on biz.outdoor_ad_passport (legal_document_id);
create index on biz.ad_rule using gist (zone_shape);
create index on biz.ad_rule (category_id);
create index on biz.ad_rule (legal_document_id);
create index on biz.ad_booking (slot_id);
create index on biz.ad_booking (creative_id);
create index on biz.resource (branch_id);
create index on biz.resource (room_id);
create index on biz.booking (resource_id);
create index on biz.booking (account_id);
create index on biz.booking (order_id);
create index on biz.customer_order (branch_id);
create index on biz.customer_order (account_id);
create index on biz.customer_order (purchase_id);
create index on biz.customer_order (address_id);
create index on biz.customer_order_item (customer_order_id);
create index on biz.customer_order_item (product_id);
create index on biz.delivery (courier_id);
create index on biz.review (account_id);
create index on biz.review (branch_id);
create index on biz.review (attraction_id);
create index on biz.review (tour_id);
create index on biz.review_reply (account_id);
create index on biz.estate_listing (organisation_id);
create index on biz.estate_listing (account_id);
create index on biz.estate_listing (building_id);
create index on biz.estate_listing (unit_id);
create index on biz.estate_listing (currency_id);
create index on biz.estate_listing_media (listing_id);
create index on biz.estate_listing_media (media_id);
create index on biz.estate_listing_media (interior_id);
create index on biz.api_client (organisation_id);
create index on biz.api_key (client_id);
create index on biz.webhook (client_id);
create index on biz.webhook_delivery (webhook_id);
create index on pay.sku (item_id);
create index on pay.sku (loot_box_id);
create index on pay.sku (plan_id);
create index on pay.sku (mxik_code_id);
create index on pay.price (sku_id);
create index on pay.price (currency_id);
create index on pay.purchase (account_id);
create index on pay.purchase (organisation_id);
create index on pay.purchase (currency_id);
create index on pay.purchase (promo_code_id);
create index on pay.purchase (guardian_approval_id);
create index on pay.order_item (purchase_id);
create index on pay.order_item (sku_id);
create index on pay.order_item (product_id);
create index on pay.payment (purchase_id);
create index on pay.payment_event (payment_id);
create index on pay.card_token (account_id);
create index on pay.refund (payment_id);
create index on pay.refund (approved_by);
create index on pay.dispute (payment_id);
create index on pay.dispute (evidence_file_id);
create index on pay.subscription (plan_id);
create index on pay.subscription (account_id);
create index on pay.subscription (organisation_id);
create index on pay.subscription (card_token_id);
create index on pay.entitlement (account_id);
create index on pay.entitlement (organisation_id);
create index on pay.entitlement (order_item_id);
create index on pay.entitlement (subscription_id);
create index on pay.fiscal_receipt (payment_id);
create index on pay.invoice (organisation_id);
create index on pay.invoice (purchase_id);
create index on pay.invoice (file_id);
create index on pay.ledger_account (organisation_id);
create index on pay.ledger_account (currency_id);
create index on pay.ledger_entry (account_id);
create index on pay.ledger_entry (payment_id);
create index on pay.ledger_entry (refund_id);
create index on pay.ledger_entry (payout_id);
create index on pay.ledger_entry (operation_id);
create index on pay.payout (organisation_id);
create index on pay.payout (approved_by);
create index on pay.reconciliation (file_id);
create index on iam.account (language_id);
create index on iam.profile (avatar_media_id);
create index on iam.profile (home_unit_id);
create index on iam.identity (account_id);
create index on iam.phone_code (phone);
create index on iam.age_verification (account_id);
create index on iam.guardian_link (child_id);
create index on iam.guardian_approval (link_id);
create index on iam.session (account_id);
create index on iam.session (device_id);
create index on iam.device (account_id);
create index on iam.role_permission (permission_id);
create index on iam.account_role (role_id);
create index on iam.account_role (admin_unit_id);
create index on iam.account_role (granted_by);
create index on iam.consent (document_id);
create index on iam.consent (given_by_id);
create index on iam.data_category (legal_document_id);
create index on iam.data_request (account_id);
create index on iam.data_request (result_file_id);
create index on iam.notification (account_id);
create index on iam.notification (topic_id);
create index on iam.notification (template_version_id);
create index on iam.block (blocked_id);
create index on iam.audit (actor_id);
create index on game.region_server (mode_id);
create index on game.region_server (admin_unit_id);
create index on game.region_server (release_id);
create index on game.player (home_property_id);
create index on game.player (current_outfit_id);
create index on game.player using gist (last_position);
create index on game.save_snapshot (device_id);
create index on game.xp_entry (player_id);
create index on game.xp_entry (rule_id);
create index on game.wallet (coin_id);
create index on game.wallet_entry (wallet_id);
create index on game.item (asset_id);
create index on game.item (vehicle_model_id);
create index on game.item (weapon_id);
create index on game.item_price (item_id);
create index on game.item_price (coin_id);
create index on game.inventory (player_id);
create index on game.inventory (item_id);
create index on game.inventory (order_item_id);
create index on game.inventory_log (player_id);
create index on game.inventory_log (item_id);
create index on game.trade (from_player_id);
create index on game.trade (to_player_id);
create index on game.trade_item (inventory_id);
create index on game.loot_box (asset_id);
create index on game.loot_box (legal_review_file_id);
create index on game.loot_drop (box_version_id);
create index on game.loot_drop (item_id);
create index on game.loot_drop (coin_id);
create index on game.loot_opening (player_id);
create index on game.loot_opening (box_version_id);
create index on game.loot_opening (drop_id);
create index on game.loot_opening (order_item_id);
create index on game.vehicle_model (asset_id);
create index on game.livery (model_id);
create index on game.livery (texture_id);
create index on game.livery (organisation_id);
create index on game.player_vehicle (player_id);
create index on game.player_vehicle (model_id);
create index on game.player_vehicle (inventory_id);
create index on game.player_vehicle (livery_id);
create index on game.player_vehicle using gist (parked_at);
create index on game.player_vehicle_upgrade (upgrade_type_id);
create index on game.service_visit (vehicle_id);
create index on game.service_visit (station_id);
create index on game.service_visit (wallet_entry_id);
create index on game.exam_question (topic_id);
create index on game.exam_question (media_id);
create index on game.exam_question (legal_document_id);
create index on game.exam_exercise using gist (shape);
create index on game.exam_attempt (player_id);
create index on game.violation (player_id);
create index on game.violation (vehicle_id);
create index on game.violation (rule_id);
create index on game.violation (point_id);
create index on game.violation using gist (location);
create index on game.violation (evidence_media_id);
create index on game.violation (wallet_entry_id);
create index on game.court_case (player_id);
create index on game.court_case (violation_id);
create index on game.vehicle_hold (vehicle_id);
create index on game.wanted_case (player_id);
create index on game.wanted_case (shard_id);
create index on game.patrol_stop (player_id);
create index on game.patrol_stop (officer_id);
create index on game.patrol_stop (violation_id);
create index on game.police_unit_type (vehicle_model_id);
create index on game.roadblock_plan (segment_id);
create index on game.race_track using gist (path);
create index on game.race_track (admin_unit_id);
create index on game.race_gate using gist (location);
create index on game.race (track_id);
create index on game.race (room_id);
create index on game.race_entry (player_id);
create index on game.race_entry (vehicle_id);
create index on game.race_entry (prize_entry_id);
create index on game.replay (player_id);
create index on game.replay (race_entry_id);
create index on game.replay (file_id);
create index on game.best_time (player_id);
create index on game.best_time (replay_id);
create index on game.job_order (player_id);
create index on game.job_order (service_id);
create index on game.job_order (passenger_id);
create index on game.job_order using gist (pickup);
create index on game.job_order using gist (dropoff);
create index on game.job_order (pickup_feature_id);
create index on game.job_order (dropoff_feature_id);
create index on game.mission (mode_id);
create index on game.mission (start_feature_id);
create index on game.mission (period_id);
create index on game.mission_step (target_feature_id);
create index on game.mission_step using gist (target_point);
create index on game.mission_link (requires_id);
create index on game.mission_run (mission_id);
create index on game.mission_run (player_id);
create index on game.mission_run (room_id);
create index on game.story_episode (mission_id);
create index on game.character (role_id);
create index on game.character (person_id);
create index on game.character (asset_id);
create index on game.character (voice_pack_id);
create index on game.character (home_feature_id);
create index on game.character (branch_id);
create index on game.dialogue_node (mission_id);
create index on game.dialogue_choice (from_node_id);
create index on game.dialogue_choice (to_node_id);
create index on game.ai_talk (player_id);
create index on game.ai_talk (character_id);
create index on game.ai_talk (language_id);
create index on game.chatter_pack (language_id);
create index on game.chatter_pack (reviewed_by);
create index on game.crowd_profile (admin_unit_id);
create index on game.traffic_profile (admin_unit_id);
create index on game.animal_type (asset_id);
create index on game.spawn_point using gist (location);
create index on game.spawn_point (mode_id);
create index on game.spawn_point (admin_unit_id);
create index on game.travel_point (stop_area_id);
create index on game.travel_point (feature_id);
create index on game.travel_point using gist (arrival);
create index on game.travel_link (to_id);
create index on game.travel_link (line_id);
create index on game.travel (player_id);
create index on game.travel (link_id);
create index on game.travel (vehicle_id);
create index on game.travel (wallet_entry_id);
create index on game.property_rule (admin_unit_id);
create index on game.property_rule (family_id);
create index on game.property (unit_id);
create index on game.property (owner_player_id);
create index on game.property (owner_crew_id);
create index on game.property_deal (property_id);
create index on game.property_deal (seller_player_id);
create index on game.property_deal (buyer_player_id);
create index on game.property_deal (buyer_crew_id);
create index on game.property_deal (wallet_entry_id);
create index on game.property_decor (property_id);
create index on game.property_decor (item_id);
create index on game.property_decor (placed_by);
create index on game.home_visit (guest_id);
create index on game.business_type (icon_asset_id);
create index on game.player_business (property_id);
create index on game.player_business (type_id);
create index on game.employee (business_id);
create index on game.employee (character_id);
create index on game.employee_trait_link (trait_id);
create index on game.crew (emblem_media_id);
create index on game.crew (home_unit_id);
create index on game.crew_member (player_id);
create index on game.crew_request (crew_id);
create index on game.crew_request (player_id);
create index on game.territory (season_id);
create index on game.territory (holder_crew_id);
create index on game.war (territory_id);
create index on game.war (attacker_id);
create index on game.war (defender_id);
create index on game.war (winner_id);
create index on game.war_contribution (player_id);
create index on game.season_reward (item_id);
create index on game.season_progress (player_id);
create index on game.achievement (item_id);
create index on game.player_achievement (achievement_id);
create index on game.leaderboard_entry (player_id);
create index on game.daily_reward (item_id);
create index on game.daily_claim (reward_id);
create index on game.live_event (admin_unit_id);
create index on game.live_event (organisation_id);
create index on game.live_event_entry (player_id);
create index on game.collectible using gist (location);
create index on game.collectible (item_id);
create index on game.collectible (heritage_object_id);
create index on game.discovery (feature_id);
create index on game.discovery (collectible_id);
create index on game.outfit (player_id);
create index on game.outfit_item (inventory_id);
create index on game.weapon (asset_id);
create index on game.combat_event (shard_id);
create index on game.combat_event (attacker_id);
create index on game.combat_event (victim_id);
create index on game.combat_event (weapon_id);
create index on game.heist (building_id);
create index on game.physics_object (type_id);
create index on game.room (shard_id);
create index on game.room (host_id);
create index on game.room_player (player_id);
create index on game.match_ticket (player_id);
create index on game.match_ticket (room_id);
create index on game.presence (shard_id);
create index on game.presence using gist (location);
create index on game.presence (vehicle_id);
create index on game.ride_share (vehicle_id);
create index on game.ride_share (passenger_id);
create index on game.cheat_signal (player_id);
create index on game.cheat_signal (reviewed_by);
create index on social.friendship (addressee_id);
create index on social.invite (account_id);
create index on social.invite_use (invite_id);
create index on social.invite_use (reward_entry_id);
create index on social.party (leader_id);
create index on social.party_member (account_id);
create index on social.channel (shard_id);
create index on social.channel (party_id);
create index on social.channel (crew_id);
create index on social.channel (room_id);
create index on social.channel (admin_unit_id);
create index on social.channel_member (account_id);
create index on social.message (sender_id);
create index on social.message (channel_id, sent_at);
create index on social.emote (animation_id);
create index on social.emote (item_id);
create index on social.word_rule (language_id);
create index on social.voice_presence (voice_room_id);
create index on social.voice_presence (account_id);
create index on social.voice_mute (target_id);
create index on social.report (reporter_id);
create index on social.report (target_account_id);
create index on social.report using gist (location);
create index on social.report (case_id);
create index on social.voice_clip (file_id);
create index on social.voice_clip (speaker_id);
create index on social.moderation_case (target_account_id);
create index on social.moderation_case (assignee_id);
create index on social.sanction (account_id);
create index on social.sanction (case_id);
create index on social.sanction (issued_by);
create index on social.appeal (decided_by);
create index on social.post (account_id);
create index on social.post (media_id);
create index on social.post (replay_id);
create index on social.post (feature_id);
create index on social.post_reaction (account_id);
create index on social.post_comment (post_id);
create index on social.post_comment (account_id);
create index on social.share_link (account_id);
create index on social.gift (from_id);
create index on social.gift (to_id);
create index on social.gift (item_id);
create index on ops.experiment_member (account_id);
create index on ops.config (changed_by);
create index on ops.client_error_sample (error_id);
create index on ops.perf_sample (tile_id);
create index on ops.support_ticket (account_id);
create index on ops.support_ticket (organisation_id);
create index on ops.support_ticket (assignee_id);
create index on ops.support_message (ticket_id);
create index on ops.support_message (author_id);
create index on ops.support_message (file_id);
create index on ops.job (state, run_after);
create index on ops.deployment (deployed_by);
create index on pipe.attribution_line (data_source_id);
create index on pipe.imagery_scene (dataset_id);
create index on pipe.imagery_scene using gist (footprint);
create index on pipe.imagery_scene (file_id);
create index on geo.sport_ground (sport_id);
create index on geo.sport_ground using gist (shape);
create index on geo.sport_ground (surface_id);
create index on geo.ground_area using gist (shape);
create index on geo.ground_area (material_id);
create index on geo.ground_area (tile_id);
create index on geo.ground_area (source_id);
create index on road.range_rule (segment_id);
create index on road.range_rule (source_id);
create index on road.destination_sign (from_segment_id);
create index on road.destination_sign (to_segment_id);
create index on road.destination_sign (destination_unit_id);
create index on road.plate_format (asset_id);
create index on road.fleet_vehicle (vehicle_model_id);
create index on biz.brand (organisation_id);
create index on biz.brand (logo_media_id);
create index on biz.shop_sign (branch_id);
create index on biz.shop_sign (facade_id);
create index on biz.oauth_grant (client_id);
create index on biz.oauth_grant (account_id);
create index on pay.tax_rate (legal_document_id);
create index on game.stunt_zone using gist (position);
create index on game.stunt_zone (asset_id);
create index on game.stunt_score (player_id);
create index on game.stunt_score (replay_id);
create index on game.map_marker (player_id);
create index on game.map_marker using gist (location);
create index on game.metro_design (stop_area_id);
create index on game.metro_design (asset_id);
create index on ai.model (provider_id);
create index on ai.model_version (file_id);
create index on ai.route_step (model_id);
create index on ai.prompt (route_id);
create index on ai.prompt_version (made_by);
create index on ai.call (account_id);
create index on ai.call (organisation_id);
create index on ai.call (model_version_id);
create index on ai.call (prompt_version_id);
create index on ai.usage_day (model_id);
create index on ai.result_cache (model_version_id);
create index on ai.translation (source_language_id);
create index on ai.translation (target_language_id);
create index on ai.translation (model_version_id);
create index on ai.translation (reviewed_by);
create index on ai.translation_job (source_language_id);
create index on ai.translation_job (target_language_id);
create index on ai.translation_job (translation_id);
create index on ai.translation_job (state, created_at);
create index on ai.translation_job (target_table, target_id);
create index on ai.text_embedding (feature_id);
create index on ai.text_embedding (language_id);
create index on ai.text_embedding (model_version_id);
create index on ai.text_embedding using hnsw (embedding vector_cosine_ops) with (m = 16, ef_construction = 200);
create index on ai.image_embedding (feature_id);
create index on ai.image_embedding (model_version_id);
create index on ai.image_embedding using hnsw (embedding vector_cosine_ops) with (m = 16, ef_construction = 200);
create index on ai.embedding_job (model_version_id);
create index on asset.offline_pack (admin_unit_id);
create index on asset.offline_pack (heritage_object_id);
create index on asset.offline_pack (tour_id);
create index on asset.offline_pack (language_id);
create index on asset.offline_pack_language (language_id);
create index on asset.offline_pack_version (map_release_id);
create index on asset.offline_pack_version (manifest_file_id);
create index on asset.offline_pack_version (signing_key_id);
create index on asset.offline_pack_version (delta_from_id);
create index on asset.offline_pack_file (file_id);
create index on asset.offline_download (version_id);
create index on asset.offline_download (account_id);
create index on asset.offline_download (device_id);
create index on tour.ar_anchor (feature_id);
create index on tour.ar_anchor using gist (position);
create index on tour.ar_overlay (feature_id);
create index on tour.ar_overlay (anchor_id);
create index on tour.ar_overlay (media_id);
create index on tour.ar_overlay (asset_id);
create index on tour.ar_overlay (hypothesis_id);
create index on tour.ar_challenge (feature_id);
create index on tour.ar_challenge (anchor_id);
create index on tour.ar_challenge (period_id);
create index on tour.ar_challenge using gist (position);
create index on tour.ar_challenge (item_id);
create index on tour.ar_challenge_run (account_id);
create index on tour.ar_challenge_run using gist (location);
create index on tour.ar_challenge_run (photo_media_id);
create index on tour.ar_session (host_id);
create index on tour.ar_session (feature_id);
create index on tour.ar_session_member (account_id);
create index on iam.notification_template (topic_id);
create index on iam.notification_preference (topic_id);
create index on iam.notification_delivery (notification_id);
create index on iam.notification_delivery (service_id);
create index on iam.notification_delivery (external_id);
create index on iam.notification_bounce (account_id);
create index on iam.notification_bounce (address_hash);
create index on iam.notification_bounce (service_id);
create index on iam.mfa_challenge (account_id);
create index on iam.mfa_challenge (session_id);
create index on iam.mfa_challenge (method_id);
create index on ops.event_outbox (event_type_id);
create index on ops.event_outbox (run_after, created_at);
create index on ops.event_log (event_type_id);
create index on ops.event_log (subject_kind, subject_id, published_at);
comment on schema core is 'Umumiy ma''lumotnomalar';
comment on schema pipe is 'Ma''lumot zanjiri, manbalar, versiyalar va tuzatishlar';
comment on schema geo is 'Geografiya, manzil, relyef va tabiat';
comment on schema bld is 'Binolar, inshootlar va ichki makonlar';
comment on schema asset is '3D modellar, teksturalar, tovushlar va media';
comment on schema capture is 'Suratga olish, skanerlash va qayta tiklash';
comment on schema road is 'Yo''llar, qoidalar va jamoat transporti';
comment on schema twin is 'Shahar raqamli nusxasi: datchiklar, ob-havo, xavf, reja va murojaatlar';
comment on schema hrt is 'Madaniy meros';
comment on schema tour is 'Turizm va sayohat';
comment on schema biz is 'Biznes, reklama va xizmatlar';
comment on schema pay is 'Haqiqiy pul: do''kon, to''lov, obuna, chek va buxgalteriya';
comment on schema iam is 'Akkaunt, kirish, rozilik va xavfsizlik';
comment on schema game is 'O''yin: dunyo, transport, iqtisod, topshiriq va ko''p o''yinchi';
comment on schema social is 'Do''stlar, matn va ovozli muloqot, nazorat';
comment on schema ops is 'Tizimni boshqarish, kuzatish va yordam';
comment on schema ai is 'Sun''iy intellekt: modellar, xarajat, tarjima va ma''no bo''yicha qidiruv';
comment on column core.language.code is 'uz, uz_cyrl, kaa, ru, en';
comment on table core.language is 'Tizim tillari: o''zbek lotin, o''zbek kirill, qoraqalpoq, rus, ingliz';
comment on table core.ui_text is 'Interfeys matnlari kaliti';
comment on table core.unit is 'O''lchov birligi';
comment on column core.currency.code is 'ISO 4217, masalan UZS';
comment on table core.currency is 'Haqiqiy valyutalar';
comment on table core.code_list is 'Boshqariladigan ro''yxat: standartda bo''sh qoldirilgan turlar shu yerda';
comment on table core.code_value is 'Ro''yxatdagi qiymat, iyerarxiya bilan';
comment on column core.quality_tier.code is 'base, city, street, hero, museum';
comment on table core.quality_tier is 'Sifat darajasi: oddiy hajmdan muzey darajasigacha';
comment on table core.holiday is 'Bayramlar va mavsumlar, tadbir va ish vaqtiga ta''sir qiladi';
comment on table core.legal_constant is 'Qonunda belgilangan va vaqt bilan o''zgaradigan qiymat, masalan bazaviy hisoblash miqdori';
comment on column core.legal_document.edition_on is 'Qaysi tahrirga tayanilgani';
comment on table core.legal_document is 'Qonun, qaror yoki modda havolasi';
comment on column pipe.data_source.terms_url is 'Shartlarni egasi tekshiradi';
comment on table pipe.data_source is 'Tashqi yoki ichki manba: OpenStreetMap, Microsoft, dron, reyestr';
comment on table pipe.dataset is 'Manbadagi alohida to''plam';
comment on table pipe.dataset_release is 'To''plamning aniq sanadagi nashri';
comment on table pipe.download_file is 'Yuklab olingan fayl va uning nazorat yig''indisi';
comment on column pipe.layer.is_simulated is 'Simulyatsiya natijasi haqiqiy o''lchovdan ajratiladi';
comment on table pipe.layer is 'Xarita qatlami: egasi, yangilanish muddati va ochiqlik darajasi';
comment on table pipe.layer_dataset is 'Qatlam qaysi to''plamlardan yig''iladi va ustuvorligi';
comment on table pipe.import_run is 'Bitta import ishi';
comment on table pipe.import_error is 'Import paytida rad etilgan yozuv';
comment on table pipe.source_record is 'Har bir obyekt qaysi tashqi yozuvdan kelgani';
comment on table pipe.feature_match is 'Ikki manbadagi bir obyektni birlashtirish natijasi';
comment on table pipe.field_provenance is 'Muhim maydonning alohida manbasi, masalan balandlik OSM''dan, rang fotosuratdan';
comment on table pipe.validation_rule is 'Ma''lumot sifati qoidasi';
comment on table pipe.validation_result is 'Qoidani buzgan obyektlar';
comment on table pipe.build is 'Xarita yoki aktivlarni yig''ish ishi';
comment on table pipe.build_step is 'Yig''ish bosqichi va o''lchovi';
comment on table pipe.release is 'Foydalanuvchiga chiqadigan xarita versiyasi';
comment on table pipe.release_area is 'Versiya qamragan hudud';
comment on table pipe.feature_revision is 'Obyektning o''zgarish tarixi';
comment on table pipe.edit_suggestion is 'Foydalanuvchining xarita tuzatish taklifi';
comment on table pipe.suggestion_evidence is 'Taklifga ilova: rasm, havola yoki o''lchov';
comment on table pipe.suggestion_review is 'Taklifni ko''rib chiqish qarori';
comment on table pipe.contributor_score is 'Faol foydalanuvchining ishonch bahosi';
comment on table pipe.contribution_reward is 'Qabul qilingan taklif uchun o''yin mukofoti';
comment on column geo.feature.is_restricted is 'Rejimli obyekt: ommaviy qatlamga chiqmaydi';
comment on column geo.feature.source_id is 'Ma''lumot manbasi';
comment on column geo.feature.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.feature.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.feature is 'Barcha fazoviy obyektlarning yagona ro''yxati: bino, yo''l, daraxt, yodgorlik';
comment on column geo.feature_name.search_key is 'Apostrof va yozuv farqi olib tashlangan qidiruv kaliti';
comment on column geo.feature_name.is_generated is 'Transliteratsiya qilingan nom';
comment on table geo.feature_name is 'Obyekt nomlari: rasmiy, xalq orasidagi, eski, barcha tillarda';
comment on table geo.feature_tag is 'Manbadagi qo''shimcha kalit va qiymatlar';
comment on table geo.feature_link is 'Obyektlar orasidagi bog''lanish: qismi, oldida, ichida, o''rnini bosgan';
comment on column geo.admin_unit.is_first_wave is 'Toshkent, Samarqand, Buxoro, Xiva';
comment on column geo.admin_unit.source_id is 'Ma''lumot manbasi';
comment on column geo.admin_unit.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.admin_unit.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.admin_unit is 'Ma''muriy hudud: davlat, viloyat, tuman, shahar, mahalla';
comment on table geo.admin_unit_code is 'Hududning boshqa tizimlardagi kodlari: avtoraqam, pochta, SIAT';
comment on column geo.street.source_id is 'Ma''lumot manbasi';
comment on column geo.street.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.street.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.street is 'Ko''cha, shohko''cha, tor ko''cha';
comment on column geo.address.source_id is 'Ma''lumot manbasi';
comment on column geo.address.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.address.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.address is 'Manzil: uy raqami, ko''cha, mahalla, indeks';
comment on table geo.feature_address is 'Obyektning manzillari';
comment on column geo.parcel.source_id is 'Ma''lumot manbasi';
comment on column geo.parcel.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.parcel.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.parcel is 'Yer uchastkasi, kadastr raqami bilan';
comment on table geo.land_use_area is 'Yerdan foydalanish zonasi';
comment on column geo.land_cover_area.source_id is 'Ma''lumot manbasi';
comment on column geo.land_cover_area.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.land_cover_area.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.land_cover_area is 'Yer qoplami: ekin, cho''l, o''rmon, shahar';
comment on table geo.water_body is 'Ko''l, suv ombori, hovuz, favvora havzasi';
comment on table geo.waterway is 'Daryo, kanal, ariq';
comment on table geo.green_area is 'Park, bog'', xiyobon, dala';
comment on table geo.tree_species is 'Daraxt turi: chinor, terak, archa, tut';
comment on column geo.tree.is_generated is 'Qoida bo''yicha qo''yilgan, o''lchanmagan';
comment on table geo.tree is 'Alohida daraxt';
comment on table geo.planting_rule is 'Ko''cha va hovlilarga daraxt qo''yish qoidasi';
comment on table geo.elevation_layer is 'Relyef qatlami: manba, aniqlik va bo''rttirishsiz haqiqiy balandlik';
comment on table geo.elevation_tile is 'Relyef bo''lagi: har birining o''z boshlang''ich balandligi bor, shuning uchun tog''larda ham kesilmaydi';
comment on table geo.terrain_edit is 'Relyefni qo''lda tekislash: yo''l, maydon, bino osti';
comment on column geo.tile.origin is 'Mahalliy metr hisobining boshi';
comment on table geo.tile is 'Xarita bo''lagi va uning mahalliy koordinata boshi';
comment on column geo.poi.branch_id is 'Egasi tasdiqlagan yoki biz yuritayotgan filial';
comment on column geo.poi.source_id is 'Ma''lumot manbasi';
comment on column geo.poi.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.poi.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.poi is 'Joy: do''kon, maktab, bankomat, ochiq ma''lumotdan kelgan nuqta';
comment on table geo.street_object is 'Ko''cha jihozi: o''rindiq, urna, simyog''och, favvora, bekat ayvoni';
comment on table geo.street_light is 'Ko''cha chirog''i va uning boshqaruvi';
comment on table geo.search_entry is 'Qidiruv indeksi: ko''cha, uy, joy, yodgorlik';
comment on table bld.family is 'Bino oilasi: xrushchyovka, panel, stalinka, mahalla hovlisi, madrasa';
comment on table bld.family_rule is 'Binoning oilasini o''lchami, qavati va joyiga qarab aniqlash qoidasi, tartib muhim';
comment on column bld.building.height_m is 'Yer sathidan tomgacha';
comment on column bld.building.height_origin is 'Balandlik qayerdan olingani';
comment on column bld.building.height_error_m is 'Kutilgan xato';
comment on table bld.building is 'Bino: butun mamlakatdagi 7,2 mln kontur';
comment on table bld.height_estimate is 'Balandlik bo''yicha har bir manbaning bahosi, eng ishonchlisi binoga yoziladi';
comment on table bld.building_part is 'Binoning alohida balandlikdagi qismi';
comment on column bld.building_solid.source_id is 'Ma''lumot manbasi';
comment on column bld.building_solid.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.building_solid.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.building_solid is 'Aniq 3D shakl: faqat yuqori sifatli binolar uchun';
comment on table bld.surface is 'Tom, devor, deraza va eshik yuzalari, ma''noli bo''linish';
comment on column bld.roof.source_id is 'Ma''lumot manbasi';
comment on column bld.roof.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.roof.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.roof is 'Tom shakli va materiali';
comment on column bld.appearance.source_id is 'Ma''lumot manbasi';
comment on column bld.appearance.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.appearance.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.appearance is 'Binoning umumiy ko''rinishi: rang, material, uslub';
comment on column bld.facade_style.grammar is 'Derazalar oralig''i, qavat bo''linishi, karniz';
comment on table bld.facade_style is 'Fasad uslubi: deraza qatori, balkon, naqsh qoidalari';
comment on column bld.facade.source_id is 'Ma''lumot manbasi';
comment on column bld.facade.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.facade.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.facade is 'Bitta fasadning suratga asoslangan tavsifi';
comment on table bld.facade_element is 'Fasaddagi element: peshtoq, ustun, ayvon, konditsioner, reklama taxtasi';
comment on column bld.entrance.source_id is 'Ma''lumot manbasi';
comment on column bld.entrance.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.entrance.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.entrance is 'Kirish eshigi, zina yoki pandus bilan';
comment on column bld.building_use.source_id is 'Ma''lumot manbasi';
comment on column bld.building_use.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.building_use.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.building_use is 'Binoning vaqt bo''yicha vazifasi, masalan birinchi qavat do''kon';
comment on table bld.unit is 'Xonadon, ofis yoki do''kon xonasi';
comment on column bld.risk.typology is 'Seysmik tur, masalan GEM tasnifi';
comment on table bld.risk is 'Zilzila, sel va yong''in bo''yicha xavf darajasi';
comment on column bld.building_operation.source_id is 'Ma''lumot manbasi';
comment on column bld.building_operation.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column bld.building_operation.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table bld.building_operation is 'Binodan foydalanish: energiya, bandlik, texnik holat';
comment on table bld.structure is 'Ko''prik, tunnel, devor, minora, to''g''on';
comment on column bld.landmark.replaces_source_object is 'Xaritadagi oddiy kontur o''rniga shu model chiziladi';
comment on table bld.landmark is 'Mashhur obyekt: alohida model va sahna bilan';
comment on table bld.landmark_part is 'Mashhur obyekt qismi: gumbaz, minora, peshtoq';
comment on table bld.landmark_fact is 'Tasdiqlangan fakt: balandlik, yil, me''mor';
comment on column bld.interior.seed is 'Avtomatik yaratish uchun, doim bir xil chiqadi';
comment on table bld.interior is 'Ichki makon: o''lchangan yoki avtomatik yaratilgan';
comment on table bld.interior_rule is 'Bino ichini avtomatik yaratish qoidasi: halqa, yo''lak yoki ochiq reja';
comment on table bld.floor is 'Qavat';
comment on column bld.room.local_outline is 'Mahalliy metrlarda aniq chegara';
comment on table bld.room is 'Xona yoki hudud';
comment on table bld.wall is 'Devor yoki ustun';
comment on table bld.opening is 'Eshik yoki deraza, ikki xonani bog''laydi';
comment on table bld.vertical_link is 'Zina, lift, eskalator, pandus';
comment on table bld.furniture_type is 'Jihoz turi';
comment on table bld.furniture is 'Ichki makondagi jihoz';
comment on table bld.interior_measurement is 'Ichki o''lchov, aniqligi va manbasi';
comment on table bld.waypoint is 'Ichki yurish yo''li nuqtasi';
comment on table bld.waypoint_link is 'Ichki yurish yo''li bog''lanishi';
comment on column asset.file.residency is 'Shaxsiy va biometrik fayl faqat O''zbekistonda';
comment on table asset.file is 'Saqlangan fayl, nazorat yig''indisi bilan';
comment on table asset.asset is 'Aktiv: model, tekstura, tovush, animatsiya';
comment on table asset.version is 'Aktivning versiyasi va tekshiruv holati';
comment on table asset.lod is 'Tafsilot darajasi va uning fayli';
comment on column asset.material.is_local is 'Mahalliy material: pishiq g''isht, ganch, koshin';
comment on table asset.material is 'Material: rang, g''adir-budurlik, tekstura';
comment on table asset.texture is 'Tekstura to''plami';
comment on table asset.ornament is 'Naqsh: girih, islimiy, koshin';
comment on table asset.animation is 'Animatsiya klipi';
comment on column asset.sound.synthesis is 'Fayl o''rniga hisoblab chiqariladigan tovush';
comment on table asset.sound is 'Tovush effekti';
comment on column asset.music_track.is_licensed_for_stream is 'Ruxsatni egasi tekshiradi';
comment on table asset.music_track is 'Musiqa: muallifi va radio navbati';
comment on table asset.radio_station is 'Radio stansiya: tashqi oqim yoki ichki navbat';
comment on table asset.radio_item is 'Stansiya navbati: qo''shiq, reklama yoki e''lon';
comment on table asset.speech_pack is 'Ovozni tanish yoki o''qish modeli to''plami';
comment on column asset.media.is_anonymised is 'Yuz va raqamlar yashirilgan';
comment on table asset.media is 'Rasm, video, audio yoki hujjat';
comment on table asset.feature_media is 'Obyektga biriktirilgan media';
comment on table asset.placement is 'Modelning dunyodagi o''rni';
comment on table asset.tileset is '3D Tiles to''plami';
comment on table asset.tile_content is 'Bitta bo''lak fayli';
comment on table asset.splat is 'Gaussian splat modeli, obyekt raqamiga bog''langan';
comment on table asset.point_cloud is 'Nuqta buluti';
comment on table capture.project is 'Suratga olish loyihasi, masalan Registon';
comment on table capture.permit is 'Dron va aerosuratga olish ruxsatnomasi';
comment on table capture.restricted_zone is 'Suratga olib bo''lmaydigan yoki yashiriladigan hudud';
comment on table capture.grid_cell is 'Suratga olish kataklari va navbati';
comment on column capture.device.registration_mark is 'Dronning davlat belgisi';
comment on table capture.device is 'Dron, kamera, lazer skaner';
comment on table capture.session is 'Bitta suratga olish seansi';
comment on table capture.frame is 'Seansdagi kadr yoki skan';
comment on table capture.control_point is 'Geodezik tayanch nuqta';
comment on table capture.photo_reference is 'Bino yoki fasadni tekshirishga ishlatilgan surat';
comment on table capture.detection is 'Suratdan topilgan obyekt: belgi, chiroq, yoriq';
comment on table capture.anonymisation_run is 'Yuz va avtoraqamni yashirish bosqichi';
comment on table capture.commission_review is 'Aerosurat materialini maxsus komissiya ko''rigi';
comment on table capture.reconstruction is 'Suratlardan 3D model tiklash ishi';
comment on table capture.reconstruction_input is 'Tiklashga kirgan seanslar';
comment on table capture.visual_check is 'AI yoki odam 3D ko''rinishni haqiqiy surat bilan solishtirgan natija';
comment on table road.node is 'Yo''l tuguni';
comment on column road.segment.level is 'Ko''prik va tunnel qavati';
comment on table road.segment is 'Yo''l bo''lagi: ikki tugun orasi, o''yin va raqamli nusxa uchun yagona graf';
comment on table road.class_default is 'Belgisi yo''q yo''llar uchun standart: qatorlar, kenglik, tezlik';
comment on table road.lane is 'Qator';
comment on table road.lane_boundary is 'Qator chizig''i: uzuq, yaxlit, bordyur';
comment on table road.lane_connection is 'Chorrahada qaysi qatordan qaysi qatorga o''tish mumkin';
comment on table road.junction is 'Chorraha';
comment on table road.conflict is 'Ikki harakat yo''li kesishadigan joy';
comment on column road.turn_restriction.source_id is 'Ma''lumot manbasi';
comment on column road.turn_restriction.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.turn_restriction.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.turn_restriction is 'Burilish taqiqi';
comment on column road.speed_limit.source_id is 'Ma''lumot manbasi';
comment on column road.speed_limit.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.speed_limit.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.speed_limit is 'Bo''lakdagi tezlik chegarasi va asosi';
comment on column road.access_rule.source_id is 'Ma''lumot manbasi';
comment on column road.access_rule.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.access_rule.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.access_rule is 'Kimga kirish mumkin: piyoda, avtobus, yuk mashinasi, vaqt bo''yicha';
comment on table road.crossing is 'Piyodalar o''tish joyi';
comment on table road.surface_area is 'Yo''l, trotuar va maydon yuzasi';
comment on table road.marking is 'Yo''l chizig''i va belgisi';
comment on table road.sign_type is 'Yo''l belgisi turi, O''zbekiston raqamlari bilan';
comment on table road.sign is 'O''rnatilgan yo''l belgisi';
comment on column road.signal_controller.source_id is 'Ma''lumot manbasi';
comment on column road.signal_controller.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.signal_controller.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.signal_controller is 'Svetofor boshqaruvchisi';
comment on table road.signal_group is 'Birga yonadigan chiroqlar guruhi';
comment on table road.signal_head is 'Bitta chiroq qutisi';
comment on table road.signal_group_connection is 'Guruh qaysi harakatlarga ruxsat beradi';
comment on table road.signal_plan is 'Kun vaqti bo''yicha svetofor dasturi';
comment on column road.signal_phase.states is 'Har guruh uchun yashil, sariq yoki qizil';
comment on table road.signal_phase is 'Dastur bosqichi';
comment on table road.parking is 'Avtoturargoh';
comment on table road.parking_space is 'Bitta mashina o''rni';
comment on table road.tariff is 'To''xtash, pullik yo''l va quvvatlash tarifi';
comment on table road.toll_gate is 'Pullik yo''l darvozasi';
comment on column road.energy_station.sells is 'petrol_80, petrol_92, petrol_95, diesel, methane, propane, electric';
comment on table road.energy_station is 'Yoqilg''i quyish yoki quvvatlash shoxobchasi';
comment on table road.energy_connector is 'Quvvatlash ulagichi yoki kolonka';
comment on column road.energy_price.source_id is 'Ma''lumot manbasi';
comment on column road.energy_price.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.energy_price.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.energy_price is 'Yoqilg''i narxi tarixi';
comment on column road.enforcement_point.is_real is 'O''yin uchun qo''yilgan nuqta emasligi';
comment on column road.enforcement_point.source_id is 'Ma''lumot manbasi';
comment on column road.enforcement_point.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.enforcement_point.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.enforcement_point is 'Tezlik kamerasi, radar yoki inspektor joyi: faqat ochiq ma''lumot';
comment on table road.fine_rule is 'Qonundagi jarima: miqdori bazaviy hisoblash miqdorida, ball va chegirma';
comment on column road.closure.source_id is 'Ma''lumot manbasi';
comment on column road.closure.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.closure.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.closure is 'Yo''l yopilishi yoki ta''mir';
comment on column road.accident.source_id is 'Ma''lumot manbasi';
comment on column road.accident.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.accident.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.accident is 'Yo''l-transport hodisasi, shaxsiy ma''lumotsiz';
comment on table road.rail_segment is 'Temir yo''l yoki metro izi';
comment on table road.rail_switch is 'Strelka';
comment on table road.rail_signal is 'Temir yo''l signali';
comment on table road.operator is 'Tashuvchi tashkilot';
comment on table road.line is 'Marshrut: avtobus, metro, poyezd, reys';
comment on table road.stop_area is 'Bekat majmuasi: vokzal, metro bekati, aeroport';
comment on table road.stop is 'Bekat yoki platforma';
comment on table road.stop_entrance is 'Bekatga kirish: metro zinasi, yer osti yo''li';
comment on table road.pattern is 'Marshrutning bir yo''nalishdagi bekatlar ketma-ketligi';
comment on table road.pattern_stop is 'Marshrutdagi bekat';
comment on table road.pattern_segment is 'Marshrut o''tadigan yo''l yoki iz bo''laklari';
comment on table road.calendar is 'Qatnov kunlari';
comment on table road.calendar_exception is 'Bayram yoki o''zgargan kun';
comment on column road.trip.headway_s is 'Aniq jadval bo''lmasa oraliq';
comment on column road.trip.is_estimated is 'Rasmiy jadval emas';
comment on column road.trip.source_id is 'Ma''lumot manbasi';
comment on column road.trip.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.trip.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.trip is 'Bitta reys';
comment on table road.stop_time is 'Reysning bekatdagi vaqti';
comment on table road.fare is 'Yo''l haqi';
comment on table road.vehicle_position is 'Jonli transport joylashuvi, vaqt bo''yicha bo''lingan';
comment on table road.service_alert is 'Marshrutdagi o''zgarish yoki kechikish';
comment on table road.airport is 'Aeroport';
comment on table road.airport_area is 'Uchish yo''lagi, perron, yurish yo''lagi, terminal';
comment on table road.airport_gate is 'Chiqish eshigi yoki samolyot o''rni';
comment on table road.cableway is 'Osma yo''l yoki parom yo''li';
comment on table road.shared_vehicle_station is 'Velosiped yoki skuter ijarasi';
comment on table road.traffic_count is 'Yo''ldagi oqim o''lchovi, vaqt bo''yicha bo''lingan';
comment on table road.od_flow is 'Hududlar orasidagi kunlik qatnov hajmi';
comment on table twin.thing is 'Kuzatiladigan qurilma yoki obyekt';
comment on table twin.gateway is 'Datchiklar uchun aloqa nuqtasi';
comment on table twin.thing_location is 'Qurilmaning o''rni va tarixi';
comment on table twin.sensor is 'Datchik modeli va kalibrlashi';
comment on table twin.observed_property is 'O''lchanadigan kattalik: harorat, chang, shovqin';
comment on table twin.datastream is 'Bitta datchikning bitta kattalik oqimi';
comment on table twin.observation is 'O''lchov qiymati, vaqt bo''yicha bo''lingan';
comment on table twin.observation_hour is 'Soatlik yig''indi, eski aniq qiymatlar o''chirilgandan keyin ham qoladi';
comment on column twin.weather.code is 'WMO kodi';
comment on table twin.weather is 'Ob-havo holati, hudud bo''yicha';
comment on table twin.weather_alert is 'Ob-havo ogohlantirishi';
comment on table twin.alert is 'Chegaradan chiqqan o''lchov yoki hodisa haqida xabar';
comment on table twin.alert_rule is 'Ogohlantirish qoidasi';
comment on column twin.hazard_zone.source_id is 'Ma''lumot manbasi';
comment on column twin.hazard_zone.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column twin.hazard_zone.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table twin.hazard_zone is 'Sel, zilzila, ko''chki xavfi hududi';
comment on table twin.utility_network is 'Suv, gaz, issiqlik, elektr, aloqa tarmog''i';
comment on table twin.utility_node is 'Tarmoq tuguni: quduq, nasos, podstansiya';
comment on table twin.utility_segment is 'Quvur yoki kabel bo''lagi';
comment on table twin.project is 'Shahar rejalashtirish loyihasi';
comment on table twin.project_member is 'Loyiha ishtirokchisi va huquqi';
comment on table twin.variant is 'Loyihaning muqobil varianti';
comment on table twin.variant_object is 'Rejadagi bino, yo''l yoki park';
comment on table twin.project_document is 'Loyiha hujjati';
comment on table twin.project_comment is 'Jamoatchilik fikri';
comment on table twin.scenario is 'Simulyatsiya ssenariysi: trafik, sel, zilzila, soya';
comment on table twin.scenario_run is 'Ssenariyni bajarish';
comment on table twin.scenario_result is 'Obyekt bo''yicha natija';
comment on table twin.citizen_report is 'Aholi murojaati: chuqur, singan chiroq, chiqindi';
comment on table twin.citizen_report_event is 'Murojaat holatining o''zgarishi';
comment on table twin.maintenance_work is 'Obyektdagi ta''mir ishi';
comment on table twin.camera is 'Shahar kamerasi: faqat ruxsat berilgan ommaviy oqimlar';
comment on column twin.indicator.source_id is 'Ma''lumot manbasi';
comment on column twin.indicator.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column twin.indicator.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table twin.indicator is 'Statistik ko''rsatkich: aholi, uy-joy, ish haqi';
comment on table twin.indicator_value is 'Ko''rsatkichning hudud va davr bo''yicha qiymati';
comment on table twin.view_point is 'Saqlangan ko''rinish yoki taqdimot kadri';
comment on table twin.layer_style is 'Qatlamni bo''yash uslubi';
comment on table hrt.period is 'Tarixiy davr: Temuriylar, Shayboniylar, mustamlaka, sovet';
comment on table hrt.heritage_object is 'Meros obyekti';
comment on column hrt.register_entry.geocode_state is 'Ro''yxatda koordinata yo''q';
comment on table hrt.register_entry is 'Davlat ro''yxatidagi yozuv (846-son qaror, 8 437 obyekt)';
comment on table hrt.world_heritage is 'YUNESKO obyekti';
comment on table hrt.world_heritage_component is 'YUNESKO obyektining tarkibiy qismi';
comment on table hrt.phase is 'Qurilish, qayta qurish yoki buzilish bosqichi';
comment on table hrt.person is 'Tarixiy shaxs: me''mor, hukmdor, xattot';
comment on table hrt.person_role is 'Shaxsning obyektdagi roli';
comment on table hrt.inscription is 'Bitik: joyi, matni, tarjimasi';
comment on table hrt.protection_zone is 'Muhofaza hududi';
comment on table hrt.condition_survey is 'Holat tekshiruvi';
comment on table hrt.conservation_work is 'Ta''mirlash va saqlash ishi';
comment on table hrt.source_document is 'Tarixiy manba: kitob, xarita, eski surat';
comment on table hrt.heritage_source is 'Obyekt va manba bog''lanishi';
comment on table hrt.model is 'Merosning 3D modeli: o''lchangan yoki tiklangan alohida belgilanadi';
comment on table hrt.hypothesis is 'Qayta tiklash taxmini: nima uchun shunday tasvirlangan';
comment on table hrt.hypothesis_evidence is 'Taxmin dalili';
comment on table hrt.annotation is 'Modeldagi izoh nuqtasi';
comment on table tour.attraction is 'Diqqatga sazovor joy kartasi';
comment on table tour.attraction_tip is 'Foydali maslahat: kiyim, suratga olish, qulaylik';
comment on table tour.guide is 'Gid: odam yoki AI';
comment on table tour.tour is 'Sayohat dasturi, virtual yoki haqiqiy';
comment on table tour.tour_stop is 'Sayohat bekati';
comment on table tour.tour_run is 'Foydalanuvchining sayohat o''tishi';
comment on table tour.tour_group is 'Birga sayohat guruhi: jonli gid bilan virtual yurish';
comment on column tour.audio_guide.is_synthetic is 'Kompyuter ovozi';
comment on table tour.audio_guide is 'Audio gid';
comment on table tour.audio_segment is 'Audio gid bo''lagi, joyga bog''langan';
comment on table tour.panorama is '360 darajali surat';
comment on table tour.panorama_link is 'Panoramalar orasida yurish';
comment on table tour.ticket_type is 'Kirish chiptasi turi';
comment on table tour.ticket is 'Sotilgan chipta';
comment on table tour.event is 'Tadbir: festival, ko''rgazma, konsert';
comment on table tour.itinerary is 'Shaxsiy sayohat rejasi';
comment on table tour.itinerary_item is 'Reja bandi';
comment on table tour.favourite is 'Saqlangan joy';
comment on table tour.postcard is 'O''yinda olingan otkritka surati';
comment on column biz.organisation.stir is 'Soliq raqami, 9 xona';
comment on column biz.organisation.state is 'Ochiq ma''lumotdan yoki tasdiqlangan mijoz';
comment on column biz.organisation.source_id is 'Ma''lumot manbasi';
comment on column biz.organisation.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column biz.organisation.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table biz.organisation is 'Tashkilot yoki tadbirkor';
comment on table biz.member is 'Tashkilot xodimi va huquqi';
comment on table biz.category is 'Joy va biznes turi';
comment on column biz.branch.is_showcase is 'Biz yuqori sifatda qurib bergan joy';
comment on table biz.branch is 'Filial yoki savdo nuqtasi';
comment on table biz.branch_category is 'Qo''shimcha turlar';
comment on table biz.contact is 'Aloqa: telefon, Telegram, Instagram, sayt';
comment on table biz.opening_period is 'Ish vaqti';
comment on table biz.special_day is 'Bayram yoki maxsus ish kuni';
comment on table biz.service_area is 'Yetkazib berish yoki xizmat hududi';
comment on table biz.attribute is 'Qulaylik: Wi-Fi, to''xtash joyi, karta qabul qilish';
comment on table biz.claim is 'Biznes egasining joyni tasdiqlashi';
comment on column biz.product.mxik_code is 'Soliq tasnif kodi';
comment on table biz.product is 'Mahsulot yoki xizmat';
comment on table biz.product_category is 'Menyu yoki katalog bo''limi';
comment on table biz.mxik_code is 'Mahsulot va xizmatlar yagona tasnifi';
comment on table biz.offer is 'Aksiya yoki chegirma';
comment on table biz.showcase_request is 'Biznesning "joyimni kuchli formatda qurib bering" so''rovi';
comment on table biz.showcase_contract is 'Qurib berish shartnomasi';
comment on table biz.showcase_project is 'Biznes joyini 3D qurish loyihasi: tashqi, ichki, jihoz, xodim';
comment on table biz.showcase_task is 'Loyiha ishi';
comment on table biz.showcase_review is 'Mijozning qabul qilishi yoki izohi';
comment on table biz.showcase_feature is 'Joydagi interaktiv imkoniyat: buyurtma, o''yin topshirig''i, chegirma sovg''asi';
comment on table biz.ad_campaign is 'Reklama kampaniyasi';
comment on table biz.ad_creative is 'Reklama materiali';
comment on table biz.ad_slot is 'Dunyodagi reklama joyi';
comment on table biz.outdoor_ad_passport is 'Haqiqiy tashqi reklama joyining pasporti';
comment on table biz.ad_rule is 'Qayerda reklama qo''yib bo''lmasligi, masalan meros obyektida';
comment on table biz.ad_booking is 'Reklama joyining band qilinishi';
comment on column biz.ad_event.viewer_hash is 'Shaxsni ko''rsatmaydigan belgi';
comment on table biz.ad_event is 'Ko''rish yoki bosish, vaqt bo''yicha bo''lingan';
comment on table biz.ad_report_day is 'Kunlik reklama hisoboti';
comment on table biz.resource is 'Band qilinadigan narsa: stol, xona, usta';
comment on table biz.booking is 'Band qilish';
comment on table biz.customer_order is 'Biznesga berilgan buyurtma';
comment on table biz.customer_order_item is 'Buyurtma bandi';
comment on table biz.delivery is 'Yetkazib berish';
comment on table biz.review is 'Joy, sayohat yoki mahsulotga baho';
comment on table biz.review_reply is 'Biznes javobi';
comment on table biz.estate_listing is 'Ko''chmas mulk e''loni';
comment on table biz.estate_listing_media is 'E''lon rasmlari va virtual tur';
comment on table biz.api_client is 'API mijozi: hamkor ilova';
comment on table biz.api_key is 'API kaliti, faqat xeshi saqlanadi';
comment on table biz.api_usage_day is 'Kunlik API sarfi';
comment on table biz.webhook is 'Hamkorga avtomatik xabar manzili';
comment on table biz.webhook_delivery is 'Yuborilgan xabar va javobi';
comment on column pay.provider.amount_unit is 'Provayder summani qaysi birlikda kutadi';
comment on table pay.provider is 'To''lov tizimi: Payme, Click, Uzum, chet el kartasi';
comment on table pay.sku is 'Sotiladigan narsa: buyum, quti, obuna, chipta, xizmat';
comment on table pay.price is 'Narx va amal qilish davri';
comment on table pay.promo_code is 'Chegirma kodi';
comment on column pay.purchase.organisation_id is 'Yuridik shaxs xaridi';
comment on table pay.purchase is 'Xarid (haqiqiy pul)';
comment on table pay.order_item is 'Xarid bandi';
comment on table pay.payment is 'To''lov urinishi';
comment on table pay.payment_event is 'Provayderdan kelgan xabar, takrorlansa ikki marta hisoblanmaydi';
comment on table pay.card_token is 'Karta tokeni: karta raqami bizda saqlanmaydi';
comment on table pay.refund is 'Qaytarish';
comment on table pay.dispute is 'Nizo yoki bank e''tirozi';
comment on table pay.plan is 'Obuna rejasi';
comment on table pay.subscription is 'Obuna';
comment on table pay.entitlement is 'Berilgan huquq yoki imkoniyat';
comment on table pay.fiscal_receipt is 'Soliq cheki';
comment on table pay.fiscal_line is 'Chek qatori';
comment on table pay.invoice is 'Yuridik shaxsga hisob-faktura';
comment on table pay.ledger_account is 'Buxgalteriya hisobi';
comment on column pay.ledger_entry.delta_amount is 'Musbat debet, manfiy kredit; bitta amal yig''indisi nolga teng';
comment on table pay.ledger_entry is 'Ikki yoqlama yozuv: haqiqiy pulning to''liq tarixi';
comment on table pay.payout is 'Hamkorga pul o''tkazish';
comment on table pay.reconciliation is 'Provayder hisoboti bilan solishtirish';
comment on table pay.spending_limit is 'Xarajat chegarasi: qonun, tizim yoki o''zi qo''ygan';
comment on table pay.spending_counter is 'Davrdagi xarajat hisoblagichi';
comment on table iam.account is 'Yagona akkaunt: o''yin, turizm, biznes va raqamli nusxa uchun';
comment on table iam.profile is 'Ommaviy profil';
comment on column iam.identity.subject is 'Provayderdagi doimiy raqam';
comment on table iam.identity is 'Kirish usuli: telefon, Telegram, Google, OneID';
comment on table iam.phone_code is 'Bir martalik SMS kodi, xeshi saqlanadi';
comment on table iam.oneid_profile is 'OneID''dan olingan tasdiqlangan ma''lumot, shifrlangan';
comment on table iam.age_verification is 'Yosh tasdig''i: 18+ rejim va qutilar uchun';
comment on table iam.guardian_link is 'Ota-ona va farzand akkaunti';
comment on table iam.guardian_approval is 'Ota-ona tasdig''i: xarid, chat, do''stlik';
comment on column iam.session.mfa_at is 'Ikkinchi bosqich oxirgi marta qachon tasdiqlangan';
comment on table iam.session is 'Kirish seansi';
comment on table iam.device is 'Qurilma';
comment on table iam.role is 'Rol';
comment on column iam.permission.mfa_within is 'Bu amal uchun ikkinchi bosqich shu vaqt ichida tasdiqlangan bo''lishi kerak';
comment on table iam.permission is 'Ruxsat';
comment on table iam.role_permission is 'Rolga berilgan ruxsatlar';
comment on table iam.account_role is 'Akkauntga berilgan rollar, hudud bilan cheklash mumkin';
comment on table iam.consent_document is 'Rozilik matni va versiyasi';
comment on column iam.consent.given_by_id is 'O''zi yoki ota-onasi';
comment on table iam.consent is 'Berilgan yoki qaytarib olingan rozilik';
comment on table iam.data_category is 'Shaxsiy ma''lumot turi va saqlash joyi';
comment on table iam.data_request is 'Ma''lumotni olish yoki o''chirish so''rovi';
comment on table iam.setting is 'Foydalanuvchi sozlamalari';
comment on table iam.notification is 'Xabarnoma';
comment on table iam.notification_channel is 'Xabar olish yo''li: butunlay yoqish yoki o''chirish';
comment on table iam.block is 'Bloklangan foydalanuvchi';
comment on table iam.audit is 'Muhim amallar jurnali, o''zgartirilmaydi';
comment on table game.mode is 'O''yin rejimi: 12+ va 18+';
comment on table game.region_server is 'Server guruhi: hudud va yosh rejimi bo''yicha';
comment on table game.shard is 'Dunyoning bitta nusxasi';
comment on column game.player.trust is 'Aldashga shubha bahosi';
comment on table game.player is 'O''yinchi, akkauntning o''yindagi tomoni';
comment on table game.player_stat is 'O''yinchi ko''rsatkichlari';
comment on table game.save_snapshot is 'Saqlangan holat, versiyasi bilan';
comment on table game.level_rule is 'Daraja va kerakli tajriba';
comment on table game.xp_rule is 'Tajriba manbasi va kunlik chegarasi';
comment on table game.xp_entry is 'Olingan tajriba yozuvi';
comment on table game.coin is 'O''yin puli turi';
comment on table game.wallet is 'O''yinchi hamyoni, haqiqiy pulga qaytmaydi';
comment on table game.wallet_entry is 'O''yin pulining har bir harakati, serverda yoziladi';
comment on table game.item is 'O''yin buyumi: mashina, kiyim, bo''yoq, bezak, qurol';
comment on table game.item_price is 'O''yin puliga narxi';
comment on table game.inventory is 'O''yinchidagi buyum';
comment on table game.inventory_log is 'Buyum harakati jurnali';
comment on table game.trade is 'O''yinchilar orasida almashish';
comment on table game.trade_item is 'Almashishdagi buyumlar';
comment on column game.loot_box.age_mode is 'Haqiqiy pulga faqat 18+';
comment on table game.loot_box is 'Tasodifiy quti';
comment on column game.loot_box_version.guarantee_after is 'Necha ochishda noyob buyum kafolatlanadi';
comment on table game.loot_box_version is 'Ehtimollar jadvalining versiyasi: e''lon qilingandan keyin o''zgarmaydi';
comment on table game.loot_drop is 'Qutidan chiqishi mumkin bo''lgan narsa va ehtimoli';
comment on table game.loot_opening is 'Quti ochilishi: natija serverda tanlanadi va isbotlanadi';
comment on table game.vehicle_model is 'Transport modeli: mashina, mototsikl, avtobus, vertolyot';
comment on table game.vehicle_spec is 'Haydash xususiyatlari';
comment on table game.vehicle_attachment is 'Chiroq, raqam, nishon, quvur, o''rindiq joylari';
comment on table game.livery is 'Transport bo''yog''i: taksi, politsiya, avtobus';
comment on table game.upgrade_type is 'Tyuning turi va darajalari';
comment on table game.player_vehicle is 'O''yinchining mashinasi';
comment on table game.player_vehicle_upgrade is 'O''rnatilgan tyuning';
comment on table game.service_visit is 'Yoqilg''i, ta''mir yoki yuvish';
comment on table game.driver_licence is 'O''yindagi haydovchilik guvohnomasi va jarima ballari';
comment on table game.exam_question is 'Haydovchilik imtihoni savoli';
comment on table game.exam_exercise is 'Avtodrom mashqi';
comment on table game.training_course is 'Haydovchilik kursi';
comment on table game.exam_attempt is 'Imtihon urinishi';
comment on table game.violation is 'O''yindagi qoidabuzarlik va jarima';
comment on table game.court_case is 'Sud ishi';
comment on table game.vehicle_hold is 'Jarima maydonchasiga olingan mashina';
comment on table game.crime_type is 'O''yindagi qonunbuzarlik turi va og''irligi';
comment on table game.wanted_level is 'Qidiruv darajasi qoidasi: qachon qancha patrul keladi';
comment on table game.wanted_case is 'O''yinchi ustidan ta''qib';
comment on table game.patrol_stop is 'Patrul to''xtatishi va hujjat tekshiruvi';
comment on table game.police_unit_type is 'Patrul birligi turi';
comment on table game.roadblock_plan is 'To''siq qo''yish joyi va shakli';
comment on table game.race_track is 'Poyga yo''li';
comment on table game.race_gate is 'Nazorat nuqtasi';
comment on table game.race is 'Bitta poyga';
comment on table game.race_entry is 'Poyga ishtirokchisi va natijasi';
comment on table game.replay is 'Yozuv: poyga yoki sayohat, ulashish mumkin';
comment on table game.best_time is 'Eng yaxshi vaqtlar';
comment on table game.taxi_service is 'Taksi xizmati va klassi';
comment on column game.job_order.route_m is 'Yo''l grafidan serverda hisoblangan';
comment on table game.job_order is 'Taksi, yetkazib berish yoki yuk buyurtmasi, masofani server hisoblaydi';
comment on table game.mission is 'Topshiriq';
comment on table game.mission_step is 'Topshiriq qadami';
comment on table game.mission_link is 'Topshiriqlar ketma-ketligi';
comment on table game.mission_run is 'O''yinchining topshiriqni bajarishi';
comment on table game.story is 'Hikoya: qismlar to''plami';
comment on table game.story_episode is 'Hikoya qismi';
comment on table game.character is 'Personaj: yo''lovchi, sotuvchi, inspektor, tarixiy shaxs';
comment on table game.dialogue_node is 'Suhbat bosqichi';
comment on table game.dialogue_choice is 'Javob varianti';
comment on table game.ai_talk is 'AI bilan jonli suhbat';
comment on table game.ai_talk_message is 'AI suhbatidagi gap';
comment on table game.chatter_pack is 'Ko''cha gaplari to''plami, odam tekshiradi';
comment on table game.crowd_profile is 'Odamlar ko''rinishi va zichligi, hudud va vaqt bo''yicha';
comment on table game.traffic_profile is 'Trafik zichligi va tarkibi';
comment on table game.driver_profile is 'Haydovchi xulqi: xotirjam, oddiy, tajovuzkor';
comment on table game.animal_type is 'Hayvon va qushlar: it, mushuk, laylak, kabutar';
comment on table game.spawn_point is 'Paydo bo''lish nuqtasi';
comment on table game.travel_point is 'Tez yurish nuqtasi: vokzal, aeroport, metro';
comment on column game.travel_link.real_minutes is 'Hayotdagi vaqt';
comment on column game.travel_link.game_seconds is 'O''yindagi kutish';
comment on column game.travel_link.can_ride is 'Vagonda haqiqiy vaqtda yurish mumkin';
comment on table game.travel_link is 'Tez yurish yo''nalishi: Toshkent-Samarqand poyezdi';
comment on column game.travel.vehicle_id is 'Mashinasi bilan birga';
comment on table game.travel is 'O''yinchining tez yurishi';
comment on table game.property_rule is 'Binoning o''yindagi narxi qoidasi';
comment on table game.property is 'O''yinda sotib olinadigan mulk: istalgan bino yoki xonadon';
comment on table game.property_deal is 'O''yin mulki savdosi tarixi';
comment on table game.property_decor is 'Uyni bezash, jihozlar joylashuvi';
comment on table game.home_visit is 'Mehmonga borish va kirish ruxsati';
comment on table game.business_type is 'O''yindagi biznes turi: choyxona, novvoyxona, avtoyuvish';
comment on table game.player_business is 'O''yinchining biznesi';
comment on table game.employee is 'O''yindagi xodim';
comment on table game.employee_trait is 'Xodim xislati';
comment on table game.employee_trait_link is 'Xodimning xislatlari';
comment on table game.business_hour is 'Biznesning soatlik natijasi, serverda hisoblanadi';
comment on table game.crew is 'Jamoa yoki klan';
comment on table game.crew_member is 'Jamoa a''zosi';
comment on table game.crew_request is 'Jamoaga ariza yoki taklif';
comment on table game.crew_goal is 'Jamoaning haftalik maqsadi';
comment on table game.territory is 'Hudud: tuman yoki mahalla uchun kurash';
comment on table game.war is 'Jamoalar bahsi';
comment on table game.war_contribution is 'O''yinchining bahsdagi hissasi';
comment on table game.season is 'Mavsum';
comment on table game.season_reward is 'Mavsum mukofoti';
comment on table game.season_progress is 'O''yinchining mavsumdagi natijasi';
comment on table game.achievement is 'Yutuq';
comment on table game.player_achievement is 'Olingan yutuq';
comment on table game.leaderboard is 'Reyting jadvali';
comment on table game.leaderboard_entry is 'Reytingdagi natija';
comment on table game.daily_reward is 'Kunlik kirish mukofoti';
comment on table game.daily_claim is 'Olingan kunlik mukofot';
comment on table game.live_event is 'Dunyodagi tadbir: Navro''z bayrami, poyga kuni, ikki barobar pul';
comment on table game.live_event_entry is 'Tadbirda qatnashish';
comment on table game.collectible is 'Yashirilgan yig''iladigan narsa';
comment on table game.discovery is 'O''yinchi topgan joy yoki narsa';
comment on table game.outfit is 'Tashqi ko''rinish: kiyim, milliy libos, soch';
comment on table game.outfit_item is 'Kiyimdagi buyumlar';
comment on table game.weapon is 'Qurol, faqat 18+ rejimda';
comment on table game.combat_event is 'To''qnashuv yozuvi, 18+';
comment on table game.heist is 'Yirik jamoaviy topshiriq rejasi, 18+';
comment on table game.physics_object is 'Urilganda uchadigan yoki sinadigan narsa sozlamasi';
comment on table game.quality_preset is 'Grafika sifati: ko''rish masofasi, soya, mashinalar soni';
comment on table game.sky_preset is 'Osmon, yorug''lik va ob-havo ko''rinishi';
comment on table game.room is 'O''yin xonasi: poyga, topshiriq, sayohat, uy';
comment on table game.room_player is 'Xonadagi o''yinchi';
comment on table game.match_ticket is 'O''yinchi qidirish navbati';
comment on table game.presence is 'Hozir onlayn o''yinchi';
comment on table game.ride_share is 'Birga yurish: haydovchi va yo''lovchilar';
comment on table game.cheat_signal is 'Aldashga shubha: sakrash, imkonsiz daromad';
comment on table social.friendship is 'Do''stlik';
comment on table social.invite is 'Do''st taklif qilish havolasi';
comment on table social.invite_use is 'Taklif orqali kelgan foydalanuvchi va mukofot';
comment on table social.party is 'Vaqtinchalik guruh';
comment on table social.party_member is 'Guruh a''zosi';
comment on table social.channel is 'Suhbat kanali: yaqindagilar, guruh, jamoa, shaxsiy, shahar';
comment on table social.channel_member is 'Kanal a''zosi';
comment on table social.message is 'Matnli xabar, vaqt bo''yicha bo''lingan';
comment on table social.quick_phrase is 'Tayyor ibora';
comment on table social.emote is 'Imo-ishora va raqs';
comment on table social.word_rule is 'Taqiqlangan so''z yoki ibora';
comment on column social.voice_room.server_region is 'Ovoz oqimi O''zbekistondagi serverdan o''tadi';
comment on table social.voice_room is 'Ovozli xona';
comment on table social.voice_presence is 'Ovozli xonada bo''lish: kim va qachon, ovozning o''zi yozilmaydi';
comment on table social.voice_mute is 'Boshqa o''yinchining ovozini o''chirish';
comment on table social.report is 'Shikoyat';
comment on table social.voice_clip is 'Shikoyat paytida saqlangan oxirgi 60 soniya, 30 kundan keyin o''chiriladi';
comment on table social.moderation_case is 'Nazorat ishi';
comment on table social.sanction is 'Jazo: ogohlantirish, ovozni o''chirish, vaqtincha yoki doimiy taqiq';
comment on table social.appeal is 'Jazoga e''tiroz';
comment on table social.post is 'Lenta posti: surat, video yozuv, e''lon';
comment on table social.post_reaction is 'Postga munosabat';
comment on table social.post_comment is 'Postga izoh';
comment on table social.share_link is 'Ulashiladigan havola: joy, poyga, uy, sayohat';
comment on table social.gift is 'Do''stga sovg''a';
comment on table ops.feature_flag is 'Imkoniyatni yoqish yoki o''chirish';
comment on table ops.experiment is 'Taqqoslash sinovi';
comment on table ops.experiment_member is 'Sinov ishtirokchisi';
comment on table ops.config is 'Server sozlamasi, versiyasi bilan';
comment on table ops.analytics_event is 'Foydalanish hodisasi, shaxssiz, vaqt bo''yicha bo''lingan';
comment on table ops.metric_day is 'Kunlik yig''ma ko''rsatkich';
comment on table ops.client_error is 'Mijoz xatosi, bir xillari birlashtirilgan';
comment on table ops.client_error_sample is 'Xato namunasi';
comment on table ops.perf_sample is 'Tezlik o''lchovi: kadr soni, xotira, yuklanish vaqti';
comment on table ops.support_ticket is 'Yordam so''rovi';
comment on table ops.support_message is 'Yordam so''rovidagi yozishuv';
comment on table ops.job is 'Fon ishi';
comment on table ops.schedule is 'Muntazam ish jadvali';
comment on table ops.rate_limit is 'So''rovlar chegarasi';
comment on table ops.external_service is 'Tashqi xizmat: narxi, kvotasi, holati';
comment on table ops.deployment is 'Chiqarilgan dastur versiyasi';
comment on table ops.maintenance is 'Texnik ishlar e''loni';
comment on table ops.backup is 'Zaxira nusxa va tiklash sinovi';
comment on table ops.incident is 'Nosozlik';
comment on table pipe.attribution_line is 'Ekranda va hisobotda ko''rsatiladigan manba yozuvi';
comment on table pipe.imagery_scene is 'Sun''iy yo''ldosh yoki aerosurat kadri';
comment on table geo.sport_ground is 'Sport maydoni: futbol, tennis, basketbol';
comment on column geo.ground_area.source_id is 'Ma''lumot manbasi';
comment on column geo.ground_area.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column geo.ground_area.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table geo.ground_area is 'Yer yuzasining chiziladigan bo''lagi: o''tloq, qum, tuproq, beton';
comment on column road.range_rule.source_id is 'Ma''lumot manbasi';
comment on column road.range_rule.source_ref is 'Manbadagi asl raqam, masalan OSM id';
comment on column road.range_rule.confidence is 'Ishonch darajasi, 0 dan 1 gacha';
comment on table road.range_rule is 'Bo''lakning bir qismiga tegishli xususiyat: kenglik, qoplama, daraja, belgi';
comment on table road.destination_sign is 'Yo''nalish ko''rsatkichi: qaysi tomonda qaysi shahar';
comment on table road.plate_format is 'Davlat raqami ko''rinishi va hudud kodi';
comment on table road.fleet_vehicle is 'Tashuvchining haqiqiy transporti: avtobus, metro poyezdi';
comment on table biz.brand is 'Brend yoki tarmoq';
comment on table biz.shop_sign is 'Do''kon peshtaxtasi: matni, rangi va joyi';
comment on table biz.oauth_grant is 'Hamkor ilovaga foydalanuvchi bergan ruxsat';
comment on table pay.tax_rate is 'Soliq stavkasi va amal qilish davri';
comment on table game.stunt_zone is 'Tryuk joyi: tramplin, tezlatkich, drift maydoni';
comment on table game.stunt_score is 'Tryuk natijasi';
comment on table game.map_marker is 'O''yinchi xaritaga qo''ygan belgi';
comment on table game.metro_design is 'Metro zali va poyezd ko''rinishi';
comment on table game.parked_vehicle_rule is 'Yo''l chetida turgan mashinalar zichligi';
comment on column ai.provider.service_id is 'Oylik byudjet va kvota shu yerda';
comment on column ai.provider.sends_data_abroad is 'Shaxsiy ma''lumot bunday xizmatga yuborilmaydi';
comment on table ai.provider is 'AI xizmati: bulutdagi yoki o''z serverimizdagi';
comment on table ai.model is 'AI modeli va narxi';
comment on column ai.model_version.dimensions is 'Vektor uzunligi, faqat qidiruv modellarida';
comment on column ai.model_version.file_id is 'O''z serverimizda ishlaydigan model fayli';
comment on table ai.model_version is 'Modelning aniq versiyasi, bir vaqtda bittasi joriy';
comment on table ai.route is 'Vazifa uchun modellar navbati: birinchisi ishlamasa keyingisi';
comment on table ai.route_step is 'Navbatdagi model, vaqt va narx chegarasi';
comment on table ai.prompt is 'So''rov andozasi: gid, tarjima, personaj suhbati';
comment on table ai.prompt_version is 'Andoza versiyasi, e''lon qilingach o''zgarmaydi';
comment on column ai.call.organisation_id is 'Xarajat shu biznes hisobiga bo''lsa';
comment on table ai.call is 'Har bir AI chaqiruvi, tokenlari va narxi, vaqt bo''yicha bo''lingan';
comment on table ai.usage_day is 'Foydalanuvchining kunlik AI sarfi, chaqiruvlardan o''zi yig''iladi';
comment on table ai.result_cache is 'Bir xil so''rovning tayyor javobi, qayta pul sarflanmaydi';
comment on column ai.translation.model_version_id is 'Bo''sh bo''lsa odam tarjimasi';
comment on table ai.translation is 'Tarjima xotirasi: bir marta tarjima qilingan matn qayta ishlatiladi';
comment on table ai.translation_job is 'Bitta maydonni bir tildan boshqasiga tarjima qilish ishi';
comment on table ai.text_embedding is 'Matn bo''lagining ma''no vektori: "ko''k gumbazli madrasa" kabi qidiruv uchun';
comment on table ai.image_embedding is 'Rasmning ma''no vektori: suratdan joy topish va o''xshash rasmlar';
comment on table ai.embedding_job is 'Model almashganda vektorlarni qayta hisoblash ishi';
comment on table asset.signing_key is 'Oflayn paketlarni imzolash kaliti, faqat ochiq qismi';
comment on table asset.offline_pack is 'Internetsiz ishlash uchun yuklab olinadigan paket';
comment on table asset.offline_pack_language is 'Paketga kirgan tillar';
comment on column asset.offline_pack_version.delta_from_id is 'Faqat farqi yuklanadigan oldingi versiya';
comment on table asset.offline_pack_version is 'Paket versiyasi: imzolanadi, e''lon qilingach o''zgarmaydi';
comment on column asset.offline_pack_file.tier is '1 asosiy ma''lumot, 2 to''liq media, 3 internet borida yuklanadi';
comment on table asset.offline_pack_file is 'Paketdagi fayl';
comment on table asset.offline_download is 'Paketni yuklab olish, vaqt bo''yicha bo''lingan';
comment on column tour.ar_anchor.anchor_code is 'Provayder bergan raqam';
comment on table tour.ar_anchor is 'AR langari: virtual narsani haqiqiy joyga bog''laydigan nuqta';
comment on column tour.ar_overlay.hypothesis_id is 'Tiklangan ko''rinish qaysi taxminga asoslangan';
comment on column tour.ar_overlay.shown is 'Faqat shu davrda ko''rinadi, masalan Navro''zda';
comment on table tour.ar_overlay is 'Telefon kamerasida obyekt ustida ko''rinadigan narsa';
comment on column tour.ar_challenge.answer is 'Faqat serverda, mijozga yuborilmaydi';
comment on table tour.ar_challenge is 'Joyga borib bajariladigan AR topshiriq';
comment on table tour.ar_challenge_run is 'Bajarilgan AR topshiriq, har kim bir marta mukofot oladi';
comment on table tour.ar_session is 'Yakka yoki birgalikdagi AR sayohat';
comment on table tour.ar_session_member is 'AR sayohat ishtirokchisi';
comment on column iam.notification_topic.is_critical is 'O''chirib bo''lmaydi va tinch soatda ham yuboriladi';
comment on table iam.notification_topic is 'Xabarnoma mavzusi: xavfsizlik, to''lov, do''stlar, aksiya';
comment on table iam.notification_template is 'Xabarnoma andozasi';
comment on column iam.notification_template_version.short_body is 'SMS va push uchun';
comment on table iam.notification_template_version is 'Andoza matni barcha tillarda, e''lon qilingach o''zgarmaydi';
comment on table iam.notification_preference is 'Foydalanuvchi qaysi mavzuni qaysi yo''l bilan olishi';
comment on column iam.quiet_hours.weekdays is '1 dushanba, 7 yakshanba, boshlangan kun bo''yicha';
comment on table iam.quiet_hours is 'Tinch soatlar: bu vaqtda muhim bo''lmagan xabar kelmaydi';
comment on column iam.notification_delivery.hold_until is 'Tinch soat tugaguncha kutadi';
comment on table iam.notification_delivery is 'Xabarni bitta yo''l bilan yuborish urinishi, vaqt bo''yicha bo''lingan';
comment on column iam.notification_bounce.address_hash is 'Manzilning o''zi saqlanmaydi';
comment on table iam.notification_bounce is 'Xabar bormaydigan manzil, unga qayta yuborilmaydi';
comment on column iam.mfa_method.secret_encrypted is 'Kod ilovasi kaliti, shifrlangan';
comment on table iam.mfa_method is 'Ikkinchi himoya bosqichi: kod ilovasi, passkey, zaxira kodlar';
comment on table iam.mfa_backup_code is 'Zaxira kod, xeshi saqlanadi, bir marta ishlaydi';
comment on table iam.mfa_challenge is 'Ikkinchi bosqichni so''rash, bir necha daqiqa yashaydi';
comment on table ops.event_type is 'Tizim voqealari ro''yxati, masalan building.updated.v1';
comment on table ops.event_outbox is 'Yuborilishi kerak bo''lgan voqealar: asosiy o''zgarish bilan bitta amalda yoziladi';
comment on table ops.event_log is 'Yuborilgan voqealar tarixi, o''zgarmaydi, vaqt bo''yicha bo''lingan';

-- Rules that plain constraints cannot express. Applied after schema.sql.

-- Search key: one form for Latin/Cyrillic Uzbek, all apostrophe variants removed.
create function core.search_key(value text) returns text language sql immutable strict parallel safe as $$
  select trim(regexp_replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(value),
        'ш','sh'),'щ','sh'),'ч','ch'),'ю','yu'),'я','ya'),'ё','yo'),'ц','ts'),'ж','j'),'ў','o'),'ғ','g'),
      'абвгдезийклмнопрстуфхыэқҳъь' || 'ʻʼ‘’`´''ʹ',
      'abvgdeziyklmnoprstufxieqh'),
    '\s+', ' ', 'g'))
$$;
comment on function core.search_key(text) is 'Qidiruv kaliti: kirill va lotin bir xil ko''rinishga keladi, apostroflar olib tashlanadi';

-- updated_at
create function core.touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
do $$
declare r record;
begin
  for r in select c.table_schema s, c.table_name t from information_schema.columns c
           join information_schema.tables t using (table_schema, table_name)
           where c.column_name = 'updated_at' and t.table_type = 'BASE TABLE'
             and c.table_schema in ('core','pipe','geo','bld','asset','capture','road','twin','hrt','tour','biz','pay','iam','game','social','ops','ai') loop
    execute format('create trigger touch before update on %I.%I for each row execute function core.touch()', r.s, r.t);
  end loop;
end $$;

-- Append-only journals
create function core.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% jadvali faqat qo''shiladi, o''zgartirilmaydi', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
end $$;
create trigger append_only before update or delete on iam.audit for each row execute function core.forbid_change();
create trigger append_only before update or delete on pay.ledger_entry for each row execute function core.forbid_change();
create trigger append_only before update or delete on game.wallet_entry for each row execute function core.forbid_change();
create trigger append_only before update or delete on game.loot_opening for each row execute function core.forbid_change();

-- Real money: every operation must balance to zero at commit
create function pay.check_operation() returns trigger language plpgsql as $$
declare total numeric;
begin
  select sum(delta_amount) into total from pay.ledger_entry where operation_id = new.operation_id;
  if total <> 0 then
    raise exception 'Buxgalteriya amali % muvozanatda emas: %', new.operation_id, total using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger balanced after insert on pay.ledger_entry deferrable initially deferred
  for each row execute function pay.check_operation();

-- Game money: the balance changes only through journal entries
create function game.apply_wallet_entry() returns trigger language plpgsql as $$
begin
  perform set_config('game.wallet_entry', 'on', true);
  update game.wallet set balance = balance + new.delta where id = new.wallet_id returning balance into new.balance_after;
  perform set_config('game.wallet_entry', 'off', true);
  return new;
end $$;
create trigger apply before insert on game.wallet_entry for each row execute function game.apply_wallet_entry();
create function game.guard_wallet() returns trigger language plpgsql as $$
begin
  if new.balance <> (case when tg_op = 'INSERT' then 0 else old.balance end)
     and coalesce(current_setting('game.wallet_entry', true), 'off') <> 'on' then
    raise exception 'Hamyon qoldig''i faqat wallet_entry orqali o''zgaradi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger guard before insert or update of balance on game.wallet for each row execute function game.guard_wallet();

-- Loot boxes: published odds add up to 1 and never change; paid opening only for verified adults
create function game.check_publish() returns trigger language plpgsql as $$
declare total numeric;
begin
  if old.published_at is not null then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  if new.published_at is not null then
    select coalesce(sum(probability), 0) into total from game.loot_drop where box_version_id = new.id;
    if total <> 1 then
      raise exception 'Ehtimollar yig''indisi 1 bo''lishi kerak, hozir %', total using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger publish before update on game.loot_box_version for each row execute function game.check_publish();
create function game.guard_drop() returns trigger language plpgsql as $$
begin
  if exists (select from game.loot_box_version v where v.published_at is not null
             and v.id in (coalesce(new.box_version_id, old.box_version_id), coalesce(old.box_version_id, new.box_version_id))) then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on game.loot_drop for each row execute function game.guard_drop();
create function game.check_opening() returns trigger language plpgsql as $$
begin
  if not exists (select from game.loot_box_version v join game.loot_drop d on d.box_version_id = v.id
                 where v.id = new.box_version_id and d.id = new.drop_id and v.published_at is not null) then
    raise exception 'Quti versiyasi e''lon qilinmagan yoki natija shu qutidan emas' using errcode = 'check_violation';
  end if;
  if new.order_item_id is not null and not exists (
      select from game.player p join iam.age_verification a on a.account_id = p.account_id
      where p.id = new.player_id and a.is_adult and a.method <> 'self_declared' and (a.expires_at is null or a.expires_at > now())) then
    raise exception 'Pulli quti faqat yoshi tasdiqlangan 18+ foydalanuvchiga' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger allowed before insert on game.loot_opening for each row execute function game.check_opening();

-- Spending limits are checked when a purchase goes to payment
create function pay.check_limit() returns trigger language plpgsql as $$
declare
  lim record;
  boxes bigint;
  spent_now bigint;
  start_day date;
begin
  if new.state <> 'awaiting_payment' or old.state = 'awaiting_payment' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.account_id::text, 0));
  select coalesce(sum(round(i.quantity * i.unit_price)), 0) into boxes
    from pay.order_item i join pay.sku s on s.id = i.sku_id where i.purchase_id = new.id and s.kind = 'loot_box';
  for lim in select scope, period, min(amount) as amount from pay.spending_limit
             where account_id = new.account_id and active_from <= now() group by scope, period loop
    start_day := date_trunc(lim.period, now())::date;
    select coalesce(sum(spent), 0) into spent_now from pay.spending_counter
      where account_id = new.account_id and scope = lim.scope and period = lim.period and period_start = start_day;
    if spent_now + (case when lim.scope = 'loot_box' then boxes else new.total end) > lim.amount then
      raise exception 'Xarajat chegarasi oshdi: %, %', lim.scope, lim.period using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end $$;
create trigger spending_limit before update of state on pay.purchase for each row execute function pay.check_limit();

-- No advertising on heritage objects or inside their core protection zone
create function biz.check_ad_place() returns trigger language plpgsql as $$
begin
  if exists (select from hrt.heritage_object h where h.feature_id = new.feature_id)
     or exists (select from hrt.protection_zone z where z.kind = 'core' and st_intersects(z.shape, st_force2d(new.position))) then
    raise exception 'Meros obyektida reklama joyi ochilmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger ad_place before insert or update of feature_id, position on biz.ad_slot for each row execute function biz.check_ad_place();

-- One slot is never sold above 100 percent for the same moment
create function biz.check_ad_share() returns trigger language plpgsql as $$
declare used int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.slot_id::text, 1));
  select coalesce(max(total), 0) into used from (
    select sum(b2.share_percent) as total
    from biz.ad_booking b1 join biz.ad_booking b2 on b2.slot_id = b1.slot_id and b2.period @> lower(b1.period) and b2.id <> new.id
    where b1.slot_id = new.slot_id and b1.id <> new.id and b1.period && new.period group by b1.id) s;
  if used + new.share_percent > 100 then
    raise exception 'Reklama joyi bu vaqtda band: % + %', used, new.share_percent using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;
create trigger ad_share before insert or update on biz.ad_booking for each row execute function biz.check_ad_share();

-- A bookable resource with capacity 1 cannot be booked twice for the same time
create function biz.check_booking() returns trigger language plpgsql as $$
declare cap int; used int;
begin
  if new.state in ('cancelled', 'no_show') then
    return new;
  end if;
  select capacity into cap from biz.resource where id = new.resource_id for update;
  select count(*) into used from biz.booking where resource_id = new.resource_id and id <> new.id
    and state in ('pending', 'confirmed') and period && new.period;
  if used >= cap then
    raise exception 'Bu vaqt band' using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;
create trigger free_slot before insert or update on biz.booking for each row execute function biz.check_booking();

-- Published versions are frozen: later only retired_at may change
create function core.guard_published() returns trigger language plpgsql as $$
declare free constant text[] := '{retired_at,updated_at}';
begin
  if old.published_at is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or to_jsonb(new) - free <> to_jsonb(old) - free then
    raise exception 'E''lon qilingan versiya o''zgarmaydi: %', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger published before update or delete on ai.prompt_version for each row execute function core.guard_published();
create trigger published before update or delete on iam.notification_template_version for each row execute function core.guard_published();
create trigger published before update or delete on asset.offline_pack_version for each row execute function core.guard_published();

-- AI: one current version per model, one stored translation per text and author kind
create unique index model_version_current on ai.model_version (model_id) where is_current;
create unique index translation_once on ai.translation (source_hash, source_language_id, target_language_id, model_version_id) nulls not distinct;
create index translation_similar on ai.translation using gin (source_text gin_trgm_ops);

-- AI spending journal: cost and tokens never change; the person and the texts may only be erased (data deletion request)
create function ai.guard_call() returns trigger language plpgsql as $$
declare erasable constant text[] := '{account_id,input_summary,output_text,output}';
begin
  if tg_op = 'DELETE' or to_jsonb(new) - erasable <> to_jsonb(old) - erasable
     or (new.account_id is not null and new.account_id is distinct from old.account_id)
     or (new.input_summary is not null and new.input_summary is distinct from old.input_summary)
     or (new.output_text is not null and new.output_text is distinct from old.output_text)
     or (new.output is not null and new.output is distinct from old.output) then
    raise exception 'AI xarajati yozuvi o''zgarmaydi, faqat shaxsiy ma''lumot o''chiriladi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger guard before update or delete on ai.call for each row execute function ai.guard_call();
create function ai.count_call() returns trigger language plpgsql as $$
begin
  insert into ai.usage_day as u (account_id, model_id, day, tokens_in, tokens_out, calls, cost_usd)
    select new.account_id, v.model_id, (new.at at time zone 'Asia/Tashkent')::date, new.tokens_in, new.tokens_out, 1, new.cost_usd
    from ai.model_version v where v.id = new.model_version_id
  on conflict (account_id, model_id, day) do update set tokens_in = u.tokens_in + excluded.tokens_in, tokens_out = u.tokens_out + excluded.tokens_out,
    calls = u.calls + 1, cost_usd = u.cost_usd + excluded.cost_usd;
  return null;
end $$;
create trigger count_usage after insert on ai.call for each row when (new.account_id is not null) execute function ai.count_call();

-- Vectors of a model with another length or purpose would silently spoil the search
create function ai.check_embedding() returns trigger language plpgsql as $$
begin
  if not exists (select from ai.model_version v join ai.model m on m.id = v.model_id
                 where v.id = new.model_version_id and m.task = 'embedding' and v.dimensions = vector_dims(new.embedding)) then
    raise exception 'Vektor uzunligi % bu modelga mos emas', vector_dims(new.embedding) using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger model_fits before insert or update on ai.text_embedding for each row execute function ai.check_embedding();
create trigger model_fits before insert or update on ai.image_embedding for each row execute function ai.check_embedding();

-- Offline packs: published only complete and signed with a valid key; files of a published version are frozen
create function asset.check_pack_publish() returns trigger language plpgsql as $$
declare files int;
begin
  if new.published_at is null or (tg_op = 'UPDATE' and old.published_at is not null) then
    return new;
  end if;
  select count(*) into files from asset.offline_pack_file where version_id = new.id;
  if files = 0 or files <> new.file_count then
    raise exception 'Paketda % fayl bor, % bo''lishi kerak', files, new.file_count using errcode = 'check_violation';
  end if;
  if exists (select from asset.signing_key k where k.id = new.signing_key_id and (k.revoked_at <= now() or k.valid_from > now())) then
    raise exception 'Imzo kaliti amal qilmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger publish before insert or update on asset.offline_pack_version for each row execute function asset.check_pack_publish();
create function asset.guard_pack_file() returns trigger language plpgsql as $$
begin
  if exists (select from asset.offline_pack_version v where v.published_at is not null
             and v.id in (coalesce(new.version_id, old.version_id), coalesce(old.version_id, new.version_id))) then
    raise exception 'E''lon qilingan paket fayllari o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on asset.offline_pack_file for each row execute function asset.guard_pack_file();

-- Notifications: critical topics cannot be switched off
create function iam.guard_preference() returns trigger language plpgsql as $$
begin
  if not new.is_enabled and exists (select from iam.notification_topic t where t.id = new.topic_id and t.is_critical) then
    raise exception 'Muhim xabarnomani o''chirib bo''lmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger critical before insert or update on iam.notification_preference for each row execute function iam.guard_preference();

-- End of the quiet period that covers the moment, or null. A period such as 22:00-08:00 belongs to the day it starts
create function iam.quiet_until(account uuid, moment timestamptz) returns timestamptz language sql stable as $$
  select max((d.day + q.ends_at + case when q.ends_at < q.starts_at then interval '1 day' else interval '0' end) at time zone q.time_zone)
  from iam.quiet_hours q
  cross join lateral (select moment at time zone q.time_zone as local) l
  cross join lateral (values (l.local::date), (l.local::date - 1)) d(day)
  where q.account_id = account and q.is_enabled and extract(isodow from d.day)::int = any(q.weekdays)
    and l.local >= d.day + q.starts_at
    and l.local < d.day + q.ends_at + case when q.ends_at < q.starts_at then interval '1 day' else interval '0' end
$$;
comment on function iam.quiet_until(uuid, timestamptz) is 'Tinch soat tugaydigan vaqt, tinch soat bo''lmasa bo''sh';
create function iam.check_time_zone() returns trigger language plpgsql as $$
begin
  perform now() at time zone new.time_zone;  -- unknown zone raises 22023
  return new;
end $$;
create trigger known_zone before insert or update of time_zone on iam.quiet_hours for each row execute function iam.check_time_zone();

-- A delivery respects the person's choice and quiet hours; in-app messages are silent and always stored
create function iam.plan_delivery() returns trigger language plpgsql as $$
declare
  who uuid;
  topic record;
  allowed boolean;
begin
  if new.channel = 'in_app' then
    return new;
  end if;
  select n.account_id into who from iam.notification n where n.id = new.notification_id;
  select t.id, t.is_critical, t.is_on_by_default into topic
    from iam.notification n join iam.notification_topic t on t.id = n.topic_id where n.id = new.notification_id;
  if topic.id is null or topic.is_critical then
    return new;
  end if;
  select p.is_enabled into allowed from iam.notification_preference p where p.account_id = who and p.topic_id = topic.id and p.channel = new.channel;
  if not coalesce(allowed, topic.is_on_by_default)
     or exists (select from iam.notification_channel c where c.account_id = who and c.channel = new.channel and not c.is_enabled) then
    raise exception 'Foydalanuvchi bu xabarni % orqali olmaydi', new.channel using errcode = 'check_violation';
  end if;
  if new.state = 'queued' then
    new.hold_until := iam.quiet_until(who, new.queued_at);
    if new.hold_until is not null then
      new.state := 'held';
    end if;
  end if;
  return new;
end $$;
create trigger plan before insert on iam.notification_delivery for each row execute function iam.plan_delivery();

-- Two-step login: a challenge uses the person's own active method and refreshes the session
create function iam.finish_challenge() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.completed_at is not null then
    raise exception 'Tasdiq allaqachon ishlatilgan' using errcode = 'integrity_constraint_violation';
  end if;
  if new.session_id is not null and not exists (select from iam.session s where s.id = new.session_id and s.account_id = new.account_id) then
    raise exception 'Seans boshqa foydalanuvchiniki' using errcode = 'check_violation';
  end if;
  if new.method_id is not null and not exists (
      select from iam.mfa_method m where m.id = new.method_id and m.account_id = new.account_id and m.state = 'active') then
    raise exception 'Himoya usuli faol emas yoki boshqa foydalanuvchiniki' using errcode = 'check_violation';
  end if;
  if new.completed_at is not null then
    if new.method_id is null then
      raise exception 'Qaysi usul bilan tasdiqlangani ko''rsatilmagan' using errcode = 'check_violation';
    end if;
    update iam.session set mfa_at = new.completed_at where id = new.session_id;
    update iam.mfa_method set last_used_at = new.completed_at where id = new.method_id;
  end if;
  return new;
end $$;
create trigger finish before insert or update on iam.mfa_challenge for each row execute function iam.finish_challenge();
create function iam.guard_backup_code() returns trigger language plpgsql as $$
begin
  if old.used_at is not null or new.code_hash <> old.code_hash or new.account_id <> old.account_id then
    raise exception 'Zaxira kod bir marta ishlaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger once before update on iam.mfa_backup_code for each row execute function iam.guard_backup_code();
create function iam.mfa_ok(session uuid, permission_code text) returns boolean language sql stable as $$
  select coalesce((select p.mfa_within is null or coalesce(s.mfa_at > now() - p.mfa_within, false)
                   from iam.session s, iam.permission p
                   where s.id = session and s.revoked_at is null and s.expires_at > now() and p.code = permission_code), false)
$$;
comment on function iam.mfa_ok(uuid, text) is 'Seansda bu amal uchun ikkinchi bosqich yetarlicha yangi tasdiqlanganmi';

-- Events: written in the same transaction as the change, taken by workers without collisions, then moved to the log
create function ops.emit_event(event_code text, subject_kind text, subject_id uuid, payload jsonb, headers jsonb default '{}', trace_id text default null)
returns uuid language plpgsql as $$
declare
  kind uuid;
  event uuid;
begin
  select t.id into kind from ops.event_type t where t.code = event_code and not t.is_retired;
  if kind is null then
    raise exception 'Voqea turi ro''yxatda yo''q: %', event_code using errcode = 'check_violation';
  end if;
  insert into ops.event_outbox (event_type_id, subject_kind, subject_id, payload, headers, trace_id)
    values (kind, emit_event.subject_kind, emit_event.subject_id, emit_event.payload, emit_event.headers, emit_event.trace_id) returning id into event;
  return event;
end $$;
create function ops.claim_events(max_rows int, lease interval default '1 minute') returns setof ops.event_outbox language sql as $$
  update ops.event_outbox o set locked_until = clock_timestamp() + lease, attempts = o.attempts + 1
  where o.id in (select e.id from ops.event_outbox e
                 where e.run_after <= clock_timestamp() and (e.locked_until is null or e.locked_until < clock_timestamp()) and e.attempts < 10
                 order by e.run_after, e.created_at limit max_rows for update skip locked)
  returning o.*
$$;
create function ops.finish_event(event uuid) returns boolean language sql as $$
  with done as (delete from ops.event_outbox where id = event returning *),
       kept as (insert into ops.event_log (id, event_type_id, subject_kind, subject_id, payload, headers, trace_id)
                select id, event_type_id, subject_kind, subject_id, payload, headers, trace_id from done returning 1)
  select exists (select from kept)
$$;
create function ops.fail_event(event uuid, error text) returns void language sql as $$
  update ops.event_outbox set last_error = error, locked_until = null, run_after = clock_timestamp() + interval '10 seconds' * power(2, least(attempts, 10))
  where id = event
$$;
comment on function ops.emit_event(text, text, uuid, jsonb, jsonb, text) is 'Voqeani asosiy o''zgarish bilan bitta amalda navbatga yozadi';
comment on function ops.claim_events(int, interval) is 'Ishchi dastur uchun navbatdagi voqealar, ikki ishchi bir voqeani olmaydi';
comment on function ops.finish_event(uuid) is 'Yuborilgan voqeani navbatdan tarixga o''tkazadi';
comment on function ops.fail_event(uuid, text) is 'Xatoni yozadi va keyinroq qayta urinadi, 10 urinishdan keyin to''xtaydi';
create trigger append_only before update or delete on ops.event_log for each row execute function core.forbid_change();

-- AR: the reward is given only on the spot and in time; a group has a member limit
create function tour.check_ar_run() returns trigger language plpgsql as $$
declare c record;
begin
  select position, trigger_radius_m, time_limit_s, is_active into c from tour.ar_challenge where id = new.challenge_id;
  if not c.is_active then
    raise exception 'Topshiriq yopilgan' using errcode = 'check_violation';
  end if;
  if not st_dwithin(st_force2d(c.position)::geography, new.location::geography, c.trigger_radius_m) then
    raise exception 'O''yinchi topshiriq joyida emas' using errcode = 'check_violation';
  end if;
  if new.duration_s > c.time_limit_s then
    raise exception 'Vaqt tugagan' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger on_the_spot before insert on tour.ar_challenge_run for each row execute function tour.check_ar_run();
create function tour.check_ar_member() returns trigger language plpgsql as $$
declare s record; present int;
begin
  select max_members, ended_at into s from tour.ar_session where id = new.session_id for update;
  if s.ended_at is not null then
    raise exception 'AR sayohat tugagan' using errcode = 'check_violation';
  end if;
  select count(*) into present from tour.ar_session_member where session_id = new.session_id and account_id <> new.account_id and left_at is null;
  if new.left_at is null and present >= s.max_members then
    raise exception 'AR sayohatda joy qolmagan' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger has_place before insert on tour.ar_session_member for each row execute function tour.check_ar_member();
