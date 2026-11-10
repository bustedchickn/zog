defmodule Zog.Game.ActiveSession do
  use Ecto.Schema

  @primary_key {:campaign_id, :string, autogenerate: false}
  schema "active_sessions" do
    belongs_to :session, Zog.Game.Session, type: :binary_id
  end
end
