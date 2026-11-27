import { createClient } from "@supabase/supabase-js";

/**
 * Online transport adapter. A game selects exactly one backend: Supabase Realtime
 * or ntfy as fallback. New room codes carry their backend in the first character.
 * Supabase uses one broadcast channel per room and does
 * not persist messages; the player requests the latest state after connecting.
 */
const NTFY_BASE_URL = "https://ntfy.sh";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    realtime: { params: { eventsPerSecond: 20 } },
  })
  : null;
const supabaseRooms = new Map();

export const isSupabaseConfigured = () => Boolean(supabase);

const providerFromUrl = () => {
  if (typeof window === "undefined") return "ntfy";
  const backend = new URLSearchParams(window.location.search).get("backend");
  return backend === "supabase" || backend === "ntfy" ? backend : null;
};

const providerFromCode = (gameCode) => {
  const normalizedCode = String(gameCode || "").toUpperCase();
  if (normalizedCode.length !== 7) return null;
  const firstCharacter = normalizedCode[0];
  if (firstCharacter === "S") return "supabase";
  if (firstCharacter === "N") return "ntfy";
  return null;
};

const getProvider = (provider, gameCode) => (
  provider || providerFromCode(gameCode) || providerFromUrl() || (supabase ? "supabase" : "ntfy")
);

const getSupabaseRoom = (gameCode) => {
  if (!supabase) throw new Error("Supabase nie jest skonfigurowany.");
  const roomName = `sz-game-${gameCode.toLowerCase()}`;
  let room = supabaseRooms.get(roomName);
  if (!room) {
    const channel = supabase.channel(roomName, {
      config: { broadcast: { ack: true, self: false } },
    });
    room = { name: roomName, channel, refs: 0, destroyed: false, listeners: new Map(), waiters: null, subscribeRequested: false };
    supabaseRooms.set(roomName, room);
  }
  room.refs += 1;
  return room;
};

const destroySupabaseRoom = (room) => {
  if (!room || room.destroyed) return;
  room.destroyed = true;
  if (supabaseRooms.get(room.name) === room) supabaseRooms.delete(room.name);
  supabase?.removeChannel(room.channel);
};

const releaseSupabaseRoom = (room) => {
  if (!room) return;
  room.refs = Math.max(0, room.refs - 1);
  if (room.refs === 0) destroySupabaseRoom(room);
};

const SUPABASE_READY_TIMEOUT_MS = 20000;

// CHANNEL_ERROR / TIMED_OUT / CLOSED nie kończą czekania: klient phoenix ponawia
// join automatycznie (rejoinTimer -> joinPush.resend), a ten sam status callback
// odpala SUBSCRIBED ponownie po udanym rejoin. Czekamy na SUBSCRIBED albo na
// timeout, po którym niszczymy pokój, żeby kolejna próba użyła świeżego kanału.
const ensureSupabaseRoomConnected = (room) => {
  if (room.destroyed) return Promise.reject(new Error("Supabase Realtime: room closed"));
  if (room.channel.state === "joined") return Promise.resolve();
  // Świeży kanał phoenix startuje w "closed" - martwy jest dopiero ten, który
  // już raz subskrybował i spadł z powrotem do "closed" (socket go odłączył).
  if (room.subscribeRequested && room.channel.state === "closed") {
    destroySupabaseRoom(room);
    return Promise.reject(new Error("Supabase Realtime: channel closed"));
  }

  if (!room.subscribeRequested) {
    room.subscribeRequested = true;
    room.channel.subscribe((status) => {
      if (status !== "SUBSCRIBED" || !room.waiters) return;
      const waiters = [...room.waiters];
      room.waiters.clear();
      waiters.forEach((waiter) => {
        clearTimeout(waiter.timer);
        waiter.resolve();
      });
    });
  }

  if (!room.waiters) room.waiters = new Set();
  return new Promise((resolve, reject) => {
    const waiter = {
      resolve,
      timer: setTimeout(() => {
        room.waiters?.delete(waiter);
        reject(new Error("Supabase Realtime: timeout"));
        // "closed" to martwy kanał (socket go odłączył) - niszczymy pokój.
        // "errored"/"joining" to stan, z którego phoenix sam wychodzi przez rejoin.
        if (room.channel.state === "closed") destroySupabaseRoom(room);
      }, SUPABASE_READY_TIMEOUT_MS),
    };
    room.waiters.add(waiter);
  });
};

const sendSupabase = async (gameCode, event, payload) => {
  let room;
  try {
    room = getSupabaseRoom(gameCode);
    await ensureSupabaseRoomConnected(room);
    if (room.destroyed || room.channel.state !== "joined") return false;
    const result = await room.channel.send({ type: "broadcast", event, payload });
    return result === "ok";
  } catch (error) {
    console.error("Supabase Realtime send error:", error);
    return false;
  } finally {
    releaseSupabaseRoom(room);
  }
};

const subscribeSupabase = (gameCode, event, callback, onConnectionChange = () => {}) => {
  if (!gameCode || !supabase) return null;
  let closed = false;
  let room = null;
  let retryTimer = null;
  let healthTimer = null;
  let attempt = 0;

  const fanout = (payload) => {
    if (!closed) callback(payload);
  };

  const detach = () => {
    if (!room) return;
    const subs = room.listeners.get(event);
    if (subs) {
      subs.delete(fanout);
      if (subs.size === 0) room.listeners.delete(event);
    }
    releaseSupabaseRoom(room);
    room = null;
  };

  const scheduleRetry = () => {
    const delay = Math.min(1000 * 2 ** attempt, 15000);
    attempt += 1;
    retryTimer = setTimeout(attach, delay);
  };

  const attach = () => {
    if (closed) return;
    room = getSupabaseRoom(gameCode);

    // Jeden binding "broadcast" na (pokój, event) - fan-out do subskrybentów,
    // żeby resubskrypcje nie kumulowały martwych listenerów na kanale.
    let subs = room.listeners.get(event);
    if (!subs) {
      subs = new Set();
      room.listeners.set(event, subs);
      room.channel.on("broadcast", { event }, ({ payload }) => {
        subs.forEach((fn) => {
          try {
            fn(payload);
          } catch (error) {
            console.error("Supabase broadcast handler error:", error);
          }
        });
      });
    }
    subs.add(fanout);

    ensureSupabaseRoomConnected(room).then(() => {
      attempt = 0;
      if (!closed) onConnectionChange(true);
    }).catch((error) => {
      if (closed) return;
      console.error("Supabase Realtime subscription error:", error);
      onConnectionChange(false);
      detach();
      scheduleRetry();
    });

    // Health-check: jeśli pokój został zniszczony pod subskrypcją albo kanał
    // przeszedł w "closed" (np. rozłączenie socketu), subskrybent dowiaduje się
    // o tym dopiero tutaj i może się przebudować.
    if (!healthTimer) {
      healthTimer = setInterval(() => {
        if (closed || !room) return;
        if (room.destroyed || room.channel.state === "closed") {
          onConnectionChange(false);
          detach();
          scheduleRetry();
          return;
        }
        if (room.channel.state !== "joined") {
          ensureSupabaseRoomConnected(room)
            .then(() => { if (!closed && room && !room.destroyed) onConnectionChange(true); })
            .catch(() => {});
        }
      }, 15000);
    }
  };

  attach();

  return {
    close: () => {
      if (closed) return;
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(healthTimer);
      detach();
    },
  };
};

const publishEvent = async (gameCode, eventData, provider) => {
  if (!gameCode) return false;
  if (getProvider(provider, gameCode) === "supabase") {
    return sendSupabase(gameCode, "game-event", eventData);
  }
  try {
    const topic = `sz-buzzer-${gameCode.toLowerCase()}`;
    const response = await fetch(`${NTFY_BASE_URL}/${topic}`, {
      method: "POST",
      body: JSON.stringify(eventData),
      headers: { Title: eventData.type, Tags: "game" },
    });
    return response.ok;
  } catch (error) {
    console.error("Game event publish error:", error);
    return false;
  }
};

export const syncStateToCloud = async (gameCode, state, provider) => {
  if (!gameCode) return false;
  if (getProvider(provider, gameCode) === "supabase") {
    return sendSupabase(gameCode, "game-state", state);
  }
  try {
    const topic = `sz-state-${gameCode.toLowerCase()}`;
    const response = await fetch(`${NTFY_BASE_URL}/${topic}`, {
      method: "POST",
      body: JSON.stringify(state),
      headers: { Title: "StateUpdate", Tags: "update" },
    });
    return response.ok;
  } catch (error) {
    console.error("Cloud sync error:", error);
    return false;
  }
};

export const hitBuzzer = (gameCode, playerName, playerId, provider) => publishEvent(gameCode, {
  type: "BUZZER", player: playerName, playerId, time: Date.now(),
}, provider);

export const joinGame = (gameCode, playerName, playerId, attemptId, provider) => publishEvent(gameCode, {
  type: "JOIN", player: playerName, playerId, attemptId, time: Date.now(),
}, provider);

export const hitWiemLepiej = (gameCode, playerName, playerId, provider) => publishEvent(gameCode, {
  type: "WIEM_LEPIEJ", player: playerName, playerId, time: Date.now(),
}, provider);

export const submitBid = (gameCode, playerName, amount, playerId, provider) => {
  const parsedAmount = parseInt(amount, 10);
  if (!Number.isFinite(parsedAmount)) return Promise.resolve(false);
  return publishEvent(gameCode, {
    type: "BID", player: playerName, amount: parsedAmount, playerId, time: Date.now(),
  }, provider);
};

export const submitAnswer = (gameCode, playerName, answer, isConfirmed = false, eventId = null, playerId = null, provider) => publishEvent(gameCode, {
  type: "ANSWER", player: playerName, answer, isConfirmed, eventId, playerId, time: Date.now(),
}, provider);

export const acknowledgeAnswer = (gameCode, playerName, eventId, provider) => {
  if (!gameCode || !playerName || !eventId) return Promise.resolve(false);
  return publishEvent(gameCode, {
    type: "ANSWER_ACK", player: playerName, eventId, time: Date.now(),
  }, provider);
};

export const sendWheelControl = (gameCode, playerName, action, playerId, provider, extra = {}) => publishEvent(gameCode, {
  type: "WHEEL_CONTROL", player: playerName, action, playerId, time: Date.now(), ...extra,
}, provider);

export const submitBet = (gameCode, playerName, target, amount, betId, playerId, provider) => {
  const parsedAmount = parseInt(amount, 10);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return Promise.resolve(false);
  return publishEvent(gameCode, {
    type: "BET", player: playerName, target, amount: parsedAmount, betId, playerId, time: Date.now(),
  }, provider);
};

export const submitBettingBet = (gameCode, playerName, choice, playerId, provider) => publishEvent(gameCode, {
  type: "BETTING_BET", player: playerName, choice, playerId, time: Date.now(),
}, provider);

export const sendBrzytwa = (gameCode, playerName, playerId, provider) => publishEvent(gameCode, {
  type: "BRZYTWA", player: playerName, playerId, time: Date.now(),
}, provider);

export const sendAnswerPick = (gameCode, playerName, answer, playerId, provider) => publishEvent(gameCode, {
  type: "ANSWER_PICK", player: playerName, answer, playerId, time: Date.now(),
}, provider);

export const sendPlayerKick = (gameCode, playerName, provider, playerId = null) => publishEvent(gameCode, {
  type: "PLAYER_KICKED", player: playerName, playerId, time: Date.now(),
}, provider);

export const sendPing = (gameCode, playerName, playerId, provider) => publishEvent(gameCode, {
  type: "PING", player: playerName, playerId, time: Date.now(),
}, provider);

export const sendPickCategory = (gameCode, playerName, category, playerId, provider) => publishEvent(gameCode, {
  type: "PICK_CATEGORY", player: playerName, category, playerId, time: Date.now(),
}, provider);

export const sendPickAnswerer = (gameCode, playerName, target, playerId, provider) => publishEvent(gameCode, {
  type: "PICK_ANSWERER", player: playerName, target, playerId, time: Date.now(),
}, provider);

export const sendDuelPick = (gameCode, playerName, first, second, playerId, provider) => publishEvent(gameCode, {
  type: "DUEL_PICK", player: playerName, first, second, playerId, time: Date.now(),
}, provider);

export const concedeWiemLepiej = (gameCode, playerName, playerId, provider) => publishEvent(gameCode, {
  type: "WIEM_LEPIEJ_CONCEDE", player: playerName, playerId, time: Date.now(),
}, provider);

export const sendPlayerId = (gameCode, playerName, playerId, attemptId, provider) => {
  if (!gameCode || !playerName || !playerId) return Promise.resolve(false);
  return publishEvent(gameCode, {
    type: "PLAYER_ID", player: playerName, playerId, attemptId, time: Date.now(),
  }, provider);
};

export const sendJoinRejected = (gameCode, playerName, attemptId, provider) => {
  if (!gameCode || !playerName || !attemptId) return Promise.resolve(false);
  return publishEvent(gameCode, {
    type: "JOIN_REJECTED", player: playerName, attemptId, time: Date.now(),
  }, provider);
};

export const requestGameState = (gameCode, provider) => publishEvent(gameCode, {
  type: "STATE_REQUEST", time: Date.now(),
}, provider);

const listenForNtfy = (gameCode, topicPrefix, onMessage, onConnectionChange) => {
  if (!gameCode) return null;
  const eventSource = new EventSource(`${NTFY_BASE_URL}/${topicPrefix}-${gameCode.toLowerCase()}/sse`);
  eventSource.onopen = () => onConnectionChange(true);
  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data?.message) onMessage(JSON.parse(data.message));
    } catch {
      // Ignore ntfy keep-alive and non-JSON messages.
    }
  };
  eventSource.onerror = (error) => {
    console.error("ntfy connection error:", error);
    onConnectionChange(false);
  };
  return { close: () => eventSource.close() };
};

export const listenForGameState = (gameCode, onStateChange, onConnectionChange = () => {}, provider) => {
  if (getProvider(provider, gameCode) === "supabase") {
    const subscription = subscribeSupabase(gameCode, "game-state", onStateChange, onConnectionChange);
    if (subscription) requestGameState(gameCode, provider);
    return subscription;
  }
  return listenForNtfy(gameCode, "sz-state", onStateChange, onConnectionChange);
};

export const listenForEvents = (gameCode, onEvent, onConnectionChange = () => {}, provider) => {
  if (getProvider(provider, gameCode) === "supabase") {
    return subscribeSupabase(gameCode, "game-event", onEvent, onConnectionChange);
  }
  return listenForNtfy(gameCode, "sz-buzzer", onEvent, onConnectionChange);
};

export const clearBuzzers = async () => {
  // Events are transient; no queue is persisted by either backend.
};

// --- Udostępnianie quizów w chmurze ---
// Wymaga tabeli `shared_quizzes` (id text pk, data jsonb) z politykami
// RLS pozwalającymi anon insert/select - patrz README / instrukcja.
const SHARED_QUIZES_TABLE = "shared_quizzes";
const SHARE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const generateShareCode = () => {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  }
  return [...bytes].map((v) => SHARE_CODE_ALPHABET[v % SHARE_CODE_ALPHABET.length]).join("");
};

export const shareQuizToCloud = async (quiz) => {
  if (!supabase) return { ok: false, error: "Supabase nie jest skonfigurowany." };
  const code = generateShareCode();
  const { error } = await supabase
    .from(SHARED_QUIZES_TABLE)
    .insert({ id: code, data: quiz });
  if (error) {
    console.error("Quiz share error:", error);
    return { ok: false, error: error.message };
  }
  return { ok: true, code };
};

export const fetchSharedQuiz = async (code) => {
  if (!supabase) return { ok: false, error: "Supabase nie jest skonfigurowany." };
  const normalized = String(code || "").trim().toUpperCase();
  if (!normalized) return { ok: false, error: "Podaj kod quizu." };
  const { data, error } = await supabase
    .from(SHARED_QUIZES_TABLE)
    .select("data")
    .eq("id", normalized)
    .maybeSingle();
  if (error) {
    console.error("Quiz fetch error:", error);
    return { ok: false, error: error.message };
  }
  if (!data?.data) return { ok: false, error: "Nie znaleziono quizu o tym kodzie." };
  return { ok: true, quiz: data.data };
};
