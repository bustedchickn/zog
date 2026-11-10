defmodule Zog.Repo.Migrations.AddSessionSelection do
  use Ecto.Migration

  def change do
    drop unique_index(:sessions, [:campaign_id])

    alter table(:sessions) do
      add :number, :integer, null: false, default: 1
    end

    create unique_index(:sessions, [:campaign_id, :number])

    create table(:active_sessions, primary_key: false) do
      add :campaign_id, references(:campaigns, type: :string), primary_key: true
      add :session_id, references(:sessions, type: :binary_id), null: false
    end

    execute "INSERT INTO active_sessions (campaign_id, session_id) SELECT campaign_id, id FROM sessions",
            "DELETE FROM active_sessions"
  end
end
