export interface Migration {
  id: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'init',
    sql: `
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        format TEXT NOT NULL,
        target_duration_sec INTEGER NOT NULL,
        input_json TEXT NOT NULL,
        preset_id TEXT,
        visual_mode TEXT,
        make_reel INTEGER NOT NULL DEFAULT 0,
        reel_target_sec INTEGER,
        state TEXT NOT NULL,
        state_changed_at TEXT NOT NULL,
        error TEXT,
        error_state TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        current_video_version INTEGER NOT NULL DEFAULT 0,
        current_reel_version INTEGER,
        token_usage INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX jobs_state_created_idx ON jobs (state, created_at);

      CREATE TABLE job_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        type TEXT NOT NULL,
        message TEXT NOT NULL
      );
      CREATE INDEX job_events_job_idx ON job_events (job_id, id);

      CREATE TABLE versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        number INTEGER NOT NULL,
        payload_json TEXT,
        payload_path TEXT,
        created_by TEXT NOT NULL,
        feedback TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (job_id, kind, target, number)
      );

      CREATE TABLE assets (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        path TEXT NOT NULL,
        meta_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX assets_job_kind_idx ON assets (job_id, kind);

      CREATE TABLE feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        target TEXT NOT NULL,
        version_before INTEGER,
        text TEXT NOT NULL,
        action TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX feedback_job_target_idx ON feedback (job_id, target, id);

      CREATE TABLE presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        settings_json TEXT NOT NULL,
        sample_ids_json TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE samples (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        file_path TEXT,
        source_url TEXT,
        analysis_json TEXT,
        transcript TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE uploads (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        status TEXT NOT NULL,
        result_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        task TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        units REAL NOT NULL,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    id: 2,
    name: 'selected_video_version',
    sql: `ALTER TABLE jobs ADD COLUMN selected_video_version INTEGER;`,
  },
];
