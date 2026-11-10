defmodule Zog.Repo do
  use Ecto.Repo,
    otp_app: :zog,
    adapter: Ecto.Adapters.SQLite3
end
