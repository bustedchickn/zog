defmodule Zog.Harness do
  @moduledoc "Single-campaign coordinator. Only this process commits gameplay mutations."
  use GenServer
  alias Zog.Game
  alias Zog.Game.Tool

  @queue_limit 16

  def start_link(opts) do
    name = Keyword.get(opts, :name, __MODULE__)
    GenServer.start_link(__MODULE__, opts, if(name, do: [name: name], else: []))
  end

  def ensure_started do
    case Process.whereis(__MODULE__) do
      nil ->
        case DynamicSupervisor.start_child(Zog.SessionSupervisor, {__MODULE__, []}) do
          {:ok, pid} -> pid
          {:error, {:already_started, pid}} -> pid
          {:error, reason} -> raise "Cannot start harness: #{inspect(reason)}"
        end

      pid ->
        pid
    end
  end

  def snapshot(server \\ ensure_started()), do: GenServer.call(server, :snapshot)
  def command(action, server \\ ensure_started()), do: GenServer.call(server, {:command, action})

  def assign(player_id, character_id, server \\ ensure_started()),
    do: GenServer.call(server, {:assign, player_id, character_id})

  def input(player_id, name, text, server \\ ensure_started()),
    do: GenServer.call(server, {:input, player_id, name, text})

  def execute(tool, server \\ ensure_started()), do: GenServer.call(server, {:execute, tool})
  def interrupt(server \\ ensure_started()), do: GenServer.call(server, :interrupt)
  def new_session(server \\ ensure_started()), do: GenServer.call(server, :new_session)

  def select_session(id, server \\ ensure_started()),
    do: GenServer.call(server, {:select_session, id})

  def directed?(text) when is_binary(text),
    do: Regex.match?(~r/^\s*(?:(?:hey|okay|ok)[,\s]+)?(?:zog|dm|dungeon master)\b/i, text)

  def directed?(_), do: false

  @impl true
  def init(opts) do
    Game.recover!()

    {:ok,
     %{
       provider: Keyword.get(opts, :provider, Zog.Providers.MockDM),
       random: Keyword.get(opts, :random, &Game.Rules.secure_random/1),
       timeout: Keyword.get(opts, :timeout, 30_000),
       active: nil,
       queue: :queue.new(),
       generation: 0
     }}
  end

  @impl true
  def handle_call(:snapshot, _from, state) do
    {:reply,
     Map.merge(Game.snapshot(), %{busy: state.active != nil, queued: :queue.len(state.queue)}),
     state}
  end

  def handle_call({:command, :start}, _from, state), do: reply(Game.start(), state)

  def handle_call(:new_session, _from, state), do: reply(Game.new_session(), state)
  def handle_call({:select_session, id}, _from, state), do: reply(Game.select_session(id), state)

  def handle_call({:command, action}, _from, state) when action in [:pause, :leave] do
    state = cancel(state)
    reply(Game.pause(), state)
  end

  def handle_call({:command, :recap}, _from, state), do: reply(Game.recap(), state)
  def handle_call({:command, _}, _from, state), do: {:reply, {:error, "Unknown command."}, state}

  def handle_call({:assign, player, character}, _from, state),
    do: reply(Game.assign(player, character), state)

  def handle_call({:execute, _tool}, _from, %{active: active} = state) when active != nil,
    do:
      {:reply, {:error, "Wait for the current turn or interrupt it before using operator tools."},
       state}

  def handle_call({:execute, tool}, _from, state),
    do: reply(Game.execute(tool, state.random), state)

  def handle_call(:interrupt, _from, state), do: reply(:ok, cancel(state))

  def handle_call({:input, player_id, name, text}, _from, state) do
    directed = directed?(text)

    if directed && :queue.len(state.queue) >= @queue_limit do
      {:reply, {:error, "Turn queue is full. Wait or interrupt before trying again."}, state}
    else
      case Game.input(player_id, name, text) do
        {:ok, _entry} ->
          state =
            if directed do
              context = %{player_id: player_id, text: text}
              %{state | queue: :queue.in(context, state.queue)} |> next_turn()
            else
              state
            end

          reply(:ok, state)

        error ->
          {:reply, error, state}
      end
    end
  end

  @impl true
  def handle_info({ref, response}, %{active: %{task: %{ref: ref}} = active} = state) do
    Process.demonitor(ref, [:flush])
    Process.cancel_timer(active.timer)
    state = %{state | active: nil}
    state = finish(response, active, state)
    notify()
    {:noreply, state}
  end

  def handle_info(
        {:DOWN, ref, :process, _pid, _reason},
        %{active: %{task: %{ref: ref}} = active} = state
      ) do
    Process.cancel_timer(active.timer)
    Game.log("system", "Provider", "Provider task failed; turn stopped.")
    state = %{state | active: nil} |> next_turn()
    notify()
    {:noreply, state}
  end

  def handle_info({:provider_timeout, ref}, %{active: %{task: %{ref: ref}}} = state) do
    state = cancel_active(state)
    Game.log("system", "Provider", "Provider timed out; turn stopped.")
    notify()
    {:noreply, next_turn(state)}
  end

  # Cancelled tasks may already have sent a reply or timeout. Never commit it.
  def handle_info(_stale_message, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, %{active: %{task: task}}), do: Task.shutdown(task, :brutal_kill)
  def terminate(_reason, _state), do: :ok

  defp finish({:ok, raw}, active, state) do
    case Tool.decision(raw) do
      {:ok, %{"tools" => tools, "text" => text}} ->
        cond do
          active.generation != state.generation ->
            next_turn(state)

          active.phase == :narrate && tools != [] ->
            fail_turn("Provider requested extra tools on the results pass.", state)

          tools == [] ->
            if String.trim(text) != "", do: Game.log("dm", "Zog", text)
            next_turn(state)

          true ->
            results =
              Enum.map(tools, &execute_for_player(&1, active.context.player_id, state.random))

            context =
              active.context |> Map.put(:world, Game.world()) |> Map.put(:results, results)

            begin_provider(state, context, :narrate)
        end

      {:error, reason} ->
        fail_turn(reason, state)
    end
  end

  defp finish({:error, reason}, _active, state), do: fail_turn(reason, state)

  defp execute_for_player(tool, player_id, random) do
    result = with :ok <- authorize_actor(tool, player_id), do: Game.execute(tool, random)

    case result do
      {:ok, result} ->
        %{"tool" => tool, "result" => result}

      {:error, reason} ->
        Game.log("system", "Tool rejected", reason)
        %{"tool" => tool, "error" => reason}
    end
  end

  defp authorize_actor(%{"type" => type} = tool, player_id)
       when type in ["attack", "check", "save"] do
    id = if type == "attack", do: tool["attacker_id"], else: tool["character_id"]

    if Enum.any?(
         Game.world().characters,
         &(&1.id == id && &1.kind == "pc" && &1.player_id == player_id)
       ), do: :ok, else: {:error, "The requested actor is not assigned to this player."}
  end

  defp authorize_actor(_, _), do: :ok

  defp next_turn(%{active: nil} = state) do
    case :queue.out(state.queue) do
      {{:value, context}, rest} ->
        context = Map.put(context, :world, Game.world())
        begin_provider(%{state | queue: rest}, context, :decide)

      {:empty, _} ->
        state
    end
  end

  defp next_turn(state), do: state

  defp begin_provider(state, context, phase) do
    provider = state.provider

    task =
      Task.Supervisor.async_nolink(Zog.ProviderSupervisor, fn ->
        try do
          decision =
            if is_function(provider, 1), do: provider.(context), else: provider.decide(context)

          {:ok, decision}
        rescue
          _ -> {:error, "Provider failed; turn stopped."}
        catch
          _, _ -> {:error, "Provider failed; turn stopped."}
        end
      end)

    timer = Process.send_after(self(), {:provider_timeout, task.ref}, state.timeout)

    %{
      state
      | active: %{
          task: task,
          timer: timer,
          context: context,
          phase: phase,
          generation: state.generation
        }
    }
  end

  defp cancel(state),
    do: %{cancel_active(state) | queue: :queue.new(), generation: state.generation + 1}

  defp cancel_active(%{active: nil} = state), do: state

  defp cancel_active(%{active: active} = state) do
    Process.cancel_timer(active.timer)
    Task.shutdown(active.task, :brutal_kill)
    %{state | active: nil}
  end

  defp fail_turn(reason, state) do
    Game.log("system", "Provider", reason)
    next_turn(state)
  end

  defp reply(result, state) do
    notify()
    {:reply, result, state}
  end

  defp notify, do: Phoenix.PubSub.broadcast(Zog.PubSub, "harness", :changed)
end
