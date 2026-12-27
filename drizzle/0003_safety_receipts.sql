-- A disclosure outlives a chat view. All authenticated tabs use the same guard.
ALTER TABLE users ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN session_allergens TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(session_allergens));
ALTER TABLE users ADD COLUMN safety_hold INTEGER NOT NULL DEFAULT 0 CHECK(safety_hold IN (0,1));

-- Retain original success responses for the owner's lifetime. The per-attempt
-- marker ties a cart write to its winning reservation within a single batch.
CREATE TABLE cart_receipts (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  receipt TEXT NOT NULL CHECK(json_valid(receipt)),
  attempt TEXT NOT NULL,
  PRIMARY KEY(owner, action, request_id)
) STRICT;
