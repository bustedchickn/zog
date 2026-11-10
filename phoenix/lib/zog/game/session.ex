defmodule Zog.Game.Session do
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "sessions" do
    field :status, :string, default: "paused"
    field :number, :integer, default: 1
    belongs_to :campaign, Zog.Game.Campaign, type: :string
    timestamps(type: :utc_datetime_usec)
  end
end
