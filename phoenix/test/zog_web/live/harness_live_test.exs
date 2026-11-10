defmodule ZogWeb.HarnessLiveTest do
  use ZogWeb.ConnCase, async: false
  import Phoenix.LiveViewTest
  alias Zog.Harness

  setup do
    start_supervised!({Harness, []})
    :ok
  end

  test "operator starts, assigns two identities, sends chatter, and pauses", %{conn: conn} do
    {:ok, view, _} = live(conn, ~p"/")
    assert has_element?(view, "#session-status", "idle")
    view |> element("#start-session") |> render_click()
    assert has_element?(view, "#session-status", "running")

    for {player, character} <- [{"demo-rowan", "rowan"}, {"demo-pip", "pip"}] do
      view
      |> form("#assignment-form", assignment: %{player_id: player, character_id: character})
      |> render_submit()

      assert has_element?(view, "#characters-#{character}", player)
    end

    view
    |> form("#message-form", message: %{player_id: "demo-pip", text: "We should make a plan."})
    |> render_submit()

    assert has_element?(view, "#transcript .entry-player", "We should make a plan.")
    assert_push_event(view, "message-sent", %{})
    refute has_element?(view, "#transcript .entry-dm")

    view |> element("#pause-session") |> render_click()
    assert has_element?(view, "#session-status", "paused")
    assert has_element?(view, "#send-message[disabled]")
  end

  test "committed DM turns update other connected dashboards", %{conn: conn} do
    {:ok, first, _} = live(conn, ~p"/")
    {:ok, second, _} = live(conn, ~p"/")
    Phoenix.PubSub.subscribe(Zog.PubSub, "harness")
    first |> element("#start-session") |> render_click()

    first
    |> form("#message-form",
      message: %{player_id: "demo-rowan", text: "Zog, tell me about the tavern."}
    )
    |> render_submit()

    await_idle()
    assert has_element?(second, "#session-status", "running")
    assert has_element?(second, "#transcript .entry-dm", "Lantern & Lark")
  end

  defp await_idle do
    if Harness.snapshot().busy do
      assert_receive :changed, 2000
      await_idle()
    end
  end

  test "history pages remain stable while another dashboard adds entries", %{conn: conn} do
    Harness.command(:start)
    for index <- 1..205, do: Harness.input("alice", "Alice", "History #{index}")
    {:ok, view, _} = live(conn, ~p"/")
    assert has_element?(view, "#transcript .entry-player", "History 205")
    refute has_element?(view, "#transcript .entry-player", "History 105")
    view |> element("#older-entries") |> render_click()
    assert has_element?(view, "#transcript-mode", "Browsing history")
    assert has_element?(view, "#transcript .entry-player", "History 105")
    refute has_element?(view, "#transcript .entry-player", "History 106")

    Harness.input("bob", "Bob", "A new live message")
    assert has_element?(view, "#transcript .entry-player", "History 105")
    refute has_element?(view, "#transcript .entry-player", "A new live message")
    view |> element("#older-entries") |> render_click()
    assert has_element?(view, "#older-entries[disabled]")
    assert has_element?(view, "#transcript .entry-player", "History 1")
    view |> element("#newer-entries") |> render_click()
    assert has_element?(view, "#transcript .entry-player", "History 105")
    view |> element("#latest-entries") |> render_click()
    assert has_element?(view, "#transcript .entry-player", "A new live message")
    assert has_element?(view, "#newer-entries[disabled]")
  end

  test "committed rules have readable outcomes", %{conn: conn} do
    Harness.command(:start)
    Harness.execute(%{"type" => "travel", "location_id" => "tower"})
    {:ok, view, _} = live(conn, ~p"/")
    assert has_element?(view, "#transcript .entry-rules", "Traveled to")
  end

  test "session controls synchronize dashboards and reset history navigation", %{conn: conn} do
    {:ok, first_session} = Harness.command(:start)
    for index <- 1..105, do: Harness.input("alice", "Alice", "Previous adventure #{index}")
    {:ok, first, _} = live(conn, ~p"/")
    {:ok, second, _} = live(conn, ~p"/")
    assert has_element?(first, "#new-session[disabled]")
    assert has_element?(first, "#select-session[disabled]")
    second |> element("#older-entries") |> render_click()
    assert has_element?(second, "#transcript-mode", "Browsing history")
    first |> element("#pause-session") |> render_click()
    first |> element("#new-session") |> render_click()
    assert has_element?(second, "#active-session", "Session 2")
    assert has_element?(second, "#session-status", "paused")
    assert has_element?(second, "#transcript-mode", "Latest entries")
    assert has_element?(second, "#older-entries[disabled]")
    refute has_element?(second, "#transcript .entry-player")
    first |> form("#session-form", session: %{id: first_session.id}) |> render_submit()
    assert has_element?(second, "#active-session", "Session 1")
    assert has_element?(second, "#transcript .entry-player", "Previous adventure 105")
    first |> element("#start-session") |> render_click()
    assert Harness.snapshot().session.id == first_session.id
    assert has_element?(second, "#session-status", "running")
  end
end
