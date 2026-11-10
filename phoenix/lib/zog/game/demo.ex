defmodule Zog.Game.Demo do
  @moduledoc "The offline adventure shared with the TypeScript reference harness."

  def campaign do
    %{
      "name" => "The Bell Beneath Blackwater",
      "location_id" => "tavern",
      "tone" => "Mysterious but welcoming fantasy.",
      "facts" => [
        "The party began at the Lantern & Lark tavern.",
        "A bell rings beneath the abandoned Blackwater watchtower at midnight."
      ],
      "locations" => [
        %{"id" => "tavern", "name" => "Lantern & Lark"},
        %{"id" => "tower", "name" => "Blackwater Watchtower"}
      ],
      "npcs" => [
        %{
          "id" => "mara",
          "name" => "Mara Reed",
          "personality" => "A dry-witted innkeeper who counts cups whenever nervous."
        }
      ],
      "quests" => [
        %{
          "id" => "bell",
          "description" => "Discover who rings the submerged bell and make the watchtower safe.",
          "status" => "open"
        }
      ]
    }
  end

  def characters do
    [
      character("rowan", "Rowan", "pc", 16, 12, [3, 1, 2, 0, 1, -1], 5, "1d8+3"),
      character("pip", "Pip", "pc", 14, 9, [-1, 3, 1, 1, 2, 0], 5, "1d6+3"),
      character("rat", "Giant rat", "npc", 12, 7, [-2, 2, 0, -4, 0, -3], 4, "1d4+2")
    ]
  end

  defp character(id, name, kind, ac, hp, modifiers, bonus, damage) do
    %Zog.Game.Character{
      id: id,
      name: name,
      kind: kind,
      campaign_id: "lantern",
      ac: ac,
      hp: hp,
      max_hp: hp,
      abilities: Map.new(Enum.zip(~w(str dex con int wis cha), modifiers)),
      attack_bonus: bonus,
      damage: damage
    }
  end
end
