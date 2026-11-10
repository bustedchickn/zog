defmodule Zog.Game.Tool do
  @moduledoc "Strict, bounded inputs shared by operator and provider operations."
  @specs %{
    "roll" => ~w(type expression reason),
    "check" => ~w(type character_id ability dc mode),
    "save" => ~w(type character_id ability dc mode),
    "initiative" => ~w(type character_ids),
    "attack" => ~w(type attacker_id target_id mode),
    "damage" => ~w(type character_id expression reason),
    "remember" => ~w(type fact),
    "travel" => ~w(type location_id)
  }

  def validate(tool) when is_map(tool) do
    fields = Map.get(@specs, tool["type"])

    if fields && Enum.sort(Map.keys(tool)) == Enum.sort(fields) &&
         Enum.all?(tool, fn {key, value} -> valid?(key, value) end) do
      :ok
    else
      {:error, "Invalid or unsupported tool input."}
    end
  end

  def validate(_), do: {:error, "Tool must be an object."}

  def decision(%{"text" => text, "tools" => tools} = decision)
      when is_binary(text) and is_list(tools) do
    if map_size(decision) == 2 && String.length(text) <= 2000 && length(tools) <= 5 &&
         Enum.all?(tools, &(validate(&1) == :ok)) do
      {:ok, decision}
    else
      {:error, "Invalid provider decision."}
    end
  end

  def decision(_), do: {:error, "Invalid provider decision."}

  defp valid?("type", value), do: is_map_key(@specs, value)
  defp valid?("mode", value), do: value in ~w(normal advantage disadvantage)
  defp valid?("ability", value), do: value in ~w(str dex con int wis cha)
  defp valid?("dc", value), do: is_integer(value) && value in 1..30

  defp valid?("character_ids", value) when is_list(value) do
    length(value) in 1..20 && Enum.all?(value, &text?(&1, 80)) && Enum.uniq(value) == value
  end

  defp valid?("character_ids", _), do: false
  defp valid?("expression", value), do: text?(value, 30)
  defp valid?("reason", value), do: text?(value, 200)
  defp valid?("fact", value), do: text?(value, 500)
  defp valid?(_, value), do: text?(value, 80)

  def text?(value, max),
    do: is_binary(value) && String.trim(value) != "" && String.length(value) <= max
end
