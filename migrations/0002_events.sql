CREATE TABLE shipsite_events (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL,
  props TEXT NOT NULL, occurred_at TEXT NOT NULL, sid TEXT NOT NULL DEFAULT ''
);
CREATE INDEX shipsite_events_time ON shipsite_events(occurred_at);
CREATE TABLE event_limits (bucket TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits INTEGER NOT NULL);
CREATE INDEX event_limits_expiry ON event_limits(expires);
