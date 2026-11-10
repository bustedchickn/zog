defmodule Zog.Game do
  @moduledoc "Persistence context. Runtime mutations are serialized through Zog.Harness."
  import Ecto.Query
  import Ecto.Changeset, only: [change: 2]
  alias Zog.Repo

  alias Zog.Game.{
    ActiveSession,
    Campaign,
    Character,
    Demo,
    Entry,
    Event,
    Rules,
    Session,
    Summary,
    Tool
  }

  def seed! do
    {:ok, _} =
      Repo.transaction(fn ->
        unless Repo.get(Campaign, "lantern") do
          Repo.insert!(%Campaign{id: "lantern", data: Demo.campaign()})
          Enum.each(Demo.characters(), &Repo.insert!/1)
        end
      end)

    :ok
  end

  def recover! do
    seed!()

    case current_session() do
      %Session{status: "running"} = session ->
        {:ok, _} =
          Repo.transaction(fn ->
            Repo.update!(change(session, status: "paused"))

            log!(
              session,
              "system",
              "Session",
              "Runtime restarted; session paused. Resume when ready."
            )
          end)

      _ ->
        :ok
    end

    :ok
  end

  def world do
    %{
      campaign: Repo.get!(Campaign, "lantern").data,
      characters: Repo.all(from c in Character, where: c.campaign_id == "lantern", order_by: c.id)
    }
  end

  def current_session do
    Repo.one(
      from s in Session,
        join: active in ActiveSession,
        on: active.session_id == s.id,
        where: active.campaign_id == "lantern" and s.campaign_id == "lantern"
    )
  end

  def list_sessions,
    do: Repo.all(from s in Session, where: s.campaign_id == "lantern", order_by: [desc: s.number])

  @doc "Begin a new transcript in the same campaign, preserving world state. Requires pause."
  def new_session do
    Repo.transaction(fn ->
      require_paused!()
      session = create_session!()

      log!(
        session,
        "system",
        "Session",
        "New session created. Campaign state and assignments are unchanged. Resume when ready."
      )

      session
    end)
  end

  def select_session(id) do
    Repo.transaction(fn ->
      require_paused!()

      session =
        case Ecto.UUID.cast(id) do
          {:ok, id} -> Repo.get_by(Session, id: id, campaign_id: "lantern")
          :error -> nil
        end

      unless session, do: Repo.rollback("Unknown session.")
      select_session!(session)
      session
    end)
  end

  defp require_paused! do
    if match?(%Session{status: "running"}, current_session()),
      do: Repo.rollback("Pause the current session before creating or selecting another.")
  end

  defp create_session! do
    number =
      (Repo.one(from s in Session, where: s.campaign_id == "lantern", select: max(s.number)) || 0) +
        1

    session = Repo.insert!(%Session{campaign_id: "lantern", number: number})
    select_session!(session)
    session
  end

  defp select_session!(session) do
    Repo.insert!(%ActiveSession{campaign_id: "lantern", session_id: session.id},
      on_conflict: {:replace, [:session_id]},
      conflict_target: [:campaign_id]
    )
  end

  @doc "A bounded transcript page, oldest first, with an exclusive ID cursor."
  def transcript_page(session_id, before_id \\ nil) do
    query =
      from e in Entry, where: e.session_id == ^session_id, order_by: [desc: e.id], limit: 101

    query = if before_id, do: from(e in query, where: e.id < ^before_id), else: query
    rows = Repo.all(query)
    %{entries: rows |> Enum.take(100) |> Enum.reverse(), older?: length(rows) > 100}
  end

  def snapshot do
    session = current_session()

    Map.merge(world(), %{
      session: session,
      sessions: list_sessions(),
      status: if(session, do: session.status, else: "idle"),
      entries: if(session, do: recent(Entry, session.id, 100), else: []),
      events: if(session, do: recent(Event, session.id, 30), else: [])
    })
  end

  def start do
    Repo.transaction(fn ->
      session = current_session() || create_session!()

      if session.status == "running" do
        session
      else
        session = Repo.update!(change(session, status: "running"))

        log!(
          session,
          "system",
          "Session",
          "Session started/resumed. Say Zog or DM to address the dungeon master."
        )

        session
      end
    end)
  end

  def pause do
    Repo.transaction(fn ->
      if session = current_session() do
        session = Repo.update!(change(session, status: "paused"))
        log!(session, "system", "Session", "Session paused and saved.")
        session
      end
    end)
  end

  def assign(player_id, character_id) do
    Repo.transaction(fn ->
      if not Tool.text?(player_id, 80), do: Repo.rollback("Invalid player identity.")
      if not Tool.text?(character_id, 80), do: Repo.rollback("Invalid character identity.")
      actor = Repo.get(Character, character_id)
      unless actor && actor.kind == "pc", do: Repo.rollback("Unknown player character.")

      if actor.player_id && actor.player_id != player_id,
        do: Repo.rollback("Character is assigned to another player.")

      Repo.update_all(from(c in Character, where: c.player_id == ^player_id),
        set: [player_id: nil]
      )

      # Reload after clearing the old assignment: an unchanged changeset would
      # otherwise skip restoring an already-assigned character on repeated calls.
      Repo.get!(Character, actor.id) |> change(player_id: player_id) |> Repo.update!()
    end)
  end

  def input(player_id, name, text) do
    Repo.transaction(fn ->
      session = running!()

      unless Tool.text?(player_id, 80) && Tool.text?(name, 80) && Tool.text?(text, 2000),
        do: Repo.rollback("Player, name, and text are required (80/80/2000 character limits).")

      log!(session, "player", name, text, player_id)
    end)
  end

  def execute(tool, random \\ &Rules.secure_random/1) do
    Repo.transaction(fn ->
      session = running!()

      case Rules.apply(world(), tool, random) do
        {:ok, next, result} ->
          Repo.get!(Campaign, "lantern") |> change(data: next.campaign) |> Repo.update!()

          Enum.each(next.characters, fn actor ->
            Repo.get!(Character, actor.id)
            |> change(hp: actor.hp, initiative: actor.initiative)
            |> Repo.update!()
          end)

          Repo.insert!(%Event{session_id: session.id, tool: tool, result: result})
          log!(session, "rules", "Engine", Summary.describe(tool, result, next))
          result

        {:error, reason} ->
          Repo.rollback(reason)
      end
    end)
  end

  def log(kind, speaker, text) do
    if session = current_session(), do: log!(session, kind, speaker, text)
    :ok
  end

  def recap do
    state = snapshot()
    recent = state.entries |> Enum.filter(&(&1.kind in ["player", "rules"])) |> Enum.take(-6)

    text =
      Enum.join([state.campaign["name"] | state.campaign["facts"]], " ") <>
        "\nRecent events: " <> Enum.map_join(recent, " | ", &"#{&1.speaker}: #{&1.text}")

    log("dm", "Zog", String.slice(text, 0, 3500))
  end

  defp running! do
    case current_session() do
      %Session{status: "running"} = session -> session
      _ -> Repo.rollback("Start/resume the session first.")
    end
  end

  defp log!(session, kind, speaker, text, player_id \\ nil) do
    Repo.insert!(%Entry{
      session_id: session.id,
      kind: kind,
      speaker: speaker,
      text: text,
      player_id: player_id
    })
  end

  defp recent(schema, session_id, limit) do
    Repo.all(
      from r in schema, where: r.session_id == ^session_id, order_by: [desc: r.id], limit: ^limit
    )
    |> Enum.reverse()
  end
end
