defmodule Zog.Providers.MockDM do
  @behaviour Zog.Providers.DM

  @impl true
  def decide(%{results: results}) when is_list(results) do
    %{
      "text" => "The engine reports: #{Jason.encode!(results)}. What do you do next?",
      "tools" => []
    }
  end

  def decide(%{world: world, player_id: player_id, text: text}) do
    actor = Enum.find(world.characters, &(&1.player_id == player_id))

    cond do
      Regex.match?(~r/\b(follow|enter|go|travel|head|walk)\b/i, text) &&
          Regex.match?(~r/\b(tower|map|blackwater)\b/i, text) ->
        decision("", [%{"type" => "travel", "location_id" => "tower"}])

      Regex.match?(~r/\b(attack|strike|hit)\b/i, text) ->
        if actor,
          do:
            decision("", [
              %{
                "type" => "attack",
                "attacker_id" => actor.id,
                "target_id" => "rat",
                "mode" => "normal"
              }
            ]),
          else: decision("Assign your character before attacking.")

      Regex.match?(~r/\b(roll|check)\b/i, text) ->
        if actor,
          do:
            decision("", [
              %{
                "type" => "check",
                "character_id" => actor.id,
                "ability" => "wis",
                "dc" => 12,
                "mode" => "normal"
              }
            ]),
          else: decision("Assign your character before making a check.")

      Regex.match?(~r/\bremember\b/i, text) ->
        fact = Regex.replace(~r/^.*?remember\s*/i, text, "") |> String.trim()
        decision("", [%{"type" => "remember", "fact" => fact}])

      Regex.match?(~r/\b(tower|blackwater|bell)\b/i, text) ->
        decision(
          "Mara stops counting cups. Blackwater tower. Midnight. That bell has no business ringing underwater. Do you follow her map?"
        )

      true ->
        location =
          Enum.find(world.campaign["locations"], &(&1["id"] == world.campaign["location_id"]))

        decision(
          "You are at #{location["name"]}. Rain falls over Blackwater. What do you do next?"
        )
    end
  end

  defp decision(text, tools \\ []), do: %{"text" => text, "tools" => tools}
end
