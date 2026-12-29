-- Only hints explicitly edited in Reading belong to the library.
CREATE TABLE IF NOT EXISTS exercise_hints (
    resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    fingerprint TEXT NOT NULL,
    levels TEXT NOT NULL CHECK (json_valid(levels))
);
