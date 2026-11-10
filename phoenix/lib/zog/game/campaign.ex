defmodule Zog.Game.Campaign do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: false}
  schema "campaigns" do
    field :data, :map
    timestamps(type: :utc_datetime_usec)
  end
end
