defmodule Zog.HarnessTest do
  use Zog.DataCase, async: false
  alias Zog.{Game, Harness}
  alias Zog.Game.{Character, Entry, Event}

  defp boot(opts \\ []) do
    Phoenix.PubSub.subscribe(Zog.PubSub, "harness")
    start_supervised!({Harness, Keyword.merge([name: nil, random: &min(10, &1)], opts)})
  end

  defp await_idle(server) do
    if Harness.snapshot(server).busy do
      assert_receive :changed, 2000
      await_idle(server)
    end
  end

  defp controlled_provider(owner) do
    fn context ->
      send(owner, {:provider_call, self(), context})

      receive do
        {:decision, decision} -> decision
      end
    end
  end

  defp attack,
    do: %{"type" => "attack", "attacker_id" => "rowan", "target_id" => "rat", "mode" => "normal"}

  test "restart pauses the same session and preserves HP, assignments, and history" do
    server = boot()
    assert {:ok, _} = Harness.command(:start, server)
    assert {:ok, _} = Harness.assign("alice", "rowan", server)
    assert {:ok, _} = Harness.execute(attack(), server)
    before = Harness.snapshot(server)
    assert Repo.get!(Character, "rat").hp == 0
    stop_supervised!(Harness)
    restarted = boot()
    after_restart = Harness.snapshot(restarted)
    assert after_restart.status == "paused"
    assert after_restart.session.id == before.session.id
    assert Repo.get!(Character, "rowan").player_id == "alice"
    assert Repo.get!(Character, "rat").hp == 0
    assert length(after_restart.events) == 1
    assert {:ok, _} = Harness.command(:start, restarted)
    assert Harness.snapshot(restarted).session.id == before.session.id
  end

  test "two identities keep attribution and chatter does not invoke DM" do
    server = boot(provider: controlled_provider(self()))
    assert {:error, _} = Harness.input("alice", "Alice", "Zog, hello", server)
    Harness.command(:start, server)
    Harness.assign("alice", "rowan", server)
    Harness.assign("bob", "pip", server)
    assert :ok = Harness.input("alice", "Alice", "We should make a plan.", server)
    assert :ok = Harness.input("bob", "Bob", "I agree.", server)
    refute Harness.snapshot(server).busy
    refute_receive {:provider_call, _, _}
    entries = Enum.filter(Harness.snapshot(server).entries, &(&1.kind == "player"))
    assert Enum.map(entries, & &1.player_id) == ["alice", "bob"]
    assert {:error, _} = Harness.assign("bob", "rowan", server)
    assert Repo.get!(Character, "pip").player_id == "bob"
  end

  test "directed mock turn commits mechanics before narration" do
    server = boot()
    Harness.command(:start, server)
    Harness.assign("alice", "rowan", server)
    Harness.input("alice", "Alice", "Zog, attack the rat.", server)
    await_idle(server)
    state = Harness.snapshot(server)
    assert length(state.events) == 1
    assert Repo.get!(Character, "rat").hp == 0
    assert Enum.map(state.entries, & &1.kind) == ["system", "player", "rules", "dm"]
    assert List.last(state.entries).text =~ "\"hp\":0"
  end

  test "invalid input cannot change HP or append successful events" do
    server = boot()
    Harness.command(:start, server)
    assert {:error, _} = Harness.execute(Map.put(attack(), "hp", 0), server)
    assert {:error, _} = Harness.execute(%{attack() | "target_id" => "missing"}, server)
    assert Repo.get!(Character, "rat").hp == 7
    assert Repo.aggregate(Event, :count) == 0
  end

  test "event persistence failure rolls back character changes and rules transcript" do
    _server = boot()
    Game.start()

    Ecto.Adapters.SQL.query!(Repo, """
    CREATE TRIGGER reject_event BEFORE INSERT ON events
    BEGIN SELECT RAISE(ABORT, 'event persistence failed'); END
    """)

    assert_raise Exqlite.Error, fn -> Game.execute(attack(), & &1) end
    assert Repo.get!(Character, "rat").hp == 7
    assert Repo.aggregate(Event, :count) == 0
    assert Repo.aggregate(from(e in Entry, where: e.kind == "rules"), :count) == 0
  end

  test "pause kills pending work and discards a late tool decision" do
    server = boot(provider: controlled_provider(self()))
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, wait", server)
    assert_receive {:provider_call, task, _}, 2000
    old_ref = :sys.get_state(server).active.task.ref
    monitor = Process.monitor(task)
    assert {:ok, _} = Harness.command(:pause, server)
    assert_receive {:DOWN, ^monitor, :process, ^task, :killed}
    send(server, {old_ref, {:ok, %{"text" => "stale", "tools" => [attack()]}}})
    state = Harness.snapshot(server)
    assert state.status == "paused"
    refute state.busy
    assert state.events == []
    refute Enum.any?(state.entries, &(&1.text == "stale"))
  end

  test "interrupt after mechanics keeps committed HP and drops unfinished narration and queue" do
    server = boot(provider: controlled_provider(self()))
    Harness.command(:start, server)
    Harness.assign("alice", "rowan", server)
    Harness.input("alice", "Alice", "Zog, attack", server)
    assert_receive {:provider_call, first, _}, 2000

    send(
      first,
      {:decision, %{"text" => "never narrate this pre-tool text", "tools" => [attack()]}}
    )

    assert_receive {:provider_call, narrator, %{results: results}}, 2000
    assert [%{"result" => %{"hp" => 0}}] = results
    Harness.input("alice", "Alice", "Zog, queued", server)
    assert Harness.snapshot(server).queued == 1
    monitor = Process.monitor(narrator)
    Harness.interrupt(server)
    assert_receive {:DOWN, ^monitor, :process, ^narrator, :killed}
    state = Harness.snapshot(server)
    assert state.status == "running" && state.queued == 0
    assert Repo.get!(Character, "rat").hp == 0
    assert length(state.events) == 1
    refute Enum.any?(state.entries, &(&1.kind == "dm"))
  end

  test "provider timeout releases the turn and is visible" do
    server = boot(provider: controlled_provider(self()), timeout: 100)
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, wait", server)
    assert_receive {:provider_call, task, _}, 2000
    ref = Process.monitor(task)
    assert_receive {:DOWN, ^ref, :process, ^task, :killed}, 2000
    await_idle(server)
    assert Enum.any?(Harness.snapshot(server).entries, &String.contains?(&1.text, "timed out"))
  end

  test "model cannot act as another player's character or call tools on results pass" do
    server = boot(provider: controlled_provider(self()))
    Harness.command(:start, server)
    Harness.assign("bob", "rowan", server)
    Harness.input("alice", "Alice", "Zog, attack", server)
    assert_receive {:provider_call, first, _}, 2000
    send(first, {:decision, %{"text" => "", "tools" => [attack()]}})
    assert_receive {:provider_call, second, %{results: [%{"error" => reason}]}}, 2000
    assert reason =~ "not assigned"
    send(second, {:decision, %{"text" => "forged", "tools" => [attack()]}})
    await_idle(server)
    assert Harness.snapshot(server).events == []
    assert Enum.any?(Harness.snapshot(server).entries, &String.contains?(&1.text, "extra tools"))
  end

  test "travel and journal facts persist; duplicate memories do not duplicate facts" do
    server = boot()
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, follow the map to the tower.", server)
    await_idle(server)
    assert Harness.snapshot(server).campaign["location_id"] == "tower"
    tool = %{"type" => "remember", "fact" => "We promised Mara to return."}
    Harness.execute(tool, server)
    Harness.execute(tool, server)
    assert Enum.count(Harness.snapshot(server).campaign["facts"], &(&1 == tool["fact"])) == 1
  end

  test "pending queue is bounded and pause discards all pending turns" do
    server = boot(provider: controlled_provider(self()))
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, first", server)
    assert_receive {:provider_call, _, _}, 2000

    for index <- 1..16 do
      assert :ok = Harness.input("alice", "Alice", "Zog, queued #{index}", server)
    end

    assert {:error, "Turn queue is full." <> _} =
             Harness.input("alice", "Alice", "Zog, overflow", server)

    assert Harness.snapshot(server).queued == 16
    Harness.command(:pause, server)
    assert %{busy: false, queued: 0, status: "paused"} = Harness.snapshot(server)
  end

  test "queued turns start after narration and see the committed world" do
    server = boot(provider: controlled_provider(self()))
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, first", server)
    assert_receive {:provider_call, first, _}, 2000
    Harness.input("bob", "Bob", "Zog, second", server)
    remember = %{"type" => "remember", "fact" => "Mara has our promise."}
    send(first, {:decision, %{"text" => "", "tools" => [remember]}})
    assert_receive {:provider_call, narrator, %{results: [_]}}, 2000
    assert Harness.snapshot(server).queued == 1
    send(narrator, {:decision, %{"text" => "Recorded.", "tools" => []}})
    assert_receive {:provider_call, second, %{player_id: "bob", world: world}}, 2000
    assert remember["fact"] in world.campaign["facts"]
    send(second, {:decision, %{"text" => "I remember.", "tools" => []}})
    await_idle(server)
    entries = Enum.filter(Harness.snapshot(server).entries, &(&1.kind == "dm"))
    assert Enum.map(entries, & &1.text) == ["Recorded.", "I remember."]
  end

  test "provider exceptions stop the turn without exposing raw exception details" do
    server = boot(provider: fn _ -> raise "example confidential provider details" end)
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, hello", server)
    await_idle(server)
    state = Harness.snapshot(server)
    assert Enum.any?(state.entries, &(&1.text == "Provider failed; turn stopped."))
    refute Enum.any?(state.entries, &String.contains?(&1.text, "confidential"))
    assert state.events == []
  end

  test "assignment is idempotent and moving a player releases the previous character" do
    server = boot()
    assert {:ok, _} = Harness.assign("alice", "rowan", server)
    assert {:ok, _} = Harness.assign("alice", "rowan", server)
    assert Repo.get!(Character, "rowan").player_id == "alice"
    assert {:ok, _} = Harness.assign("alice", "pip", server)
    assert Repo.get!(Character, "rowan").player_id == nil
    assert Repo.get!(Character, "pip").player_id == "alice"
    assert {:error, _} = Harness.assign("alice", nil, server)
    assert Repo.get!(Character, "pip").player_id == "alice"
  end

  test "sessions retain their own history and selected session survives restart" do
    server = boot()
    assert {:ok, first} = Harness.command(:start, server)
    Harness.assign("alice", "rowan", server)
    Harness.execute(attack(), server)
    Harness.execute(%{"type" => "remember", "fact" => "A lasting promise"}, server)
    Harness.input("alice", "Alice", "First session history", server)
    Harness.command(:pause, server)
    assert {:ok, second} = Harness.new_session(server)
    assert second.number == first.number + 1
    assert second.status == "paused"
    assert Harness.snapshot(server).events == []
    refute Enum.any?(Harness.snapshot(server).entries, &(&1.text == "First session history"))
    assert Repo.get!(Character, "rat").hp == 0
    assert Repo.get!(Character, "rowan").player_id == "alice"
    assert "A lasting promise" in Harness.snapshot(server).campaign["facts"]
    Harness.command(:start, server)
    Harness.input("bob", "Bob", "Second session history", server)
    Harness.command(:pause, server)
    assert {:ok, _} = Harness.select_session(first.id, server)
    selected = Harness.snapshot(server)
    assert selected.session.id == first.id
    assert length(selected.events) == 2
    assert Enum.any?(selected.entries, &(&1.text == "First session history"))
    refute Enum.any?(selected.entries, &(&1.text == "Second session history"))
    assert {:error, "Unknown session."} = Harness.select_session("invalid", server)
    assert {:error, "Unknown session."} = Harness.select_session(Ecto.UUID.generate(), server)
    assert Harness.snapshot(server).session.id == first.id
    Harness.command(:start, server)
    stop_supervised!(Harness)
    restarted = boot()
    assert %{session: %{id: id}, status: "paused"} = Harness.snapshot(restarted)
    assert id == first.id
    assert {:ok, resumed} = Harness.command(:start, restarted)
    assert resumed.id == first.id
    assert length(Harness.snapshot(restarted).sessions) == 2
  end

  test "switching during a provider turn is rejected; pause allows a safe switch" do
    server = boot(provider: controlled_provider(self()))
    {:ok, first} = Harness.command(:start, server)
    Harness.command(:pause, server)
    {:ok, second} = Harness.new_session(server)
    Harness.command(:start, server)
    Harness.input("alice", "Alice", "Zog, wait", server)
    assert_receive {:provider_call, task, _}, 2000
    old_ref = :sys.get_state(server).active.task.ref
    assert {:error, _} = Harness.new_session(server)
    assert {:error, _} = Harness.select_session(first.id, server)
    assert Harness.snapshot(server).busy
    assert Harness.snapshot(server).session.id == second.id
    monitor = Process.monitor(task)
    Harness.command(:pause, server)
    assert_receive {:DOWN, ^monitor, :process, ^task, :killed}
    assert {:ok, _} = Harness.select_session(first.id, server)
    send(server, {old_ref, {:ok, %{"text" => "Stale session reply", "tools" => [attack()]}}})
    state = Harness.snapshot(server)
    refute state.busy
    assert state.events == []
    refute Enum.any?(state.entries, &(&1.text == "Stale session reply"))
    assert Repo.get!(Character, "rat").hp == 7
  end

  test "new-session persistence failure rolls back the selection and session insert" do
    _server = boot()
    {:ok, first} = Game.new_session()

    Ecto.Adapters.SQL.query!(Repo, """
    CREATE TRIGGER reject_entry BEFORE INSERT ON entries
    BEGIN SELECT RAISE(ABORT, 'entry persistence failed'); END
    """)

    assert_raise Exqlite.Error, fn -> Game.new_session() end
    assert Game.current_session().id == first.id
    assert Enum.map(Game.list_sessions(), & &1.id) == [first.id]
    assert Repo.aggregate(Entry, :count) == 1
  end

  test "sessions belonging to another campaign cannot be selected" do
    server = boot()
    {:ok, first} = Harness.new_session(server)
    Repo.insert!(%Game.Campaign{id: "other", data: %{}})
    foreign = Repo.insert!(%Game.Session{campaign_id: "other"})
    assert {:error, "Unknown session."} = Harness.select_session(foreign.id, server)
    assert Harness.snapshot(server).session.id == first.id
    assert Enum.map(Game.list_sessions(), & &1.id) == [first.id]
  end
end
