CREATE TABLE IF NOT EXISTS exercise_mistakes (
    resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    fingerprint TEXT NOT NULL,
    entries TEXT NOT NULL CHECK (json_valid(entries))
);
