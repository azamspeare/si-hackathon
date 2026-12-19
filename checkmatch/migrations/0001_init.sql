-- One row for each payment, so the jury can check our numbers.
CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  team INTEGER NOT NULL,
  products TEXT NOT NULL,
  total_sum INTEGER NOT NULL,
  result TEXT NOT NULL,
  money_saved INTEGER NOT NULL,
  answer_to_warning TEXT
) STRICT;

-- The test mode: one row each time a person says if the count was right.
CREATE TABLE counts (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  place TEXT NOT NULL,
  counted INTEGER NOT NULL,
  was_right INTEGER NOT NULL
) STRICT;

CREATE TABLE ai_calls (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL
) STRICT;
