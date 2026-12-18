-- One row for each result, so the jury can check our numbers.
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  visitor TEXT NOT NULL,
  team INTEGER NOT NULL,
  items TEXT NOT NULL,
  result TEXT NOT NULL,
  was_right INTEGER,
  pictures INTEGER NOT NULL,
  average_answer_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE ai_calls (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL
) STRICT;
