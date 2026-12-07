CREATE TABLE shipsite_contact_messages(id TEXT PRIMARY KEY,path TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX contact_time ON shipsite_contact_messages(created_at);
CREATE TABLE contact_hits(source TEXT NOT NULL,t INTEGER NOT NULL);
CREATE INDEX contact_hits_time ON contact_hits(source,t);
