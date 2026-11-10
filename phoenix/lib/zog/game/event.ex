defmodule Zog.Game.Event do
  use Ecto.Schema

  schema "events" do
    field :tool, :map
    field :result, :map
    belongs_to :session, Zog.Game.Session, type: :binary_id
    timestamps(type: :utc_datetime_usec, updated_at: false)
  end
end
