-- A draft's head is its highest committed revision. Restores append a new row.
CREATE TABLE IF NOT EXISTS creator_revisions (
    draft_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    title TEXT NOT NULL,
    saved_at INTEGER NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    PRIMARY KEY (draft_id, revision)
);

CREATE INDEX IF NOT EXISTS creator_recent ON creator_revisions(saved_at DESC);

-- A deleted resource must not cascade into a draft or its recovery copy.
CREATE TABLE IF NOT EXISTS creator_snapshots (
    hash TEXT PRIMARY KEY NOT NULL,
    content TEXT NOT NULL
);
