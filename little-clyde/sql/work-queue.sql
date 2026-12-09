BEGIN;
-- Run in the dedicated little_clyde database, as its schema owner.
CREATE TABLE IF NOT EXISTS work_queue_projects (
    project text PRIMARY KEY CHECK (project IN ('farfield', 'heptagram')),
    guild_id text NOT NULL CHECK (guild_id ~ '^[1-9][0-9]{16,21}$'),
    channel_id text NOT NULL UNIQUE CHECK (channel_id ~ '^[1-9][0-9]{16,21}$'),
    last_sequence integer NOT NULL DEFAULT 0 CHECK (last_sequence >= 0)
);

CREATE TABLE IF NOT EXISTS work_queue_items (
    project text NOT NULL REFERENCES work_queue_projects(project),
    sequence integer NOT NULL CHECK (sequence > 0),
    message_id text NOT NULL CHECK (message_id ~ '^[1-9][0-9]{16,21}$'),
    author_id text NOT NULL CHECK (author_id ~ '^[1-9][0-9]{16,21}$'),
    author_name text NOT NULL,
    posted_at timestamptz NOT NULL,
    text text NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','complete','wont_do')),
    status_updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project, message_id),
    UNIQUE (project, sequence)
);
CREATE INDEX IF NOT EXISTS work_queue_items_status_idx ON work_queue_items(project, status, sequence);

CREATE TABLE IF NOT EXISTS work_queue_release_notices (
    project text NOT NULL REFERENCES work_queue_projects(project) CHECK (project = 'farfield'),
    commit_sha text NOT NULL CHECK (commit_sha ~ '^[0-9a-f]{40}$'),
    status text NOT NULL CHECK (status IN ('pending','sent')),
    message_id text CHECK (message_id ~ '^[1-9][0-9]{16,21}$'),
    PRIMARY KEY (project, commit_sha),
    CHECK ((status = 'sent') = (message_id IS NOT NULL))
);
COMMIT;
