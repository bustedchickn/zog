defmodule Zog.Game.Character do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: false}
  schema "characters" do
    field :name, :string
    field :kind, :string
    field :player_id, :string
    field :ac, :integer
    field :hp, :integer
    field :max_hp, :integer
    field :abilities, :map
    field :attack_bonus, :integer
    field :damage, :string
    field :initiative, :integer
    belongs_to :campaign, Zog.Game.Campaign, type: :string
  end
end
