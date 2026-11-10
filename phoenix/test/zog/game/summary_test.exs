defmodule Zog.Game.SummaryTest do
  use ExUnit.Case, async: true
  alias Zog.Game.{Demo, Rules, Summary}

  defp summarize(tool, random \\ & &1) do
    world = %{campaign: Demo.campaign(), characters: Demo.characters()}
    {:ok, next, result} = Rules.apply(world, tool, random)
    Summary.describe(tool, result, next)
  end

  test "attack summaries distinguish critical hits and misses with committed HP" do
    tool = %{
      "type" => "attack",
      "attacker_id" => "rowan",
      "target_id" => "rat",
      "mode" => "normal"
    }

    critical = summarize(tool)
    assert critical =~ "critical hit"
    assert critical =~ "[8, 8] +3 = 19"
    assert critical =~ "Giant rat: 0 HP"
    miss = summarize(tool, fn _ -> 1 end)
    assert miss =~ "miss"
    assert miss =~ "Giant rat: 7 HP"
    refute miss =~ "Damage:"
  end

  test "checks and saves show dice, DC, and success without assuming natural 20 succeeds" do
    tool = %{
      "type" => "check",
      "character_id" => "rowan",
      "ability" => "wis",
      "dc" => 12,
      "mode" => "advantage"
    }

    assert summarize(tool) =~
             "Rowan WIS check (advantage; dice 20, 20, kept 20): 21 vs DC 12 — success"

    assert summarize(%{tool | "type" => "save", "dc" => 30}) =~ "21 vs DC 30 — failure"
  end

  test "other tools show readable results including clamped negative damage" do
    assert summarize(%{"type" => "roll", "expression" => "2d6+3", "reason" => "Search"}) =~
             "Search: 2d6+3 [6, 6] +3 = 15"

    assert summarize(%{
             "type" => "damage",
             "character_id" => "rat",
             "expression" => "1d4-9",
             "reason" => "Trap"
           }) =~ "Giant rat takes 0 damage (Trap; 1d4-9 [4] -9 = -5). 7 HP remaining"

    assert summarize(%{"type" => "initiative", "character_ids" => ["rowan", "pip"]}) ==
             "Initiative: Pip 23, Rowan 21."

    assert summarize(%{"type" => "travel", "location_id" => "tower"}) ==
             "Traveled to Blackwater Watchtower."

    assert summarize(%{"type" => "remember", "fact" => "A promise"}) == "Remembered: A promise"
  end
end
