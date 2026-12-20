CREATE TABLE IF NOT EXISTS memories (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  fact          TEXT NOT NULL,
  category      TEXT DEFAULT 'general',
  source_agent  TEXT NOT NULL,
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  -- extras used by the backend (safe to keep; they power the D1 cosine fallback):
  embedding     TEXT,                        -- JSON array of 768 floats
  updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memories_user ON memories (user_id, created_at DESC);
