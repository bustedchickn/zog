defmodule Zog.Game.SessionMigrationTest do
  use ExUnit.Case, async: false
  alias Ecto.Adapters.SQL
  alias Zog.MigrationRepo

  @tag :tmp_dir
  test "migration preserves the existing selected session and its history", %{tmp_dir: dir} do
    start_supervised!({MigrationRepo, database: Path.join(dir, "legacy.db"), pool_size: 1})
    path = Application.app_dir(:zog, "priv/repo/migrations")
    Ecto.Migrator.run(MigrationRepo, path, :up, to: 20_261_106_143_104, log: false)
    id = Ecto.UUID.generate()

    SQL.query!(
      MigrationRepo,
      "INSERT INTO campaigns (id, data, inserted_at, updated_at) VALUES ('lantern', '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
    )

    SQL.query!(
      MigrationRepo,
      "INSERT INTO sessions (id, campaign_id, status, inserted_at, updated_at) VALUES (?, 'lantern', 'running', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
      [id]
    )

    SQL.query!(
      MigrationRepo,
      "INSERT INTO entries (session_id, kind, speaker, text, inserted_at) VALUES (?, 'player', 'Alice', 'Existing history', CURRENT_TIMESTAMP)",
      [id]
    )

    SQL.query!(
      MigrationRepo,
      "INSERT INTO events (session_id, tool, result, inserted_at) VALUES (?, '{}', '{}', CURRENT_TIMESTAMP)",
      [id]
    )

    Ecto.Migrator.run(MigrationRepo, path, :up, all: true, log: false)

    assert %{rows: [[^id, 1, "running"]]} =
             SQL.query!(
               MigrationRepo,
               "SELECT s.id, s.number, s.status FROM sessions s JOIN active_sessions a ON a.session_id = s.id WHERE a.campaign_id = 'lantern'"
             )

    assert %{rows: [[^id, "Existing history"]]} =
             SQL.query!(MigrationRepo, "SELECT session_id, text FROM entries")

    assert %{rows: [[^id]]} = SQL.query!(MigrationRepo, "SELECT session_id FROM events")

    assert %{rows: [[0]]} =
             SQL.query!(MigrationRepo, "SELECT COUNT(*) FROM pragma_foreign_key_check")
  end
end
