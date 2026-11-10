defmodule Zog.Providers.DM do
  @moduledoc "Provider calls return a bounded decision and never mutate gameplay."
  @callback decide(map()) :: map()
end
