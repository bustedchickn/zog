defmodule Zog.Game.TranscriptTest do
  use Zog.DataCase, async: false
  alias Zog.Game

  setup do
    Game.recover!()
    {:ok, session} = Game.start()
    %{session: session}
  end

  test "exclusive cursors traverse all entries without duplicates or gaps", %{session: session} do
    for index <- 1..205, do: Game.log("player", "Alice", "Message #{index}")
    latest = Game.transcript_page(session.id)
    middle = Game.transcript_page(session.id, hd(latest.entries).id)
    oldest = Game.transcript_page(session.id, hd(middle.entries).id)
    assert latest.older? && middle.older?
    refute oldest.older?
    entries = oldest.entries ++ middle.entries ++ latest.entries
    assert length(latest.entries) == 100
    assert length(middle.entries) == 100

    assert Enum.map(entries, & &1.id) ==
             Repo.all(from e in Game.Entry, order_by: e.id, select: e.id)

    assert Game.transcript_page(Ecto.UUID.generate()).entries == []
  end

  test "readable rules and structured event survive recovery", %{session: session} do
    tool = %{
      "type" => "attack",
      "attacker_id" => "rowan",
      "target_id" => "rat",
      "mode" => "normal"
    }

    assert {:ok, result} = Game.execute(tool, &min(10, &1))
    Game.recover!()
    assert Game.current_session().id == session.id
    assert Game.current_session().status == "paused"
    entry = Repo.one!(from e in Game.Entry, where: e.kind == "rules")
    assert entry.text =~ "Rowan attacks"
    assert entry.text =~ "vs AC"
    assert entry.text =~ "0 HP"
    assert Repo.one!(Game.Event).result == result
    assert Repo.get!(Game.Character, "rat").hp == 0
  end
end
