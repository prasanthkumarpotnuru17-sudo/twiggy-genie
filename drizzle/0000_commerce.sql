CREATE TABLE users (
 id TEXT PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, created INTEGER NOT NULL,
 profile TEXT NOT NULL CHECK(json_valid(profile)),
 cart TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(cart)),
 revision INTEGER NOT NULL DEFAULT 0, confirmation TEXT, conversation TEXT, version INTEGER NOT NULL DEFAULT 0
) STRICT;
--> statement-breakpoint
CREATE TABLE sessions (
 digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
) STRICT;
--> statement-breakpoint
CREATE INDEX session_by_owner ON sessions(owner);
--> statement-breakpoint
CREATE TABLE orders (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), cancelled INTEGER NOT NULL DEFAULT 0
) STRICT;
--> statement-breakpoint
CREATE INDEX orders_by_owner ON orders(owner,created DESC);
--> statement-breakpoint
CREATE TABLE attempts (
 bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
) STRICT;
