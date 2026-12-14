-- Create: where concept files live.
--
-- One row per user holds the folder picked in the Projects view, so concepts
-- can live outside Documents. A missing row means the default, the VanGogh
-- folder under Documents, so the default never needs a row of its own and
-- "use the default" is a delete.
--
-- The folder applies to every project underneath it. Concepts stay at
-- <root>/<Project>/<kind-folder>/<slug>.md and the files remain the truth:
-- this table stores the location, never the concepts.

CREATE TABLE create_root (
  user_id    INTEGER PRIMARY KEY,
  root       TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);
