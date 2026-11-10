defmodule Zog.Game.Rules do
  @moduledoc "Pure rules. Randomness is injectable; model-supplied totals are rejected."
  alias Zog.Game.Tool

  def secure_random(sides) do
    # Rejection sampling avoids modulo bias.
    <<value::unsigned-32>> = :crypto.strong_rand_bytes(4)
    limit = div(4_294_967_296, sides) * sides
    if value < limit, do: rem(value, sides) + 1, else: secure_random(sides)
  end

  def roll(expression, random \\ &secure_random/1, critical \\ false) do
    case Regex.run(~r/^(\d{1,2})d(\d{1,4})([+-]\d{1,3})?$/i, String.trim(expression),
           capture: :all_but_first
         ) do
      [count, sides | rest] ->
        count = String.to_integer(count) * if(critical, do: 2, else: 1)
        sides = String.to_integer(sides)

        modifier =
          case rest do
            [value] when value != "" -> String.to_integer(value)
            _ -> 0
          end

        if count not in 1..40 || sides not in 2..1000,
          do: fail("Dice limits: 1–40 dice; 2–1000 sides.")

        dice = Enum.map(1..count, fn _ -> random.(sides) end)

        if Enum.any?(dice, &(not is_integer(&1) || &1 < 1 || &1 > sides)),
          do: fail("Invalid random source.")

        %{
          "expression" => expression,
          "dice" => dice,
          "modifier" => modifier,
          "total" => Enum.sum(dice) + modifier
        }

      _ ->
        fail("Use NdS with an optional modifier, e.g. 2d6+3.")
    end
  end

  def apply(world, tool, random \\ &secure_random/1) do
    with :ok <- Tool.validate(tool) do
      {next, result} = execute(world, tool, random)
      {:ok, next, result}
    end
  rescue
    error in ArgumentError -> {:error, Exception.message(error)}
  end

  defp execute(world, %{"type" => "roll"} = tool, random),
    do: {world, roll(tool["expression"], random)}

  defp execute(world, %{"type" => type} = tool, random) when type in ["check", "save"] do
    actor = character!(world, tool["character_id"])
    result = d20(tool["mode"], random)
    modifier = actor.abilities[tool["ability"]]
    total = result["natural"] + modifier

    {world,
     Map.merge(result, %{
       "modifier" => modifier,
       "total" => total,
       "dc" => tool["dc"],
       "success" => total >= tool["dc"]
     })}
  end

  defp execute(world, %{"type" => "attack"} = tool, random) do
    attacker = character!(world, tool["attacker_id"])
    target = character!(world, tool["target_id"])

    if attacker.id == target.id || attacker.hp == 0 || target.hp == 0,
      do: fail("Attack requires distinct conscious combatants.")

    result = d20(tool["mode"], random)
    natural = result["natural"]
    total = natural + attacker.attack_bonus
    hit = natural == 20 || (natural != 1 && total >= target.ac)
    damage = if hit, do: roll(attacker.damage, random, natural == 20)
    hp = if damage, do: max(0, target.hp - max(0, damage["total"])), else: target.hp
    next = update_character(world, %{target | hp: hp})

    {next,
     Map.merge(result, %{
       "total" => total,
       "ac" => target.ac,
       "hit" => hit,
       "critical" => natural == 20,
       "damage" => damage,
       "hp" => hp
     })}
  end

  defp execute(world, %{"type" => "damage"} = tool, random) do
    target = character!(world, tool["character_id"])
    damage = roll(tool["expression"], random)
    hp = max(0, target.hp - max(0, damage["total"]))

    {update_character(world, %{target | hp: hp}),
     Map.merge(damage, %{"hp" => hp, "reason" => tool["reason"]})}
  end

  defp execute(world, %{"type" => "initiative", "character_ids" => ids}, random) do
    actors = Enum.map(ids, &character!(world, &1))

    order =
      Enum.map(actors, fn actor ->
        result = roll("1d20", random)

        Map.merge(result, %{"id" => actor.id, "total" => result["total"] + actor.abilities["dex"]})
      end)

    next =
      Enum.reduce(order, world, fn item, acc ->
        update_character(acc, %{character!(acc, item["id"]) | initiative: item["total"]})
      end)

    {next, %{"order" => Enum.sort_by(order, & &1["total"], :desc)}}
  end

  defp execute(world, %{"type" => "remember", "fact" => fact}, _) do
    campaign = Map.update!(world.campaign, "facts", &Enum.uniq(&1 ++ [fact]))
    {%{world | campaign: campaign}, %{"remembered" => fact}}
  end

  defp execute(world, %{"type" => "travel", "location_id" => id}, _) do
    location =
      Enum.find(world.campaign["locations"], &(&1["id"] == id)) || fail("Unknown location.")

    {%{world | campaign: Map.put(world.campaign, "location_id", id)},
     %{"location" => location["name"]}}
  end

  defp d20(mode, random) do
    dice =
      Enum.map(1..if(mode == "normal", do: 1, else: 2), fn _ -> roll("1d20", random)["total"] end)

    %{
      "dice" => dice,
      "natural" => if(mode == "disadvantage", do: Enum.min(dice), else: Enum.max(dice))
    }
  end

  defp character!(world, id),
    do: Enum.find(world.characters, &(&1.id == id)) || fail("Unknown character: #{id}")

  defp update_character(world, character),
    do: %{
      world
      | characters:
          Enum.map(world.characters, &if(&1.id == character.id, do: character, else: &1))
    }

  defp fail(message), do: raise(ArgumentError, message)
end
