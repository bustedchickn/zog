defmodule Zog.Game.Entry do
  use Ecto.Schema

  schema "entries" do
    field :kind, :string
    field :speaker, :string
    field :player_id, :string
    field :text, :string
    belongs_to :session, Zog.Game.Session, type: :binary_id
    timestamps(type: :utc_datetime_usec, updated_at: false)
  end
end
