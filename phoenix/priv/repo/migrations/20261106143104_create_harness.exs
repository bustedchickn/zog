defmodule Zog.Repo.Migrations.CreateHarness do
  use Ecto.Migration

  def change do
    create table(:campaigns, primary_key: false) do
      add :id, :string, primary_key: true
      add :data, :map, null: false
      timestamps(type: :utc_datetime_usec)
    end

    create table(:characters, primary_key: false) do
      add :id, :string, primary_key: true
      add :campaign_id, references(:campaigns, type: :string), null: false
      add :name, :string, null: false
      add :kind, :string, null: false
      add :player_id, :string
      add :ac, :integer, null: false
      add :hp, :integer, null: false
      add :max_hp, :integer, null: false
      add :abilities, :map, null: false
      add :attack_bonus, :integer, null: false
      add :damage, :string, null: false
      add :initiative, :integer
    end

    create unique_index(:characters, [:campaign_id, :player_id], where: "player_id IS NOT NULL")

    create table(:sessions, primary_key: false) do
      add :id, :binary_id, primary_key: true
      add :campaign_id, references(:campaigns, type: :string), null: false
      add :status, :string, null: false
      timestamps(type: :utc_datetime_usec)
    end

    # One resumable session per campaign until explicit session creation is implemented.
    create unique_index(:sessions, [:campaign_id])

    create table(:entries) do
      add :session_id, references(:sessions, type: :binary_id), null: false
      add :kind, :string, null: false
      add :speaker, :string, null: false
      add :player_id, :string
      add :text, :text, null: false
      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create index(:entries, [:session_id, :id])

    create table(:events) do
      add :session_id, references(:sessions, type: :binary_id), null: false
      add :tool, :map, null: false
      add :result, :map, null: false
      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create index(:events, [:session_id, :id])
  end
end
