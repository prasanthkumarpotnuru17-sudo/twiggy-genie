CREATE TABLE chat_requests (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY(owner, request_id)
) STRICT;
