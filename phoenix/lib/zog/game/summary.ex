defmodule Zog.Game.Summary do
  @moduledoc "Readable descriptions of committed mechanics; structured results stay in events."

  def describe(%{"type" => "roll"} = tool, result, _world),
    do: "#{tool["reason"]}: #{dice(result)}."

  def describe(%{"type" => type} = tool, result, world) when type in ["check", "save"] do
    "#{name(world, tool["character_id"])} #{String.upcase(tool["ability"])} #{type} " <>
      "(#{tool["mode"]}; dice #{Enum.join(result["dice"], ", ")}, kept #{result["natural"]}): " <>
      "#{result["total"]} vs DC #{result["dc"]} — #{if result["success"], do: "success", else: "failure"}."
  end

  def describe(%{"type" => "attack"} = tool, result, world) do
    outcome =
      cond do
        result["critical"] -> "critical hit"
        result["hit"] -> "hit"
        true -> "miss"
      end

    damage = if result["hit"], do: " Damage: #{dice(result["damage"])}.", else: ""

    "#{name(world, tool["attacker_id"])} attacks #{name(world, tool["target_id"])} " <>
      "(#{tool["mode"]}; dice #{Enum.join(result["dice"], ", ")}, kept #{result["natural"]}): " <>
      "#{result["total"]} vs AC #{result["ac"]} — #{outcome}.#{damage} " <>
      "#{name(world, tool["target_id"])}: #{result["hp"]} HP."
  end

  def describe(%{"type" => "damage"} = tool, result, world),
    do:
      "#{name(world, tool["character_id"])} takes #{max(0, result["total"])} damage (#{tool["reason"]}; #{dice(result)}). #{result["hp"]} HP remaining."

  def describe(%{"type" => "initiative"}, result, world),
    do:
      "Initiative: " <>
        Enum.map_join(result["order"], ", ", &"#{name(world, &1["id"])} #{&1["total"]}") <> "."

  def describe(%{"type" => "travel"}, result, _world), do: "Traveled to #{result["location"]}."
  def describe(%{"type" => "remember"}, result, _world), do: "Remembered: #{result["remembered"]}"

  defp name(world, id), do: Enum.find(world.characters, &(&1.id == id)).name

  defp dice(result),
    do:
      "#{result["expression"]} [#{Enum.join(result["dice"], ", ")}] #{signed(result["modifier"])} = #{result["total"]}"

  defp signed(value) when value >= 0, do: "+#{value}"
  defp signed(value), do: to_string(value)
end
