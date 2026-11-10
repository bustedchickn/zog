defmodule ZogWeb.HarnessLive do
  use ZogWeb, :live_view
  alias Zog.Harness

  @players [{"Demo · Rowan", "demo-rowan"}, {"Demo · Pip", "demo-pip"}]

  @impl true
  def mount(_params, _session, socket) do
    if connected?(socket), do: Phoenix.PubSub.subscribe(Zog.PubSub, "harness")

    {:ok,
     socket
     |> assign(:page_title, "Zog · Campaign table")
     |> assign(:players, @players)
     |> assign(:transcript_cursors, [])
     |> assign(:message_form, to_form(%{"player_id" => "demo-rowan", "text" => ""}, as: :message))
     |> assign(
       :assignment_form,
       to_form(%{"player_id" => "demo-rowan", "character_id" => "rowan"}, as: :assignment)
     )
     |> refresh()}
  end

  @impl true
  def handle_event("command", %{"action" => action}, socket) do
    result =
      case action do
        "start" -> Harness.command(:start)
        "pause" -> Harness.command(:pause)
        "recap" -> Harness.command(:recap)
        "interrupt" -> Harness.interrupt()
        "new_session" -> Harness.new_session()
        _ -> {:error, "Unknown command."}
      end

    {:noreply, socket |> show_error(result) |> refresh()}
  end

  def handle_event("edit_message", %{"message" => params}, socket) do
    {:noreply, assign(socket, :message_form, to_form(params, as: :message))}
  end

  def handle_event("select_session", %{"session" => %{"id" => id}}, socket) do
    {:noreply, socket |> show_error(Harness.select_session(id)) |> refresh()}
  end

  def handle_event("assign", %{"assignment" => params}, socket) do
    result = Harness.assign(params["player_id"], params["character_id"])

    {:noreply,
     socket
     |> assign(:assignment_form, to_form(params, as: :assignment))
     |> show_error(result)
     |> refresh()}
  end

  def handle_event("send", %{"message" => params}, socket) do
    player_id = params["player_id"]

    name =
      case List.keyfind(@players, player_id, 1) do
        {label, _} -> label
        nil -> "Unknown player"
      end

    result = Harness.input(player_id, name, params["text"])
    params = if result == :ok, do: Map.put(params, "text", ""), else: params
    socket = if result == :ok, do: push_event(socket, "message-sent", %{}), else: socket

    {:noreply,
     socket
     |> assign(:message_form, to_form(params, as: :message))
     |> show_error(result)
     |> refresh()}
  end

  def handle_event("older_entries", _, socket) do
    if socket.assigns.older_entries? do
      {:noreply,
       socket
       |> assign(:transcript_cursors, [
         socket.assigns.oldest_entry_id | socket.assigns.transcript_cursors
       ])
       |> refresh()}
    else
      {:noreply, socket}
    end
  end

  def handle_event("newer_entries", _, socket) do
    {:noreply,
     socket
     |> assign(:transcript_cursors, Enum.drop(socket.assigns.transcript_cursors, 1))
     |> refresh()}
  end

  def handle_event("latest_entries", _, socket) do
    {:noreply, socket |> assign(:transcript_cursors, []) |> refresh()}
  end

  @impl true
  def handle_info(:changed, socket), do: {:noreply, refresh(socket)}

  defp refresh(socket) do
    state = Harness.snapshot()
    session_id = state.session && state.session.id

    socket =
      if socket.assigns[:session_id] != session_id,
        do: assign(socket, :transcript_cursors, []),
        else: socket

    location =
      Enum.find(state.campaign["locations"], &(&1["id"] == state.campaign["location_id"]))

    facts = Enum.map(state.campaign["facts"], &%{id: Base.url_encode64(&1), text: &1})

    page =
      if state.session,
        do:
          Zog.Game.transcript_page(
            state.session.id,
            List.first(socket.assigns.transcript_cursors)
          ),
        else: %{entries: [], older?: false}

    socket
    |> assign(:state, Map.drop(state, [:entries, :events, :characters, :sessions]))
    |> assign(:session_id, session_id)
    |> assign(:session_form, to_form(%{"id" => session_id || ""}, as: :session))
    |> assign(
      :session_options,
      Enum.map(state.sessions, &{"Session #{&1.number} · #{&1.status}", &1.id})
    )
    |> assign(:location, location["name"])
    |> assign(:older_entries?, page.older?)
    |> assign(
      :oldest_entry_id,
      case page.entries do
        [entry | _] -> entry.id
        [] -> nil
      end
    )
    |> stream(:characters, state.characters, reset: true)
    |> stream(:entries, page.entries, reset: true)
    |> stream(:facts, facts, reset: true)
  end

  defp show_error(socket, {:error, message}), do: put_flash(socket, :error, message)
  defp show_error(socket, _), do: clear_flash(socket, :error)

  @impl true
  def render(assigns) do
    ~H"""
    <Layouts.app flash={@flash}>
      <div class="campaign-shell">
        <header class="table-header">
          <div>
            <p class="eyebrow">Your campaign table</p>
            <h1>{@state.campaign["name"]}</h1>
            <p class="subtitle"><.icon name="hero-map-pin" class="size-4" /> {@location}</p>
          </div>
          <div class="session-indicators" aria-live="polite">
            <span
              id="session-status"
              class={["status-pill", @state.status == "running" && "is-running"]}
            >{@state.status}</span>
            <span id="turn-status" class="muted">{if @state.busy,
              do: "Zog is thinking…",
              else: "Ready"} · {@state.queued} queued</span>
          </div>
        </header>

        <nav class="session-controls" aria-label="Session controls">
          <button
            id="start-session"
            class="table-button primary"
            phx-click="command"
            phx-value-action="start"
            disabled={@state.status == "running"}
          >Start / resume</button>
          <button
            id="pause-session"
            class="table-button"
            phx-click="command"
            phx-value-action="pause"
            disabled={@state.status != "running"}
          >Pause</button>
          <button
            id="recap-session"
            class="table-button"
            phx-click="command"
            phx-value-action="recap"
            disabled={is_nil(@state.session)}
          >Recap</button>
          <button
            id="interrupt-turn"
            class="table-button"
            phx-click="command"
            phx-value-action="interrupt"
            disabled={!@state.busy}
          >Interrupt turn</button>
          <span class="demo-note">Offline demo · text only</span>
        </nav>

        <section class="table-panel session-panel" aria-label="Campaign sessions">
          <div class="panel-heading">
            <h2 id="active-session">
              {if @state.session, do: "Session #{@state.session.number}", else: "No session yet"}
            </h2>
            <button
              id="new-session"
              class="table-button"
              phx-click="command"
              phx-value-action="new_session"
              disabled={@state.status == "running"}
            >New session</button>
          </div>
          <.form
            for={@session_form}
            id="session-form"
            phx-submit="select_session"
            class="session-controls session-picker"
          >
            <.input
              field={@session_form[:id]}
              type="select"
              label="Saved session"
              options={@session_options}
              disabled={@state.status == "running" || @session_options == []}
              class="table-input"
            />
            <button
              id="select-session"
              class="table-button"
              disabled={@state.status == "running" || @session_options == []}
            >Select session</button>
          </.form>
          <p class="muted">
            Pause before creating or selecting a session. Sessions share campaign progress, HP, and assignments; each keeps its own transcript. Selecting an older session does not rewind the campaign.
          </p>
        </section>

        <div class="table-grid">
          <section class="table-panel conversation" aria-labelledby="transcript-heading">
            <div class="panel-heading">
              <h2 id="transcript-heading">At the table</h2><span id="transcript-mode" class="muted">{if @transcript_cursors ==
                                                                                                          [],
                                                                                                        do:
                                                                                                          "Latest entries",
                                                                                                        else:
                                                                                                          "Browsing history"}</span>
            </div>
            <nav class="session-controls" aria-label="Transcript history">
              <button
                id="older-entries"
                class="table-button"
                phx-click="older_entries"
                disabled={!@older_entries?}
              >Older</button>
              <button
                id="newer-entries"
                class="table-button"
                phx-click="newer_entries"
                disabled={@transcript_cursors == []}
              >Newer</button>
              <button
                id="latest-entries"
                class="table-button"
                phx-click="latest_entries"
                disabled={@transcript_cursors == []}
              >Back to latest</button>
            </nav>
            <div
              id="transcript"
              phx-update="stream"
              role="log"
              aria-label="Campaign transcript"
              class="transcript"
            >
              <p id="empty-transcript" class="empty-state hidden only:block">
                The lantern is lit. Start a session, assign your character, and say hello to Zog.
              </p>
              <article
                :for={{id, entry} <- @streams.entries}
                id={id}
                class={["transcript-entry", "entry-#{entry.kind}"]}
              >
                <div class="entry-meta">
                  <strong>{entry.speaker}</strong><span>{entry.kind}</span><time>{Calendar.strftime(
                    entry.inserted_at,
                    "%H:%M:%S UTC"
                  )}</time>
                </div>
                <p>{entry.text}</p>
              </article>
            </div>
            <.form
              for={@message_form}
              id="message-form"
              phx-change="edit_message"
              phx-submit="send"
              class="message-form"
            >
              <.input
                field={@message_form[:player_id]}
                type="select"
                label="Speaking as"
                options={@players}
                class="table-input"
              />
              <.input
                field={@message_form[:text]}
                phx-hook="MessageInput"
                phx-update="ignore"
                type="textarea"
                label="Your message"
                placeholder="Zog, tell me about the tavern."
                maxlength="2000"
                required
                class="table-input"
              />
              <div class="message-actions">
                <p class="muted">
                  Start with “Zog” or “DM” for a reply. Other conversation is saved as chatter.
                </p><button
                  id="send-message"
                  class="table-button primary"
                  disabled={@state.status != "running"}
                  phx-disable-with="Sending…"
                >Send</button>
              </div>
            </.form>
          </section>

          <aside class="sidebar-panels">
            <section class="table-panel" aria-labelledby="party-heading">
              <div class="panel-heading">
                <h2 id="party-heading">Party & encounter</h2><.icon
                  name="hero-user-group"
                  class="size-5 muted"
                />
              </div>
              <div id="characters" phx-update="stream" class="character-list">
                <div :for={{id, character} <- @streams.characters} id={id} class="character-card">
                  <div class="character-top">
                    <strong>{character.name}</strong><span class="health-stat">{character.hp} / {character.max_hp} HP</span>
                  </div>
                  <progress
                    value={character.hp}
                    max={character.max_hp}
                    aria-label={"#{character.name} health"}
                  ></progress>
                  <p class="muted">
                    AC {character.ac} · {character.player_id ||
                      if(character.kind == "npc", do: "Encounter", else: "Unassigned")}
                  </p>
                </div>
              </div>
              <.form
                for={@assignment_form}
                id="assignment-form"
                phx-submit="assign"
                class="assignment-form"
              >
                <.input
                  field={@assignment_form[:player_id]}
                  type="select"
                  label="Player"
                  options={@players}
                  class="table-input"
                />
                <.input
                  field={@assignment_form[:character_id]}
                  type="select"
                  label="Character"
                  options={[{"Rowan", "rowan"}, {"Pip", "pip"}]}
                  class="table-input"
                />
                <button id="assign-character" class="table-button">Assign character</button>
              </.form>
            </section>
            <section class="table-panel" aria-labelledby="journal-heading">
              <div class="panel-heading">
                <h2 id="journal-heading">Campaign journal</h2><.icon
                  name="hero-book-open"
                  class="size-5 muted"
                />
              </div>
              <ul id="journal" phx-update="stream" class="journal-list">
                <li :for={{id, fact} <- @streams.facts} id={id}>{fact.text}</li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </Layouts.app>
    """
  end
end
