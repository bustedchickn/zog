defmodule Zog.Game.RulesTest do
  use ExUnit.Case, async: true
  alias Zog.Game.{Demo, Rules, Tool}

  defp world, do: %{campaign: Demo.campaign(), characters: Demo.characters()}
  defp actor(world, id), do: Enum.find(world.characters, &(&1.id == id))

  test "dice bounds and random-source bounds include critical doubling" do
    assert %{"dice" => [6, 6], "modifier" => 3, "total" => 15} = Rules.roll("2d6+3", & &1)

    for expression <- ["0d6", "41d6", "1d1", "1d1001", "1d6+1000", "1d6 trailing"] do
      assert_raise ArgumentError, fn -> Rules.roll(expression) end
    end

    assert_raise ArgumentError, fn -> Rules.roll("21d6", & &1, true) end
    assert_raise ArgumentError, fn -> Rules.roll("1d6", fn _ -> 0 end) end
  end

  test "critical attack doubles dice, adds modifier once, and floors HP" do
    tool = %{
      "type" => "attack",
      "attacker_id" => "rowan",
      "target_id" => "rat",
      "mode" => "normal"
    }

    assert {:ok, next, result} = Rules.apply(world(), tool, & &1)
    assert result["critical"] && result["hit"]
    assert result["damage"]["dice"] == [8, 8]
    assert result["damage"]["total"] == 19
    assert actor(next, "rat").hp == 0
    assert actor(world(), "rat").hp == 7
  end

  test "natural one misses despite attack bonus" do
    tool = %{
      "type" => "attack",
      "attacker_id" => "rowan",
      "target_id" => "rat",
      "mode" => "normal"
    }

    boosted =
      Map.update!(world(), :characters, &Enum.map(&1, fn c -> %{c | attack_bonus: 100} end))

    assert {:ok, next, %{"hit" => false, "damage" => nil}} =
             Rules.apply(boosted, tool, fn _ -> 1 end)

    assert actor(next, "rat").hp == 7
  end

  test "advantage and disadvantage select from both d20s" do
    for {mode, natural} <- [{"advantage", 18}, {"disadvantage", 3}] do
      random = fn _ ->
        index = Process.get(:roll_index, 0)
        Process.put(:roll_index, index + 1)
        Enum.at([3, 18], index)
      end

      Process.put(:roll_index, 0)

      tool = %{
        "type" => "check",
        "character_id" => "rowan",
        "ability" => "wis",
        "dc" => 12,
        "mode" => mode
      }

      assert {:ok, _, result} = Rules.apply(world(), tool, random)
      assert result["natural"] == natural
      assert result["dice"] == [3, 18]
      assert result["total"] == natural + 1
    end
  end

  test "natural 20 does not automatically pass a save" do
    tool = %{
      "type" => "save",
      "character_id" => "rowan",
      "ability" => "wis",
      "dc" => 30,
      "mode" => "normal"
    }

    assert {:ok, _, %{"success" => false, "total" => 21}} = Rules.apply(world(), tool, & &1)
  end

  test "negative damage cannot heal" do
    tool = %{
      "type" => "damage",
      "character_id" => "rat",
      "expression" => "1d4-9",
      "reason" => "test"
    }

    assert {:ok, next, _} = Rules.apply(world(), tool, fn _ -> 1 end)
    assert actor(next, "rat").hp == 7
  end

  test "initiative ties preserve supplied order and reject duplicates" do
    characters = Enum.map(world().characters, &%{&1 | abilities: Map.put(&1.abilities, "dex", 0)})
    tool = %{"type" => "initiative", "character_ids" => ["pip", "rowan", "rat"]}

    assert {:ok, next, %{"order" => order}} =
             Rules.apply(%{world() | characters: characters}, tool, fn _ -> 10 end)

    assert Enum.map(order, & &1["id"]) == ["pip", "rowan", "rat"]
    assert Enum.all?(next.characters, &(&1.initiative == 10))
    assert {:error, _} = Rules.apply(world(), %{tool | "character_ids" => ["pip", "pip"]})
  end

  test "rejects forged outcomes, invalid DCs, unknown actors, and unsupported audio" do
    tool = %{
      "type" => "check",
      "character_id" => "rowan",
      "ability" => "wis",
      "dc" => 12,
      "mode" => "normal"
    }

    for bad <- [
          Map.put(tool, "total", 99),
          %{tool | "dc" => 31},
          %{tool | "character_id" => "missing"},
          %{"type" => "audio"},
          nil
        ] do
      assert {:error, _} = Rules.apply(world(), bad)
    end

    assert {:error, _} = Tool.decision(%{"text" => "hello", "tools" => [], "extra" => true})
  end
end
