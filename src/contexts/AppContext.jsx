import { createContext, useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import PropTypes from "prop-types";
import { defaultQuizzes } from "../data/defaultQuizzes";
import { ensureQuizIdentity } from "../utils/quizIdentity";
import { compactGameSnapshot, compactQuizLog, restoreQuizProgress } from "../utils/gameHistory";
import { isAnswerWindowOpen } from "../utils/answerWindow";
import { getQuizScoring, foreheadPointsFor } from "../utils/quizScoring";
import {
  acknowledgeAnswer,
  syncStateToCloud,
  listenForEvents,
  sendPlayerId,
  sendJoinRejected,
  sendPlayerKick,
  isSupabaseConfigured,
} from "../utils/cloudSync";

import { 
  saveGameState, 
  loadGameState, 
  saveCustomQuizzes, 
  loadCustomQuizzes,
  loadAppSettings,
  saveAppSettings
} from "../utils/quizStorage";

export const AppContext = createContext();

// Licytacja: oferta jest ważna tylko gdy jest wycofaniem (0) albo
// przewyższa najwyższą ofertę POZOSTAŁYCH graczy - remis jest niemożliwy.
const isValidAuctionBid = (bids, playerName, amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return false;
  if (num === 0) return true;
  const othersMax = Math.max(0, ...Object.entries(bids || {})
    .filter(([name]) => name !== playerName)
    .map(([, bid]) => Number(bid) || 0));
  return num > othersMax;
};

export const AppProvider = ({ children }) => {
  const navigate = useNavigate();

  // Core State
  const [customQuizzes, setCustomQuizzes] = useState(loadCustomQuizzes);
  const quizList = useMemo(() => [
    ...defaultQuizzes.map((quiz, index) => ensureQuizIdentity({ ...quiz, id: quiz.id || `default-${index + 1}` }, `default-${index + 1}`)),
    ...customQuizzes,
  ], [customQuizzes]);
  const [editingQuiz, setEditingQuiz] = useState(null);
  const [storageWarning, setStorageWarning] = useState(null);
  
  const [savedState] = useState(() => loadGameState() || {});
  const [gameSettings, setGameSettings] = useState(() => ({
    ...(savedState.gameSettings || {
    players: [],
    quiz: null,
    wiemLepiejLimit: 1
    }),
    quiz: savedState.gameSettings?.quiz
      ? ensureQuizIdentity(savedState.gameSettings.quiz, "saved-game")
      : null,
  }));
  const [scoreHistory, setScoreHistory] = useState(savedState.scoreHistory || []);
  const [quizLog, setQuizLog] = useState(() => compactQuizLog(savedState.quizLog, gameSettings.quiz));
  const [gameCode, setGameCode] = useState(null);
  const [onlineBackend, setOnlineBackend] = useState(() => (
    savedState.onlineBackend === "ntfy" ? "ntfy" : isSupabaseConfigured() ? "supabase" : "ntfy"
  ));
  const [isQuestionActive, setIsQuestionActive] = useState(savedState.isQuestionActive || false);
  const [selectedCategoryName, setSelectedCategoryName] = useState(savedState.selectedCategoryName || null);
  const [wheelRoundState, setWheelRoundState] = useState(savedState.wheelRoundState || null);
  const [undoPointer, setUndoPointer] = useState(savedState.undoPointer ?? (savedState.quizLog?.length ? savedState.quizLog.length - 1 : -1));

  // Volatile State
  const [buzzerQueue, setBuzzerQueue] = useState(savedState.buzzerQueue || []);
  const [auctionBids, setAuctionBids] = useState(savedState.auctionBids || {});
  const [playerAnswers, setPlayerAnswers] = useState(savedState.playerAnswers || {});
  const [auctionStage, setAuctionStage] = useState(savedState.auctionStage || 0);
  const [isAuctionTimerRunning, setIsAuctionTimerRunning] = useState(savedState.isAuctionTimerRunning || false);
  const [gameBets, setGameBets] = useState([]);
  const [bettingRound, setBettingRound] = useState(null);
  const [answerer, setAnswerer] = useState(null);
  const [brzytwaRemoved, setBrzytwaRemoved] = useState(null);
  const [brzytwaUsed, setBrzytwaUsed] = useState(false);
  const [brzytwaRequest, setBrzytwaRequest] = useState(null);
  const [foreheadQuestions, setForeheadQuestions] = useState(0);
  const [chooser, setChooser] = useState(null);
  const [chooserBuzzerMode, setChooserBuzzerMode] = useState(false);
  const chooserRef = useRef(chooser);
  chooserRef.current = chooser;
  const chooserBuzzerModeRef = useRef(chooserBuzzerMode);
  chooserBuzzerModeRef.current = chooserBuzzerMode;
  const [pendingPicks, setPendingPicks] = useState([]);
  const [answererChoice, setAnswererChoice] = useState(null);
  const [challengerChoice, setChallengerChoice] = useState(null);
  const [answerPickEvent, setAnswerPickEvent] = useState(null);
  // Odrzucone próby wyzwania WIEM LEPIEJ - powiadomienie tylko dla hosta.
  const [wiemLepiejRejectEvent, setWiemLepiejRejectEvent] = useState(null);
  const [duelPair, setDuelPair] = useState(null);
  // Wybór pary od wyznaczającego czeka na zatwierdzenie hosta i
  // trafia do selectów na ekranie hosta - pojedynek ustawia dopiero
  // kliknięcie "USTAW POJEDYNEK".
  const [duelDraftPair, setDuelDraftPair] = useState(null);
  // Kołowa: runda naokoło - kolejka graczy, odpadli w kolejności
  // odpadania i indeks aktualnie odpowiadającego.
  const [circleRound, setCircleRound] = useState(null);
  const [blockedAnswerer, setBlockedAnswerer] = useState(null);
  const [auctionPassivePenalized, setAuctionPassivePenalized] = useState([]);
  const [wiemLepiejChallenge, setWiemLepiejChallenge] = useState(null);
  const [wiemLepiejConcedeRequest, setWiemLepiejConcedeRequest] = useState(null);
  const [showAnswer, setShowAnswer] = useState(savedState.showAnswer || false);
  const [currentQuestionData, setCurrentQuestionData] = useState(null);
  // Host może wymusić tryb buzzera "pierwszy wygrywa" na aktywnym
  // pytaniu, gdy normalnie pytanie jest w trybie wyboru odpowiadającego.
  const [buzzerOverride, setBuzzerOverride] = useState(null);
  const currentQuestionDataRef = useRef(currentQuestionData);
  currentQuestionDataRef.current = currentQuestionData;
  // Refy dla wartości czytanych w handlerze eventów - dzięki nim subskrypcja
  // online nie musi się przebudowywać przy każdej zmianie pytania/kategorii.
  const gameSettingsRef = useRef(gameSettings);
  gameSettingsRef.current = gameSettings;
  const auctionBidsRef = useRef(auctionBids);
  auctionBidsRef.current = auctionBids;
  const isQuestionActiveRef = useRef(isQuestionActive);
  isQuestionActiveRef.current = isQuestionActive;
  const questionOpenedAtRef = useRef(null);
  const questionBuzzersRef = useRef([]);
  const correctBuzzesRef = useRef([]);
  const selectedCategoryNameRef = useRef(selectedCategoryName);
  selectedCategoryNameRef.current = selectedCategoryName;
  const answererRef = useRef(answerer);
  answererRef.current = answerer;
  const wiemLepiejChallengeRef = useRef(wiemLepiejChallenge);
  wiemLepiejChallengeRef.current = wiemLepiejChallenge;
  const addToLogRef = useRef(null);
  const playerLastSeenRef = useRef({});
  const joinInFlightRef = useRef(new Set());
  const wiemLepiejUsedThisQuestionRef = useRef(false);
  const PLAYER_ONLINE_MS = 60000;
  const cloudStateRef = useRef(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isResultsPinned, setIsResultsPinned] = useState(false);
  const [isLogsPinned, setIsLogsPinned] = useState(false);
  const [wheelControlEvent, setWheelControlEvent] = useState(null);

  const defaultAppSettings = {
    themeMode: "colorful", // colorful | simple
    fontSize: 100,
    soundEffects: true,
    focusMode: false,
    boardScale: "normal", // compact | normal | large | extraLarge
    logVisibility: "normal" // normal | hidden
  };
  const [appSettings, setAppSettings] = useState(() => ({
    ...defaultAppSettings,
    ...loadAppSettings()
  }));
  const appSettingsRef = useRef(appSettings);
  appSettingsRef.current = appSettings;

  // Dźwięki odtwarzane na ekranie hosta (buzzer, wiem lepiej).
  const playHostSound = useCallback((file) => {
    if (appSettingsRef.current?.soundEffects === false) return;
    try {
      const audio = new Audio(`/usable/${file}`);
      audio.play().catch(() => {});
    } catch { /* ignoruj błędy audio */ }
  }, []);

  const generateGameCode = useCallback((backend = onlineBackend) => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const randomBytes = new Uint8Array(6);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(randomBytes);
    } else {
      randomBytes.forEach((_, index) => { randomBytes[index] = Math.floor(Math.random() * 256); });
    }
    const backendPrefix = backend === "supabase" ? "S" : "N";
    const code = `${backendPrefix}${[...randomBytes].map((value) => alphabet[value % alphabet.length]).join("")}`;
    setGameCode(code);
    return code;
  }, [onlineBackend]);

  const toggleWiemLepiej = useCallback(() => {
    setGameSettings(prev => ({ ...prev, wiemLepiejLimit: prev.wiemLepiejLimit > 0 ? 0 : 1 }));
  }, []);

  useEffect(() => {
    const saved = saveCustomQuizzes(customQuizzes);
    setStorageWarning((current) => saved
      ? (current?.key === "custom-quizzes" ? null : current)
      : { key: "custom-quizzes", message: "Nie udało się zapisać biblioteki quizów w tej przeglądarce." });
  }, [customQuizzes]);

  useEffect(() => {
    const saved = saveAppSettings(appSettings);
    setStorageWarning((current) => saved
      ? (current?.key === "settings" ? null : current)
      : { key: "settings", message: "Nie udało się zapisać ustawień w tej przeglądarce." });
    document.documentElement.style.setProperty("--app-font-size", `${appSettings.fontSize}%`);
  }, [appSettings]);

  // Zapis do localStorage - bez currentQuestionData, który zmienia się co sekundę
  // razem z odliczaniem timera i nie jest częścią zapisywanego stanu.
  useEffect(() => {
    const saved = saveGameState({
      isQuestionActive,
      gameSettings,
      scoreHistory,
      quizLog,
      gameCode,
      onlineBackend,
      selectedCategoryName,
      wheelRoundState,
      undoPointer,
      buzzerQueue,
      auctionBids,
      playerAnswers,
      auctionStage,
      isAuctionTimerRunning,
      showAnswer,
    });
    setStorageWarning((current) => saved
      ? (current?.key === "game-state" ? null : current)
      : { key: "game-state", message: "Nie udało się zapisać stanu gry. Wyeksportuj kopię, zanim zamkniesz stronę." });
  }, [isQuestionActive, gameSettings, scoreHistory, quizLog, gameCode, onlineBackend, selectedCategoryName, wheelRoundState, undoPointer, buzzerQueue, auctionBids, playerAnswers, auctionStage, isAuctionTimerRunning, showAnswer]);

  // Synchronizacja z chmurą - currentQuestionData jest tu potrzebne w payloadzie
  // (remainingSeconds, acceptingAnswers) i aktualizuje się co sekundę, dlatego
  // ma własny efekt z debounce 500ms.
  useEffect(() => {
    if (!gameCode) return;

    const activeCategory = gameSettings.quiz?.categories?.find(c => c.name === selectedCategoryName);
    const activeQuestion = activeCategory?.list?.find(q => !q.done);
    // Buzzer "kto pierwszy, ten lepszy" jest właściwością kategorii
    // (pytanie tylko fallback dla starych quizów; "none" = brak ustawienia).
    const questionBuzzerMode = buzzerOverride
      || ((activeCategory?.buzzerMode && activeCategory.buzzerMode !== "none")
        ? activeCategory.buzzerMode
        : (activeQuestion?.buzzerMode || "none"));
    // Gdy picker "KTO ODPOWIADA?" jest aktywny, pytanie jest ukryte przed graczami.
    // Wyjątek: pytanie z buzzerem "first" - odpowiadają wszyscy, więc
    // pytanie i odpowiedzi muszą być widoczne od razu.
    const answererPickPending = gameSettings.quiz?.answererMode !== "buzzer"
      && ["standard", "illustrated", "forehead", "album"].includes(activeCategory?.type)
      && questionBuzzerMode !== "first"
      && !answerer
      && !(bettingRound && !bettingRound.settled);

    const timeoutId = setTimeout(() => {
      const state = {
        isQuestionActive,
        players: gameSettings.players.map(p => ({ name: p.name, points: p.points, wiemLepiejUsed: p.wiemLepiejUsed, approved: p.approved !== false, wheelPoints: Number(p.wheelPoints) || 0, wheelWins: Number(p.wheelWins) || 0 })),
        wiemLepiejLimit: gameSettings.wiemLepiejLimit,
        isAuction: activeCategory?.type === "auction",
        isWheel: activeCategory?.type === "wheel",
        isWriting: activeCategory?.type === "openAnswer",
        inputMethod: activeQuestion?.inputMethod || "typing",
        isBiddingClosed: isAuctionTimerRunning || auctionStage === 3,
        auctionBids: auctionBids,
        auctionStage: auctionStage,
        bets: gameBets,
        bettingRound: bettingRound,
        answerer: answerer,
        answererChoice: answererChoice,
        challengerChoice: challengerChoice,
        // Kolejka buzerów dla graczy: dźwięk i ranking "kto pierwszy".
        buzzerQueue: (buzzerQueue || []).map((b) => ({ player: b.player })),
        blockedAnswerer: blockedAnswerer,
        brzytwaRemoved: brzytwaRemoved,
        brzytwaUsed: brzytwaUsed,
        foreheadQuestions: foreheadQuestions,
        scoring: gameSettings.quiz?.scoring || null,
        brzytwaEnabled: gameSettings.quiz?.brzytwaEnabled !== false,
        answerRevealed: showAnswer,
        chooser: chooser,
        chooserBuzzer: chooserBuzzerMode,
        pendingPicks: pendingPicks,
        answererMode: gameSettings.quiz?.answererMode || "pick",
        duelPair: duelPair,
        wiemLepiejChallenge: wiemLepiejChallenge,
        wiemLepiejLocked: wiemLepiejUsedThisQuestionRef.current,
        categories: (gameSettings.quiz?.categories || []).map((c) => ({
          name: c.name,
          type: c.type,
          buzzerMode: c.buzzerMode || "none",
          // Flagi na ikony kategorii u graczy - pełna lista pytań nie jest
          // synchronizowana, więc liczymy je tutaj po stronie hosta.
          usesBuzzer: (c.buzzerMode != null && c.buzzerMode !== "none")
            || (c.list || []).some((q) => q && q.buzzerMode && q.buzzerMode !== "none"),
          hasSound: Boolean(c.sound)
            || (c.list || []).some((q) => q && typeof q.sound === "string" && q.sound.trim().length > 0),
          hasVariants: (c.list || []).some((q) => q && Array.isArray(q.answers) && q.answers.length > 0),
          remainingQuestions: (c.list || []).filter((q) => q && !q.done).length,
        })),
        currentQuestion: isQuestionActive ? selectedCategoryName : null,
        // correctAnswer jest potrzebne hostowi (BRZYTWA), ale nie może
        // trafić do graczy przed ujawnieniem odpowiedzi.
        questionData: isQuestionActive && currentQuestionData && !answererPickPending
          ? { ...currentQuestionData, correctAnswer: undefined }
          : null,
        // Odpowiedzi pisemne graczy są prywatne - synchronizujemy je
        // dopiero po POKAŻ ODPOWIEDŹ, bez metadanych eventów.
        playerAnswers: showAnswer && activeCategory?.type === "openAnswer"
          ? Object.fromEntries(Object.entries(playerAnswers).map(([n, a]) => [n, { answer: a.answer }]))
          : {},
        // Koło fortuny: telefon gracza pokazuje hasło i pozwala
        // aktywnemu graczowi klikać litery / kupować samogłoski / kręcić.
        wheel: activeCategory?.type === "wheel" && isQuestionActive
          ? (() => {
              const wheelKey = `${activeCategory.name}:${activeQuestion?.no ?? (activeQuestion?.correctAnswer?.[0] || "")}`;
              const round = wheelRoundState?.questionKey === wheelKey ? wheelRoundState : null;
              return {
                turnPlayer: gameSettings.players[round?.currentPlayerIndex ?? 0]?.name || null,
                phrase: activeQuestion?.correctAnswer?.[0] || "",
                guessedLetters: round?.guessedLetters || [],
                roundPoints: round?.roundPoints || {},
                wheelValue: round?.wheelValue ?? null,
                isWheelOpen: Boolean(round?.isWheelOpen),
                spinPhase: round?.spinPhase || "idle",
                vowelCost: activeQuestion?.vowelCost ?? activeCategory?.vowelCost ?? 1,
              };
            })()
          : null,
        // Kołowa: kolejka, odpadli i aktualnie odpowiadający.
        circle: activeCategory?.type === "circle" && isQuestionActive && circleRound
          ? {
              order: circleRound.order,
              eliminated: circleRound.eliminated,
              current: circleRound.order[circleRound.currentIndex] || null,
            }
          : null,
      };
      cloudStateRef.current = state;
      syncStateToCloud(gameCode, state, onlineBackend);
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [isQuestionActive, gameSettings, scoreHistory, quizLog, gameCode, onlineBackend, selectedCategoryName, currentQuestionData, wheelRoundState, undoPointer, buzzerQueue, auctionBids, playerAnswers, auctionStage, isAuctionTimerRunning, showAnswer, gameBets, bettingRound, answerer, answererChoice, challengerChoice, blockedAnswerer, brzytwaRemoved, brzytwaUsed, foreheadQuestions, chooser, chooserBuzzerMode, buzzerOverride, pendingPicks, duelPair, circleRound, wiemLepiejChallenge]);

  useEffect(() => {
    let eventSource = null;
    if (gameCode) {
      const subscribedAt = Date.now();
      eventSource = listenForEvents(gameCode, (eventData) => {
        const eventTime = Number(eventData?.time);
        if (Number.isFinite(eventTime) && eventTime < subscribedAt) return;

        // Tylko zatwierdzeni gracze z listy mogą wywoływać akcje w grze,
        // a event musi nieść playerId zgodny z wydanym przez hosta.
        // JOIN i STATE_REQUEST są zwolnione - nowi gracze muszą widzieć stan,
        // żeby wiedzieć, że czekają na zatwierdzenie.
        const senderName = eventData.player;
        const isOpenEvent = eventData.type === "JOIN" || eventData.type === "STATE_REQUEST" || !senderName;
        if (!isOpenEvent) {
          const sender = gameSettingsRef.current.players.find(
            (p) => p.name.toLowerCase() === String(senderName).toLowerCase()
          );
          // PING wymaga ważnego playerId, ale przechodzi też dla oczekujących -
          // inaczej pending gracze nie mieliby heartbeat i dzieliliby nicki.
          if (!sender || (sender.approved === false && eventData.type !== "PING")) return;
          if (!sender.playerId || eventData.playerId !== sender.playerId) return;
        }

        if (eventData.type === "PING") {
          const pingName = String(eventData.player || "").trim().toLowerCase();
          if (pingName) playerLastSeenRef.current[pingName] = Date.now();
        } else if (eventData.type === "STATE_REQUEST") {
          if (cloudStateRef.current) syncStateToCloud(gameCode, cloudStateRef.current, onlineBackend);
        } else if (eventData.type === "BUZZER") {
          playHostSound("buzzer.mp3");
          // Tryb "kto pierwszy, ten lepszy" dla wyznaczenia pierwszego
          // gracza: gdy nie ma jeszcze wyznaczającego i pytanie nie jest
          // aktywne, pierwszy buzzer zostaje wyznaczającym.
          if (chooserBuzzerModeRef.current && !isQuestionActiveRef.current && eventData.player) {
            setChooserBuzzerMode(false);
            setChooser(eventData.player);
            setBlockedAnswerer(null);
            addToLogRef.current?.({ type: "ANSWERER_PICK", description: `Kto pierwszy, ten lepszy: ${eventData.player} zostaje wyznaczającym` });
            return;
          }
          const pickTypes = ["standard", "illustrated", "forehead", "album"];
          const catType = gameSettingsRef.current.quiz?.categories?.find(c => c.name === selectedCategoryNameRef.current)?.type;
          const buzzerMode = currentQuestionDataRef.current?.buzzerMode || "none";
          const buzzerBlocked = gameSettingsRef.current.quiz?.answererMode !== "buzzer"
            && pickTypes.includes(catType)
            && buzzerMode === "none";
          if (isQuestionActiveRef.current && !buzzerBlocked) {
            const buzzerName = String(eventData.player || "").toLowerCase();
            if (!questionBuzzersRef.current.some((b) => b.player.toLowerCase() === buzzerName)) {
              questionBuzzersRef.current = [...questionBuzzersRef.current, {
                player: eventData.player,
                responseMs: Math.max(0, Date.now() - (questionOpenedAtRef.current || Date.now())),
              }];
            }
          }
          if (buzzerMode === "first" && !answererRef.current && questionBuzzersRef.current.length === 1 && eventData.player) {
            setAnswerer(eventData.player);
            addToLogRef.current?.({ type: "ANSWERER_PICK", description: `Kto pierwszy, ten lepszy: ${eventData.player}` });
          }
          setBuzzerQueue(prev => {
            if (prev.some(b => b.player.toLowerCase() === eventData.player.toLowerCase())) return prev;
            return [...prev, eventData];
          });
        } else if (eventData.type === "BID") {
          const bidName = String(eventData.player || "");
          const bidAmount = Number(eventData.amount);
          if (!bidName || !Number.isFinite(bidAmount)) return;
          if (!isValidAuctionBid(auctionBidsRef.current, bidName, bidAmount)) return;
          setAuctionBids(prev => isValidAuctionBid(prev, bidName, bidAmount)
            ? { ...prev, [bidName]: bidAmount }
            : prev);
          setAuctionStage(0);
        } else if (eventData.type === "ANSWER") {
          const canAcceptAnswer = isAnswerWindowOpen({
            isQuestionActive: isQuestionActiveRef.current,
            isWriting: gameSettingsRef.current.quiz?.categories?.find(category => category.name === selectedCategoryNameRef.current)?.type === "openAnswer",
            questionData: currentQuestionDataRef.current,
          });
          if (eventData.isConfirmed && !canAcceptAnswer) return;
          setPlayerAnswers(prev => ({ 
            ...prev, 
            [eventData.player]: {
              answer: eventData.answer,
              isConfirmed: eventData.isConfirmed,
              eventId: eventData.eventId || null,
              receivedAt: eventData.isConfirmed ? Date.now() : null,
            }
          }));
          if (eventData.isConfirmed && eventData.eventId && canAcceptAnswer) {
            acknowledgeAnswer(gameCode, eventData.player, eventData.eventId, onlineBackend);
          }
        } else if (eventData.type === "WHEEL_CONTROL") {
          setWheelControlEvent({ ...eventData, id: `${eventData.player}-${eventData.action}-${eventData.time}` });
        } else if (eventData.type === "BET") {
          const bettor = String(eventData.player || "").trim();
          const target = String(eventData.target || "").trim();
          const amount = Number(eventData.amount);
          const betId = String(eventData.betId || "").trim();
          if (!bettor || !target || bettor.toLowerCase() === target.toLowerCase()) return;
          if (!Number.isInteger(amount) || amount <= 0 || amount > 100 || !betId) return;
          const rosterNames = new Set(gameSettingsRef.current.players.map((p) => p.name.toLowerCase()));
          if (!rosterNames.has(bettor.toLowerCase()) || !rosterNames.has(target.toLowerCase())) return;
          setGameBets(prev => {
            if (prev.some((bet) => bet.id === betId)) return prev;
            if (prev.some((bet) => bet.bettor.toLowerCase() === bettor.toLowerCase() && bet.status === "pending")) return prev;
            return [...prev, { id: betId, bettor, target, amount, status: "pending", questionKey: selectedCategoryNameRef.current || null }];
          });
        } else if (eventData.type === "BETTING_BET") {
          const bettor = String(eventData.player || "").trim();
          const choice = eventData.choice === "yes" || eventData.choice === "no" ? eventData.choice : null;
          if (!bettor || !choice) return;
          setBettingRound(prev => {
            if (!prev || prev.revealed || prev.settled || !prev.answerer) return prev;
            if (bettor.toLowerCase() === prev.answerer.toLowerCase()) return prev;
            if (prev.bets[bettor.toLowerCase()]) return prev;
            return { ...prev, bets: { ...prev.bets, [bettor.toLowerCase()]: choice } };
          });
        } else if (eventData.type === "PICK_CATEGORY") {
          const cat = String(eventData.category || "").trim();
          if (cat) setPendingPicks(prev => [...prev, { kind: "category", player: senderName, value: cat, nonce: Date.now() }]);
        } else if (eventData.type === "PICK_ANSWERER") {
          const target = String(eventData.target || "").trim();
          if (target) setPendingPicks(prev => [...prev, { kind: "answerer", player: senderName, value: target, nonce: Date.now() }]);
        } else if (eventData.type === "DUEL_PICK") {
          const first = String(eventData.first || "").trim();
          const second = String(eventData.second || "").trim();
          if (first && second && first !== second) setPendingPicks(prev => [...prev, { kind: "duel", player: senderName, value: [first, second], nonce: Date.now() }]);
        } else if (eventData.type === "ANSWER_PICK") {
          // Odpowiadający i challenger wyzwania WIEM LEPIEJ wskazują
          // odpowiedź RÓWNOLEGLE - host tylko dostaje powiadomienie,
          // a ocenia dopiero po pokazaniu poprawnej odpowiedzi.
          const picked = String(eventData.answer || "").trim();
          const currentAnswers = Array.isArray(currentQuestionDataRef.current?.answers)
            ? currentQuestionDataRef.current.answers : [];
          const activeChallenge = wiemLepiejChallengeRef.current;
          const isChallengerPick = Boolean(activeChallenge)
            && activeChallenge.stage !== "challengerTurn"
            && activeChallenge.challenger
            && senderName.toLowerCase() === String(activeChallenge.challenger).toLowerCase();
          // W turze challengera wyzywający jest już `answerer` - jego wybór
          // musi iść do challengerChoice, nie nadpisywać wyboru odpowiadającego.
          const isChallengerTurnPick = Boolean(activeChallenge)
            && activeChallenge.stage === "challengerTurn"
            && activeChallenge.challenger
            && senderName.toLowerCase() === String(activeChallenge.challenger).toLowerCase();
          if (picked && currentAnswers.includes(picked)) {
            if (isChallengerTurnPick) {
              setChallengerChoice(picked);
              setAnswerPickEvent({ player: senderName, answer: picked, target: "challenger", nonce: Date.now() });
            } else if (answererRef.current
              && senderName.toLowerCase() === answererRef.current.toLowerCase()) {
              setAnswererChoice(picked);
              setAnswerPickEvent({ player: senderName, answer: picked, target: "answerer", nonce: Date.now() });
            } else if (isChallengerPick) {
              setChallengerChoice(picked);
              setAnswerPickEvent({ player: senderName, answer: picked, target: "challenger", nonce: Date.now() });
            }
          }
        } else if (eventData.type === "WIEM_LEPIEJ_CONCEDE") {
          const conceder = String(eventData.player || "").trim();
          if (conceder && answererRef.current && conceder.toLowerCase() === answererRef.current.toLowerCase()) {
            setWiemLepiejConcedeRequest({ name: conceder, nonce: Date.now() });
          }
        } else if (eventData.type === "BRZYTWA") {
          const userName = String(eventData.player || "").trim();
          if (!userName) return;
          setBrzytwaRequest({ name: userName, nonce: Date.now() });
        } else if (eventData.type === "WIEM_LEPIEJ") {
          const wlName = String(eventData.player || "").trim();
          const wlCatType = gameSettingsRef.current.quiz?.categories
            ?.find((c) => c.name === selectedCategoryNameRef.current)?.type;
          // Tylko jedno wyzwanie na pytanie, nigdy od odpowiadającego i tylko
          // w dozwolonych kategoriach (nie licytacja/koło/pojedynak/forehead).
          const rejectReason = !wlName ? "brak gracza"
            : gameSettingsRef.current.quiz?.answererMode === "buzzer" ? "tryb buzzer"
            : !["standard", "illustrated", "album", "openAnswer"].includes(wlCatType) ? "kategoria nie obsługuje wyzwań"
            : !answererRef.current ? "brak odpowiadającego"
            : wlName.toLowerCase() === answererRef.current.toLowerCase() ? "odpowiadający nie może wyzywać"
            : wiemLepiejUsedThisQuestionRef.current ? "wyzwanie już było w tym pytaniu"
            : null;
          const canChallenge = !rejectReason;
          if (canChallenge) {
            playHostSound("wiemlepiej.mp3");
            wiemLepiejUsedThisQuestionRef.current = true;
            setWiemLepiejChallenge({ challenger: wlName });
            setGameSettings(prev => {
              const playerIndex = prev.players.findIndex(p => p.name.toLowerCase() === wlName.toLowerCase());
              if (playerIndex !== -1) {
                const updatedPlayers = [...prev.players];
                const currentUsed = updatedPlayers[playerIndex].wiemLepiejUsed || 0;
                if (currentUsed < (prev.wiemLepiejLimit || 1)) {
                    updatedPlayers[playerIndex] = { ...updatedPlayers[playerIndex], wiemLepiejUsed: currentUsed + 1 };
                    return { ...prev, players: updatedPlayers };
                }
              }
              return prev;
            });
          } else if (wlName) {
            setWiemLepiejRejectEvent({ player: wlName, reason: rejectReason, nonce: Date.now() });
          }
        } else if (eventData.type === "JOIN") {
          const joinName = String(eventData.player || "").trim();
          if (!joinName) return;
          const normalizedJoinName = joinName.toLowerCase();
          // lastSeen czytany PRZED aktualizacją - inaczej JOIN zawsze wygląda
          // na "świeży" i ścieżka zwalniania nicku nigdy by nie zadziałała.
          const prevLastSeen = playerLastSeenRef.current[normalizedJoinName] || 0;
          playerLastSeenRef.current[normalizedJoinName] = Date.now();
          // Dwa JOIN-y w tym samym ticku (np. dwie osoby naraz z tym samym
          // nowym nickiem) nie mogą utworzyć dwóch wpisów oczekujących -
          // gameSettingsRef aktualizuje się dopiero przy renderze.
          if (joinInFlightRef.current.has(normalizedJoinName)) {
            sendJoinRejected(gameCode, joinName, eventData.attemptId, onlineBackend);
            return;
          }
          joinInFlightRef.current.add(normalizedJoinName);
          setTimeout(() => joinInFlightRef.current.delete(normalizedJoinName), 2000);
          const existing = gameSettingsRef.current.players.find(
            (p) => p.name.toLowerCase() === normalizedJoinName
          );
          const generatePlayerId = () =>
            globalThis.crypto?.randomUUID?.()
            || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

          if (!existing) {
            // Nowy gracz dołącza jako oczekujący - host musi go zatwierdzić.
            const playerId = generatePlayerId();
            setGameSettings(prev => ({
              ...prev,
              players: [...prev.players, { name: joinName, points: 0, wiemLepiejUsed: 0, connected: true, approved: false, playerId }]
            }));
            sendPlayerId(gameCode, joinName, playerId, eventData.attemptId, onlineBackend);
          } else if (existing.playerId && eventData.playerId === existing.playerId) {
            // Reconnect znanego gracza - odświeżamy połączenie i ponawiamy playerId.
            setGameSettings(prev => ({
              ...prev,
              players: prev.players.map((p) =>
                p.name.toLowerCase() === normalizedJoinName ? { ...p, connected: true } : p
              )
            }));
            sendPlayerId(gameCode, existing.name, existing.playerId, eventData.attemptId, onlineBackend);
          } else if (!existing.playerId) {
            // Pierwsze zdalne dołączenie pod nickiem dodanym przez hosta -
            // gracz ląduje jako oczekujący, host zatwierdza (nie ma auto-akceptacji
            // samego faktu, że nick jest na liście).
            const playerId = generatePlayerId();
            setGameSettings(prev => ({
              ...prev,
              players: prev.players.map((p) =>
                p.name.toLowerCase() === normalizedJoinName
                  ? { ...p, connected: true, approved: false, playerId }
                  : p
              )
            }));
            sendPlayerId(gameCode, existing.name, playerId, eventData.attemptId, onlineBackend);
          } else {
            const isStale = Date.now() - prevLastSeen > PLAYER_ONLINE_MS;
            if (isStale) {
              // Gracz jest nieaktywny (brak PING > 60 s) - nick jest zwalniany.
              // Nowy gracz dostaje pending + nowy playerId; stary ex-dowód
              // tożsamości przepada, host zatwierdza jak przy każdym nowym JOIN.
              const playerId = generatePlayerId();
              const oldPlayerId = existing.playerId;
              setGameSettings(prev => ({
                ...prev,
                players: prev.players.map((p) =>
                  p.name.toLowerCase() === normalizedJoinName
                    ? { ...p, connected: true, approved: false, playerId }
                    : p
                )
              }));
              sendPlayerId(gameCode, existing.name, playerId, eventData.attemptId, onlineBackend);
              // Stare urządzenie dostaje kick z jego playerId - nie myli się
              // z nowym właścicielem nicku (ten sam nick, inne id).
              sendPlayerKick(gameCode, existing.name, onlineBackend, oldPlayerId);
              addToLogRef.current?.({
                type: "PLAYER_REJOIN",
                description: `${existing.name} dołączył ponownie po rozłączeniu - oczekuje na zatwierdzenie`
              });
            } else {
              // JOIN z niepasującym playerId od aktywnego gracza -
              // prawdopodobnie podszywanie się pod cudzy nick.
              sendJoinRejected(gameCode, joinName, eventData.attemptId, onlineBackend);
            }
          }
        }
      }, undefined, onlineBackend);
    }
    return () => { if (eventSource) eventSource.close(); };
  }, [gameCode, onlineBackend, playHostSound]);

  // Oznaczanie graczy bez PING-a jako rozłączonych (co 15 s).
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setGameSettings(prev => {
        let changed = false;
        const players = prev.players.map((p) => {
          const lastSeen = playerLastSeenRef.current[p.name.toLowerCase()] || 0;
          const online = now - lastSeen <= PLAYER_ONLINE_MS;
          if (online && p.connected === false) { changed = true; return { ...p, connected: true }; }
          if (!online && p.connected !== false) { changed = true; return { ...p, connected: false }; }
          return p;
        });
        return changed ? { ...prev, players } : prev;
      });
    }, 15000);
    return () => clearInterval(id);
  }, []);

  const cloneSnapshot = useCallback((state) => {
    return compactGameSnapshot(state);
  }, []);

  const getGameSnapshot = useCallback((overrides = {}) => {
    const base = {
      gameSettings,
      scoreHistory,
      isQuestionActive,
      selectedCategoryName,
      wheelRoundState,
      showAnswer,
      isAudioPlaying: false,
      buzzerQueue,
      auctionBids,
      playerAnswers,
      auctionStage,
      isAuctionTimerRunning,
      ...overrides,
    };
    return cloneSnapshot(base);
  }, [
    gameSettings,
    scoreHistory,
    isQuestionActive,
    selectedCategoryName,
    wheelRoundState,
    showAnswer,
    buzzerQueue,
    auctionBids,
    playerAnswers,
    auctionStage,
    isAuctionTimerRunning,
    cloneSnapshot
  ]);

  const applyGameSnapshot = useCallback((snapshot) => {
    if (!snapshot) return;
    const snapshotSettings = snapshot.gameSettings || { players: [], quiz: null, wiemLepiejLimit: 1 };
    const snapshotQuiz = snapshotSettings.quiz || gameSettings.quiz;
    const completedIds = new Set(snapshot.completedQuestionIds || []);
    const restoredQuiz = snapshotQuiz && snapshot.completedQuestionIds
      ? restoreQuizProgress(snapshotQuiz, [...completedIds])
      : snapshotQuiz;
    setGameSettings({ ...snapshotSettings, quiz: restoredQuiz || null });
    setScoreHistory(snapshot.scoreHistory || []);
    setIsQuestionActive(Boolean(snapshot.isQuestionActive));
    setSelectedCategoryName(snapshot.selectedCategoryName || null);
    setWheelRoundState(snapshot.wheelRoundState || null);
    setShowAnswer(Boolean(snapshot.showAnswer));
    setIsAudioPlaying(false);
    setBuzzerQueue(snapshot.buzzerQueue || []);
    setAuctionBids(snapshot.auctionBids || {});
    setPlayerAnswers(snapshot.playerAnswers || {});
    setAuctionStage(snapshot.auctionStage || 0);
    setIsAuctionTimerRunning(Boolean(snapshot.isAuctionTimerRunning));
  }, [gameSettings.quiz]);

  const addToLog = useCallback((entry, snapshots = {}) => {
    const before = cloneSnapshot(snapshots.before || getGameSnapshot());
    const after = cloneSnapshot(snapshots.after || getGameSnapshot());
    const newEntry = {
      ...entry,
      before,
      after,
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    setQuizLog(prev => {
      const newLog = prev.slice(0, undoPointer + 1);
      return [...newLog, newEntry];
    });
    setUndoPointer(prev => prev + 1);
  }, [cloneSnapshot, getGameSnapshot, undoPointer]);
  addToLogRef.current = addToLog;

  const recordWheelRoundAction = useCallback((nextWheelRoundState, description, pointsChange = null) => {
    // gameSettingsRef może być nowszy niż closure gameSettings — np. gdy
    // dwie akcje koła następują w tej samej klatce.
    const currentSettings = gameSettingsRef.current || gameSettings;
    const before = getGameSnapshot({ gameSettings: currentSettings });
    const updates = Array.isArray(pointsChange?.updates)
      ? pointsChange.updates
      : (pointsChange ? [pointsChange] : []);
    const hasUpdates = updates.some((update) => currentSettings.players[update.playerIndex]);
    const nextGameSettings = hasUpdates
      ? {
        ...currentSettings,
        players: currentSettings.players.map((player, index) => {
          const update = updates.find((u) => u.playerIndex === index);
          return update
            ? { ...player, points: player.points + (Number(update.delta) || 0), ...(update.extra || {}) }
            : player;
        }),
      }
      : currentSettings;
    const after = getGameSnapshot({ wheelRoundState: nextWheelRoundState, gameSettings: nextGameSettings });
    if (nextGameSettings !== currentSettings) {
      // Sync ref, żeby kolejna akcja w tej samej klatce nie liczyła
      // z nieaktualnego gameSettings i nie nadpisała tej aktualizacji.
      gameSettingsRef.current = nextGameSettings;
      setGameSettings(nextGameSettings);
    }
    setWheelRoundState(nextWheelRoundState);
    addToLog({ type: "WHEEL_ROUND_ACTION", description }, { before, after });
  }, [addToLog, gameSettings, getGameSnapshot]);

  // Atomowe akcje gry z automatycznym i pewnym zapisem migawek
  const openCategory = useCallback((categoryName) => {
    const before = getGameSnapshot();
    const after = getGameSnapshot({
      isQuestionActive: true,
      selectedCategoryName: categoryName,
      showAnswer: false,
      playerAnswers: {},
      auctionBids: {},
      auctionStage: 0,
      isAuctionTimerRunning: false
    });
    setIsQuestionActive(true);
    setSelectedCategoryName(categoryName);
    setShowAnswer(false);
    setPlayerAnswers({});
    setCurrentQuestionData(null);
    setBuzzerOverride(null);
    setGameBets([]);
    setBettingRound(null);
    setAnswerer(null);
    setAnswererChoice(null);
    setChallengerChoice(null);
    wiemLepiejUsedThisQuestionRef.current = false;
    setPendingPicks([]);
    setDuelPair(null);
    setDuelDraftPair(null);
    setCircleRound(null);
    setWiemLepiejChallenge(null);
    setBrzytwaRemoved(null);
    setBrzytwaUsed(false);
    setForeheadQuestions(0);
    setAuctionBids({});
    setAuctionStage(0);
    setIsAuctionTimerRunning(false);
    setAuctionPassivePenalized([]);
    questionOpenedAtRef.current = Date.now();
    questionBuzzersRef.current = [];
    correctBuzzesRef.current = [];
    wiemLepiejUsedThisQuestionRef.current = false;
    addToLog({ 
      type: "QUESTION_OPENED", 
      categoryName,
      description: `Otwarto kategorię: ${categoryName}` 
    }, { before, after });
  }, [getGameSnapshot, addToLog]);

  const closeCategory = useCallback((categoryName) => {
    const catName = categoryName || selectedCategoryName;
    const before = getGameSnapshot();
    const after = getGameSnapshot({
      isQuestionActive: false,
      selectedCategoryName: null,
      showAnswer: false,
      playerAnswers: {}
    });
    setIsQuestionActive(false);
    setSelectedCategoryName(null);
    setShowAnswer(false);
    setPlayerAnswers({});
    setCurrentQuestionData(null);
    setBuzzerOverride(null);
    setGameBets([]);
    setBettingRound(null);
    setAnswerer(null);
    setAnswererChoice(null);
    setChallengerChoice(null);
    wiemLepiejUsedThisQuestionRef.current = false;
    setPendingPicks([]);
    setDuelPair(null);
    setDuelDraftPair(null);
    setCircleRound(null);
    setWiemLepiejChallenge(null);
    setBrzytwaRemoved(null);
    setBrzytwaUsed(false);
    setForeheadQuestions(0);
    questionOpenedAtRef.current = null;
    questionBuzzersRef.current = [];
    correctBuzzesRef.current = [];
    addToLog({
      type: "QUESTION_CLOSED",
      categoryName: catName,
      description: `Zamknięto kategorię: ${catName || 'pytanie'}`
    }, { before, after });
  }, [getGameSnapshot, selectedCategoryName, addToLog]);

  const finishQuestion = useCallback((categoryName, selectedQuestion, openAnswerResult = null) => {
    if (!selectedQuestion) return;
    const before = getGameSnapshot();
    const updatedQuiz = {
      ...gameSettings.quiz,
      categories: (gameSettings.quiz?.categories || []).map((c) => {
        if (c.name !== categoryName) return c;
        return {
          ...c,
          list: (c.list || []).map((q) => {
            const isMatch = selectedQuestion.id
              ? q.id === selectedQuestion.id
              : (q.no != null && q.no === selectedQuestion.no) || q.question === selectedQuestion.question;
            return isMatch ? { ...q, done: true } : q;
          })
        };
      })
    };
    // openAnswer: host oceniał odpowiedzi przyciskami +/-, punkty
    // naliczają się dopiero tutaj (przy NASTĘPNE), razem ze zmianą
    // wyznaczającego na najlepiej ocenionego gracza.
    const scoreEntries = openAnswerResult?.scores
      ? Object.entries(openAnswerResult.scores).filter(([, delta]) => delta !== 0)
      : [];
    const scoredPlayers = scoreEntries.length > 0
      ? gameSettings.players.map((p) => ({
          ...p,
          points: p.points + (openAnswerResult.scores[p.name] || 0),
        }))
      : gameSettings.players;
    const nextGameSettings = { ...gameSettings, quiz: updatedQuiz, players: scoredPlayers };
    const after = getGameSnapshot({
      gameSettings: nextGameSettings,
      isQuestionActive: false,
      selectedCategoryName: null,
      wheelRoundState: null,
      showAnswer: false,
      playerAnswers: {}
    });
    setGameSettings(nextGameSettings);
    setIsQuestionActive(false);
    setSelectedCategoryName(null);
    setWheelRoundState(null);
    setShowAnswer(false);
    setPlayerAnswers({});
    if (openAnswerResult?.chooserName
      && gameSettings.players.some((p) => p.name === openAnswerResult.chooserName)) {
      setChooser(openAnswerResult.chooserName);
      setBlockedAnswerer(null);
    }
    wiemLepiejUsedThisQuestionRef.current = false;
    setCurrentQuestionData(null);
    setBuzzerOverride(null);
    const scoreSummary = scoreEntries.length > 0
      ? `; ocena: ${scoreEntries.map(([n, d]) => `${n} ${d > 0 ? "+" : ""}${d}`).join(", ")}`
      : "";
    addToLog({
      type: "QUESTION_DONE",
      categoryName,
      questionNo: selectedQuestion.no,
      questionId: selectedQuestion.id,
      questionText: selectedQuestion.question,
      buzzers: [...questionBuzzersRef.current],
      firstBuzzer: questionBuzzersRef.current[0] || null,
      correctBuzzes: [...correctBuzzesRef.current],
      // openAnswer: oceny hosta (+/-1, +/-5) - buildPlayerStats
      // liczy je jak POINTS_CHANGE, ale cofnięcie zostaje jednym krokiem.
      scores: openAnswerResult?.scores || undefined,
      description: `Zużyto: ${selectedQuestion.question || 'Pytanie ' + selectedQuestion.no}${scoreSummary}`
    }, { before, after });
    questionOpenedAtRef.current = null;
    questionBuzzersRef.current = [];
    correctBuzzesRef.current = [];
    setGameBets([]);
    setBettingRound(null);
  }, [getGameSnapshot, gameSettings, addToLog]);

  const startBettingRound = useCallback(() => {
    setBettingRound({ answerer: null, bets: {}, revealed: false, result: null, settled: false });
  }, []);

  const setBettingAnswerer = useCallback((playerName) => {
    setBettingRound(prev => prev && !prev.revealed && !prev.settled
      ? { ...prev, answerer: playerName }
      : prev);
  }, []);

  const revealBettingQuestion = useCallback(() => {
    setBettingRound(prev => prev && prev.answerer && !prev.revealed
      ? { ...prev, revealed: true }
      : prev);
  }, []);

  const settleBettingRound = useCallback((result) => {
    if (result !== "correct" && result !== "wrong") return;
    let round = null;
    setBettingRound(prev => {
      if (!prev || prev.settled || !prev.answerer || !prev.revealed) return prev;
      round = prev;
      return { ...prev, result, settled: true };
    });
    if (!round) return;
    const before = getGameSnapshot();
    const nextPlayers = gameSettings.players.map((p) => {
      const bet = round.bets[p.name.toLowerCase()];
      if (!bet) return p;
      const won = (bet === "yes") === (result === "correct");
      return { ...p, points: p.points + (won ? 1 : -1) };
    });
    const nextGameSettings = { ...gameSettings, players: nextPlayers };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    const betSummary = Object.entries(round.bets)
      .map(([name, choice]) => `${name}:${choice === "yes" ? "TAK" : "NIE"}`)
      .join(", ");
    addToLog({
      type: "BET_SETTLED",
      description: `Obstawianie: ${round.answerer} ${result === "correct" ? "odpowiedział dobrze" : "pudłował"}. Typy: ${betSummary || "brak"}`
    }, { before, after });
  }, [gameSettings, getGameSnapshot, addToLog]);

  // Auto-odkrycie pytania, gdy wszyscy zatwierdzeni gracze (poza odpowiadającym) obstawią
  useEffect(() => {
    if (!bettingRound || bettingRound.revealed || bettingRound.settled || !bettingRound.answerer) return;
    const eligible = gameSettings.players.filter((p) =>
      p.approved !== false && p.name.toLowerCase() !== bettingRound.answerer.toLowerCase()
    );
    const allBet = eligible.length > 0 && eligible.every((p) => bettingRound.bets[p.name.toLowerCase()]);
    if (allBet) setBettingRound((prev) => prev && !prev.revealed ? { ...prev, revealed: true } : prev);
  }, [bettingRound, gameSettings.players]);

  // Czółko: host liczy pytania „prawda/fałsz" zadane do hasła -
  // od liczby zależą punkty (quiz.scoring.forehead.ladder).
  const adjustForeheadQuestions = useCallback((delta) => {
    setForeheadQuestions((prev) => Math.max(0, prev + (Number(delta) || 0)));
  }, []);

  const setAnswererPick = useCallback((playerName, { bypassBlock = false } = {}) => {
    if (!playerName) return;
    if (!bypassBlock && blockedAnswerer && playerName === blockedAnswerer) return;
    setAnswerer(playerName);
    setBlockedAnswerer(null);
    addToLog({ type: "ANSWERER_PICK", description: `Na pytanie odpowiada: ${playerName}` });
  }, [addToLog, blockedAnswerer]);

  // Kołowa: runda naokoło. Kolejka zaczyna się od pierwszego gracza,
  // host odhacza odpadłych w kolejności, a punktacja zależy od miejsc.
  // Kołowa: kolejka to po prostu zatwierdzeni gracze na liście
  // (kolejność "jak siedzą") - bez wyboru pierwszego gracza.
  const circleEliminate = useCallback((name) => {
    setCircleRound((prev) => {
      if (!prev || prev.eliminated.includes(name)) return prev;
      const eliminated = [...prev.eliminated, name];
      const pos = prev.order.indexOf(name);
      let next = prev.currentIndex;
      for (let i = 1; i <= prev.order.length; i++) {
        const candidate = prev.order[(pos + i) % prev.order.length];
        if (!eliminated.includes(candidate)) {
          next = (pos + i) % prev.order.length;
          break;
        }
      }
      return { ...prev, eliminated, currentIndex: next };
    });
  }, []);

  // Kołowa: runda startuje od wskazanego pierwszego gracza - reszta
  // kolejki to zatwierdzeni gracze w kolejności listy ("jak siedzą"),
  // zawinięta tak, żeby zaczynał wybrany.
  const startCircleRound = useCallback((firstName) => {
    const names = gameSettings.players.filter((p) => p.approved !== false).map((p) => p.name);
    const idx = names.indexOf(firstName);
    if (idx < 0) return;
    const order = [...names.slice(idx), ...names.slice(0, idx)];
    setCircleRound({ order, eliminated: [], currentIndex: 0 });
    addToLog({ type: "CIRCLE_START", description: `Kołowa: zaczyna ${firstName}` });
  }, [gameSettings.players, addToLog]);

  // Host klika nick gracza - ten staje się aktualnym (odpowiadający
  // w kolejce). Odhaczenie odpadłych robi przycisk ODPADŁ.
  const circleSetCurrent = useCallback((name) => {
    setCircleRound((prev) => {
      if (!prev || prev.eliminated.includes(name)) return prev;
      const idx = prev.order.indexOf(name);
      return idx >= 0 ? { ...prev, currentIndex: idx } : prev;
    });
  }, []);

  const circleNext = useCallback(() => {
    setCircleRound((prev) => {
      if (!prev) return prev;
      const alive = prev.order
        .map((name, index) => ({ name, index }))
        .filter(({ name }) => !prev.eliminated.includes(name));
      if (alive.length === 0) return prev;
      const curPos = alive.findIndex(({ index }) => index === prev.currentIndex);
      const next = alive[(curPos + 1) % alive.length];
      return { ...prev, currentIndex: next.index };
    });
  }, []);

  const circleUndo = useCallback(() => {
    setCircleRound((prev) => {
      if (!prev || prev.eliminated.length === 0) return prev;
      const restored = prev.eliminated[prev.eliminated.length - 1];
      const idx = prev.order.indexOf(restored);
      return {
        ...prev,
        eliminated: prev.eliminated.slice(0, -1),
        currentIndex: idx >= 0 ? idx : prev.currentIndex
      };
    });
  }, []);

  const approvePendingPick = useCallback((nonce) => {
    const pick = pendingPicks.find((p) => p.nonce === nonce) || pendingPicks[0];
    if (!pick) return;
    setPendingPicks((prev) => prev.filter((p) => p.nonce !== pick.nonce));
    const { kind, value } = pick;
    if (kind === "category") {
      // Wyznaczający nie może wybrać kategorii bez pozostałych pytań.
      const cat = gameSettingsRef.current.quiz?.categories?.find((c) => c.name === value);
      const remaining = (cat?.list || []).filter((q) => q && !q.done).length;
      if (remaining > 0) openCategory(value);
    }
    else if (kind === "answerer") {
      // W kołowej "odpowiadający" to pierwszy gracz rundy.
      const catType = gameSettingsRef.current.quiz?.categories
        ?.find((c) => c.name === selectedCategoryNameRef.current)?.type;
      if (catType === "circle") startCircleRound(value);
      else setAnswererPick(value, { bypassBlock: true });
    }
    else if (kind === "duel") setDuelDraftPair(value);
  }, [pendingPicks, setAnswererPick, openCategory, startCircleRound]);

  const rejectPendingPick = useCallback((nonce) => {
    setPendingPicks((prev) => prev.filter((p) => p.nonce !== nonce));
  }, []);

  const questionPoints = useCallback(() => {
    if (wiemLepiejChallenge?.stage === "challengerTurn") return 1;
    const cat = gameSettings.quiz?.categories?.find((c) => c.name === selectedCategoryName);
    const pts = Number(cat?.points ?? gameSettings.quiz?.pointsPerQuestion);
    return Number.isFinite(pts) && pts > 0 ? pts : 10;
  }, [gameSettings.quiz, selectedCategoryName, wiemLepiejChallenge]);

  const quizScoring = useMemo(() => getQuizScoring(gameSettings.quiz), [gameSettings.quiz]);

  // BRZYTWA: gracz wysyła event, host usuwa losową złą odpowiedź
  useEffect(() => {
    if (!brzytwaRequest) return;
    const cat = gameSettings.quiz?.categories?.find((c) => c.name === selectedCategoryName);
    const q = currentQuestionData;
    const answers = Array.isArray(q?.answers) ? q.answers : [];
    const correct = Array.isArray(q?.correctAnswer) ? q.correctAnswer : [];
    const wrong = answers.filter((a) => !correct.includes(a));
    // BRZYTWA jest lifeline wyłącznie dla gracza odpowiadającego.
    const canUse = isQuestionActive && !showAnswer && !brzytwaUsed
      && gameSettings.quiz?.brzytwaEnabled !== false
      && answererRef.current
      && brzytwaRequest.name.toLowerCase() === answererRef.current.toLowerCase()
      && ["standard", "illustrated", "forehead", "album"].includes(cat?.type)
      && (((cat?.buzzerMode && cat.buzzerMode !== "none") ? cat.buzzerMode : q?.buzzerMode) || "none") !== "first"
      && wrong.length >= 2;
    // Nieaktualne żądanie nie może wisieć i wystrzelić później.
    if (!canUse) { setBrzytwaRequest(null); return; }
    const removed = wrong[Math.floor(Math.random() * wrong.length)];
    const before = getGameSnapshot();
    const sc = getQuizScoring(gameSettings.quiz);
    const idx = gameSettings.players.findIndex((p) => p.name === brzytwaRequest.name);
    let cost = 0;
    if (idx >= 0) {
      const uses = Number(gameSettings.players[idx].brzytwaUses || 0);
      const firstFree = sc.brzytwa.firstFree !== false;
      cost = (firstFree && uses === 0)
        ? 0
        : Math.max(1, Math.round((Number(sc.standard.correct) || 1) / (Number(sc.brzytwa.costDivisor) || 2)));
      const nextPlayers = gameSettings.players.map((p, i) => i === idx
        ? { ...p, brzytwaUses: uses + 1, points: p.points - cost }
        : p);
      setGameSettings({ ...gameSettings, players: nextPlayers });
    }
    setBrzytwaRemoved(removed);
    setBrzytwaUsed(true);
    setBrzytwaRequest(null);
    playHostSound("brzytwa.mp3");
    const after = getGameSnapshot();
    addToLog({
      type: "BRZYTWA_USED",
      description: `BRZYTWA: ${brzytwaRequest.name} usunął(a) odpowiedź "${removed}"${cost > 0 ? ` (koszt: -${cost} pkt)` : " (za darmo)"}`
    }, { before, after });
  }, [brzytwaRequest, isQuestionActive, showAnswer, brzytwaUsed, gameSettings, selectedCategoryName, currentQuestionData, getGameSnapshot, addToLog, playHostSound]);

  // WIEM LEPIEJ: odpowiadający przyznaje, że nie wie — challenger +1, answerer -1, challenger wyznacza
  useEffect(() => {
    if (!wiemLepiejConcedeRequest || !wiemLepiejChallenge || !answerer) return;
    // Po ujawnieniu odpowiedzi koncesja nie ma już sensu - żądanie jest
    // nieaktualne i nie może wisieć do kolejnej tury.
    if (showAnswer) { setWiemLepiejConcedeRequest(null); return; }
    const conceder = wiemLepiejConcedeRequest.name;
    if (conceder.toLowerCase() !== answerer.toLowerCase()) return;
    const challenger = wiemLepiejChallenge.challenger;
    const aIdx = gameSettings.players.findIndex((p) => p.name === answerer);
    if (aIdx < 0) { setWiemLepiejConcedeRequest(null); return; }
    const before = getGameSnapshot();
    const admitPoints = getQuizScoring(gameSettings.quiz).wiemLepiej.answererAdmit;
    const nextPlayers = gameSettings.players.map((p, i) =>
      i === aIdx ? { ...p, points: p.points + admitPoints } : p
    );
    setGameSettings({ ...gameSettings, players: nextPlayers });
    setAnswerer(challenger);
    setWiemLepiejChallenge({ challenger, stage: "challengerTurn" });
    setWiemLepiejConcedeRequest(null);
    const after = getGameSnapshot({ gameSettings: { ...gameSettings, players: nextPlayers } });
    addToLog({
      type: "WIEM_LEPIEJ_CONCEDE",
      description: `WIEM LEPIEJ: ${answerer} przyznał, że nie wie (${admitPoints} pkt). ${challenger} odpowiada.`
    }, { before, after });
  }, [wiemLepiejConcedeRequest, wiemLepiejChallenge, answerer, showAnswer, gameSettings, getGameSnapshot, addToLog]);

  const requestBrzytwa = useCallback((playerName) => {
    if (!playerName) return;
    setBrzytwaRequest({ name: playerName, nonce: Date.now() });
  }, []);

  const settleBet = useCallback((betId, outcome) => {
    const bet = gameBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "pending" || (outcome !== "won" && outcome !== "lost")) return;
    const before = getGameSnapshot();
    const delta = outcome === "won" ? bet.amount : -bet.amount;
    const nextGameSettings = {
      ...gameSettings,
      players: gameSettings.players.map((p) =>
        p.name.toLowerCase() === bet.bettor.toLowerCase() ? { ...p, points: p.points + delta } : p
      ),
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    setGameBets((prev) => prev.map((b) => b.id === betId ? { ...b, status: outcome } : b));
    addToLog({
      type: "BET_SETTLED",
      description: `Zakład ${bet.bettor} na ${bet.target}: ${outcome === "won" ? "wygrany" : "przegrany"} (${delta > 0 ? "+" : ""}${delta} pkt)`
    }, { before, after });
  }, [gameBets, gameSettings, getGameSnapshot, addToLog]);

  const toggleAnswer = useCallback(() => {
    const nextShow = !showAnswer;
    const before = getGameSnapshot();
    const after = getGameSnapshot({ showAnswer: nextShow });
    setShowAnswer(nextShow);
    addToLog({
      type: "SHOW_ANSWER",
      description: nextShow ? "Pokazano odpowiedź" : "Ukryto odpowiedź"
    }, { before, after });
  }, [getGameSnapshot, showAnswer, addToLog]);

  const changePlayerPoints = useCallback((playerIndex, delta) => {
    if (!gameSettings.players[playerIndex]) return;
    const before = getGameSnapshot();
    const updatedPlayers = gameSettings.players.map((p, idx) =>
      idx === playerIndex ? { ...p, points: p.points + delta } : p
    );
    const nextGameSettings = { ...gameSettings, players: updatedPlayers };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "POINTS_CHANGE",
      playerIndex,
      change: delta,
      categoryName: selectedCategoryNameRef.current || undefined,
      description: `${delta > 0 ? '+' : ''}${delta} pkt dla ${updatedPlayers[playerIndex].name}`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog]);

  // Punkty za ocenę odpowiedzi - wspólna logika dla evaluateAnswer
  // i podglądu na przyciskach u hosta. Uwzględnia tryb buzzera,
  // czółko, wyznaczenie siebie i aktywne WIEM LEPIEJ.
  const answerDeltaFor = useCallback((result) => {
    if (result !== "correct" && result !== "wrong") return 0;
    const sc = getQuizScoring(gameSettings.quiz);
    const cat = gameSettings.quiz?.categories?.find((c) => c.name === selectedCategoryName);
    const q = currentQuestionData;
    const buzzerMode = buzzerOverride
      || (cat?.buzzerMode && cat.buzzerMode !== "none" ? cat.buzzerMode : (q?.buzzerMode || "none"));
    const isSelf = Boolean(chooser) && Boolean(answerer)
      && chooser.toLowerCase() === answerer.toLowerCase();
    const wl = sc.wiemLepiej;
    const challenge = wiemLepiejChallenge;
    if (challenge?.stage === "challengerTurn") {
      return result === "correct" ? wl.challengerCorrect : wl.challengerWrong;
    }
    if (challenge) {
      if (result === "correct") {
        return isSelf ? sc.standard.selfCorrect : sc.standard.correct;
      }
      return (isSelf ? sc.standard.selfWrong : sc.standard.wrong) + wl.answererWrongExtra;
    }
    if (buzzerMode === "first") {
      return result === "correct" ? sc.buzzer.correct : sc.buzzer.wrong;
    }
    if (cat?.type === "forehead") {
      if (result === "correct") return foreheadPointsFor(foreheadQuestions, sc.forehead);
      return foreheadQuestions >= Number(sc.forehead.exhaustedAfter)
        ? Number(sc.forehead.exhaustedPoints) || 0
        : Number(sc.forehead.wrongPoints) || 0;
    }
    const g = sc.standard;
    if (result === "correct") return isSelf ? g.selfCorrect : g.correct;
    return isSelf ? g.selfWrong : g.wrong;
  }, [gameSettings.quiz, selectedCategoryName, currentQuestionData, buzzerOverride, answerer, chooser, wiemLepiejChallenge, foreheadQuestions]);

  const evaluateAnswer = useCallback((result) => {
    if (result !== "correct" && result !== "wrong") return;
    const name = answerer;
    if (!name) return;
    const idx = gameSettings.players.findIndex((p) => p.name === name);
    if (idx < 0) return;
    const delta = answerDeltaFor(result);
    const challenge = wiemLepiejChallenge;
    const challengerTurn = challenge?.stage === "challengerTurn";
    const scoring = getQuizScoring(gameSettings.quiz);
    changePlayerPoints(idx, delta);
    if (challenge && !challengerTurn) {
      if (result === "correct") {
        const cIdx = gameSettings.players.findIndex((p) => p.name === challenge.challenger);
        if (cIdx >= 0) {
          const cBefore = getGameSnapshot();
          const cPenalty = scoring.wiemLepiej.challengerPenalty;
          const nextPlayers = gameSettings.players.map((p, i) => i === cIdx ? { ...p, points: p.points + cPenalty } : p);
          const nextSettings = { ...gameSettings, players: nextPlayers };
          setGameSettings(nextSettings);
          const cAfter = getGameSnapshot({ gameSettings: nextSettings });
          addToLog({
            type: "WIEM_LEPIEJ_RESOLVED",
            description: `WIEM LEPIEJ: ${answerer} odpowiedział dobrze — ${challenge.challenger} ${scoring.wiemLepiej.challengerPenalty} pkt`
          }, { before: cBefore, after: cAfter });
        }
        setWiemLepiejChallenge(null);
        setChallengerChoice(null);
      } else {
        // Odpowiadający pudłował bez przyznania — przechodzi do challengera
        // (oba strony ryzykują 1 pkt). Wybory obu stron zostają zachowane,
        // by po ocenie challengera oba były widoczne jako zaznaczone.
        setAnswerer(challenge.challenger);
        setWiemLepiejChallenge({ challenger: challenge.challenger, stage: "challengerTurn" });
      }
    } else if (challenge && challengerTurn) {
      setWiemLepiejChallenge(null);
      addToLog({
        type: "WIEM_LEPIEJ_RESOLVED",
        description: result === "correct"
          ? `WIEM LEPIEJ: ${answerer} (challenger) odpowiedział dobrze ${delta > 0 ? "+" : ""}${delta} pkt i wyznacza`
          : `WIEM LEPIEJ: ${answerer} (challenger) pudłował ${delta} pkt — obie strony straciły`
      });
    }
    const catType = gameSettings.quiz?.categories?.find((c) => c.name === selectedCategoryName)?.type;
    const foreheadKeepsChooser = catType === "forehead"
      && delta >= Number(scoring.forehead.chooserMinPoints ?? 0);
    if (result === "correct" || foreheadKeepsChooser) {
      if (result === "correct") {
        // BŁYSKAWICA liczy tylko buzz zakończony dobrym trafieniem.
        const buzzerEntry = questionBuzzersRef.current.find(
          (b) => b.player.toLowerCase() === name.toLowerCase()
        );
        if (buzzerEntry && !correctBuzzesRef.current.some((b) => b.player.toLowerCase() === name.toLowerCase())) {
          correctBuzzesRef.current = [...correctBuzzesRef.current, { player: name, responseMs: buzzerEntry.responseMs }];
        }
      }
      setChooser(name);
      setBlockedAnswerer(null);
    } else {
      setBlockedAnswerer(name);
    }
    setQuizLog((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.type === "POINTS_CHANGE") {
        const copy = prev.slice();
        copy[copy.length - 1] = { ...last, description: `${name} ${result === "correct" ? "odpowiedział dobrze" : "pudłował"} (${delta > 0 ? "+" : ""}${delta} pkt)` };
        return copy;
      }
      return prev;
    });
  }, [answerer, answerDeltaFor, gameSettings, selectedCategoryName, changePlayerPoints, wiemLepiejChallenge, getGameSnapshot, addToLog]);

  // Koło fortuny: wygrany odgadujący hasło zostaje wyznaczającym
  // na następne pytanie (jak przy trafieniu w evaluateAnswer).
  const assignChooser = useCallback((name) => {
    if (!name || !gameSettings.players.some((p) => p.name === name)) return;
    setChooser(name);
    setBlockedAnswerer(null);
  }, [gameSettings.players]);

  // Pierwszy wyznaczający: host może wylosować gracza albo włączyć
  // tryb buzzera, w którym wygrywa pierwszy zgłaszający się.
  const drawRandomChooser = useCallback(() => {
    const pool = gameSettings.players.filter((p) => p.approved !== false);
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    assignChooser(pick.name);
    addToLog({ type: "ANSWERER_PICK", description: `Wyznaczono losowo pierwszego gracza: ${pick.name}` });
  }, [gameSettings.players, assignChooser, addToLog]);

  const startChooserBuzzer = useCallback(() => {
    setChooserBuzzerMode(true);
  }, []);

  const cancelChooserBuzzer = useCallback(() => setChooserBuzzerMode(false), []);

  // Host może wymusić/wyłączyć tryb buzzera "pierwszy wygrywa" na
  // aktywnym pytaniu (np. zamiast samodzielnego wyboru odpowiadającego).
  const setQuestionBuzzerMode = useCallback((mode) => {
    setBuzzerOverride(mode && mode !== "none" ? mode : null);
  }, []);

  // Pojedynek: host rozstrzyga wynik serią ruchów [ { name, delta } ].
  // Jedna atomowa zmiana graczy + wpis POINTS_CHANGE na gracza, żeby
  // statystyki (punkty, passa, Ryzykant) liczyły się jak zwykłe punkty.
  const resolveDuelOutcome = useCallback((moves, chooserName = null, logLabel = "Pojedynek") => {
    const valid = (Array.isArray(moves) ? moves : [])
      .filter((m) => m && m.name && Number(m.delta) !== 0);
    if (valid.length === 0) return;
    const before = getGameSnapshot();
    const nameToDelta = new Map(valid.map((m) => [m.name, Number(m.delta) || 0]));
    const nextPlayers = gameSettings.players.map((p) =>
      nameToDelta.has(p.name) ? { ...p, points: p.points + nameToDelta.get(p.name) } : p
    );
    const nextSettings = { ...gameSettings, players: nextPlayers };
    const after = getGameSnapshot({ gameSettings: nextSettings });
    gameSettingsRef.current = nextSettings;
    setGameSettings(nextSettings);
    valid.forEach(({ name, delta }) => {
      const idx = nextPlayers.findIndex((p) => p.name === name);
      if (idx >= 0) {
        addToLog({
          type: "POINTS_CHANGE",
          playerIndex: idx,
          change: delta,
          categoryName: selectedCategoryNameRef.current || undefined,
          description: `${logLabel}: ${name} ${delta > 0 ? "+" : ""}${delta} pkt`
        }, { before, after });
      }
    });
    if (chooserName && nextPlayers.some((p) => p.name === chooserName)) {
      setChooser(chooserName);
      setBlockedAnswerer(null);
    }
  }, [gameSettings, getGameSnapshot, addToLog]);

  // Licytacja: host rozstrzyga wynik najwyższego oferenta (punkty jak w
  // zwykłym pytaniu: ±wartość pytania), potem pytanie się kończy, a
  // licytacja resetuje do zera na następne pytanie.
  const resolveAuctionResult = useCallback((success, categoryName, question, winnerNameOverride = null) => {
    if (typeof success !== "boolean" || !question) return;
    const bids = Object.entries(auctionBids)
      .map(([name, bid]) => [name, Number(bid) || 0])
      .filter(([, bid]) => bid > 0)
      .sort((a, b) => b[1] - a[1]);
    const overrideValid = Boolean(winnerNameOverride)
      && gameSettings.players.some((p) => p.name === winnerNameOverride);
    const [topName, topBid] = bids[0] || [];
    const winnerName = overrideValid ? winnerNameOverride : topName;
    const winnerBid = overrideValid ? (Number(auctionBids[winnerNameOverride]) || 0) : topBid;
    const auctionScoring = getQuizScoring(gameSettings.quiz).auction;
    if (winnerName) {
      const idx = gameSettings.players.findIndex((p) => p.name === winnerName);
      if (idx >= 0) changePlayerPoints(idx, success ? auctionScoring.correct : auctionScoring.wrong);
      if (success) {
        setChooser(winnerName);
        setBlockedAnswerer(null);
      } else {
        setBlockedAnswerer(winnerName);
      }
      addToLog({
        type: "AUCTION_RESULT",
        categoryName,
        description: `Licytacja: ${winnerName} ${success ? "trafił" : "pudłował"} (cena ${winnerBid})`
      });
    } else {
      addToLog({
        type: "AUCTION_RESULT",
        categoryName,
        description: "Licytacja: brak zwycięzcy — pytanie przepadło"
      });
    }
    setAuctionBids({});
    setAuctionStage(0);
    setIsAuctionTimerRunning(false);
    setAuctionPassivePenalized([]);
    finishQuestion(categoryName, question);
  }, [auctionBids, gameSettings.players, gameSettings.quiz, changePlayerPoints, finishQuestion, addToLog]);

  // Kara za pasywność w licytacji: -1 pkt dla gracza bez aktywnej oferty.
  // Jednorazowo na gracza w ramach danej licytacji.
  const penalizeAuctionPassive = useCallback((playerName) => {
    if (!playerName || auctionPassivePenalized.includes(playerName)) return;
    if ((Number(auctionBids[playerName]) || 0) > 0) return;
    const idx = gameSettings.players.findIndex((p) => p.name === playerName);
    if (idx < 0) return;
    const before = getGameSnapshot();
    const passivePenalty = getQuizScoring(gameSettings.quiz).auction.passivePenalty;
    const nextGameSettings = {
      ...gameSettings,
      players: gameSettings.players.map((p, i) => i === idx ? { ...p, points: p.points + passivePenalty } : p),
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    setAuctionPassivePenalized((prev) => [...prev, playerName]);
    addToLog({
      type: "AUCTION_PASSIVE",
      description: `Kara za pasywność: ${playerName} ${passivePenalty} pkt`,
    }, { before, after });
  }, [auctionBids, auctionPassivePenalized, gameSettings, getGameSnapshot, addToLog]);

  const applyEndBonuses = useCallback((bonuses = []) => {
    if (gameSettings.endBonusesApplied) return false;
    const deltas = new Map();
    (bonuses || []).forEach((bonus) => {
      (bonus.playerNames || []).forEach((name) => {
        deltas.set(name, (deltas.get(name) || 0) + (Number(bonus.points) || 0));
      });
    });
    if (deltas.size === 0) return false;

    const before = getGameSnapshot();
    const nextGameSettings = {
      ...gameSettings,
      endBonusesApplied: true,
      players: gameSettings.players.map((player) => {
        const delta = deltas.get(player.name);
        return delta ? { ...player, points: player.points + delta } : player;
      }),
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "END_BONUSES",
      description: "Doliczono bonusy końcowe gry"
    }, { before, after });
    return true;
  }, [getGameSnapshot, gameSettings, addToLog]);

  const togglePlayerWiemLepiej = useCallback((playerIndex) => {
    if (!gameSettings.players[playerIndex]) return;
    const before = getGameSnapshot();
    const player = gameSettings.players[playerIndex];
    const currentlyUsed = (player.wiemLepiejUsed || 0) >= (gameSettings.wiemLepiejLimit || 1);
    const updatedPlayers = gameSettings.players.map((p, idx) =>
      idx === playerIndex ? { ...p, wiemLepiejUsed: currentlyUsed ? 0 : (gameSettings.wiemLepiejLimit || 1) } : p
    );
    const nextGameSettings = { ...gameSettings, players: updatedPlayers };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "WIEM_LEPIEJ",
      playerIndex,
      description: `${player.name} - ${currentlyUsed ? "przywrócono" : "użyto"} 'Wiem Lepiej!'`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog]);

  const addPlayerInGame = useCallback((name) => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    if (gameSettings.players.some((p) => p.name.toLowerCase() === trimmedName.toLowerCase())) return;
    const before = getGameSnapshot();
    const nextGameSettings = {
      ...gameSettings,
      players: [...gameSettings.players, { name: trimmedName, points: 0, wiemLepiejUsed: 0, approved: true }]
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "PLAYER_ADDED",
      description: `Dodano gracza: ${name.trim()}`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog]);

  const removePlayerInGame = useCallback((playerIndex) => {
    const player = gameSettings.players[playerIndex];
    if (!player) return;
    const before = getGameSnapshot();
    const nextGameSettings = {
      ...gameSettings,
      players: gameSettings.players.filter((_, i) => i !== playerIndex)
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "PLAYER_REMOVED",
      description: `Usunięto gracza: ${player.name}`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog]);

  const approvePlayer = useCallback((playerName) => {
    const normalizedName = String(playerName || "").toLowerCase();
    const player = gameSettings.players.find((p) => p.name.toLowerCase() === normalizedName);
    if (!player || player.approved !== false) return;
    const before = getGameSnapshot();
    const nextGameSettings = {
      ...gameSettings,
      players: gameSettings.players.map((p) =>
        p.name.toLowerCase() === normalizedName ? { ...p, approved: true, connected: true } : p
      )
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    addToLog({
      type: "PLAYER_APPROVED",
      description: `Zatwierdzono gracza: ${player.name}`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog]);

  // Rozłączenie gracza bez usuwania - punkty i wpis zostają, ale
  // playerId jest unieważniany, więc wszystkie jego eventy są odrzucane.
  // Ponowne JOIN wymaga zatwierdzenia u hosta (gałąź !existing.playerId).
  const disconnectPlayer = useCallback((playerName) => {
    const normalizedName = String(playerName || "").toLowerCase();
    const player = gameSettings.players.find((p) => p.name.toLowerCase() === normalizedName);
    if (!player || (player.connected === false && !player.playerId)) return;
    const before = getGameSnapshot();
    const nextGameSettings = {
      ...gameSettings,
      players: gameSettings.players.map((p) =>
        p.name.toLowerCase() === normalizedName ? { ...p, connected: false, playerId: null } : p
      )
    };
    const after = getGameSnapshot({ gameSettings: nextGameSettings });
    setGameSettings(nextGameSettings);
    sendPlayerKick(gameCode, player.name, onlineBackend, player.playerId);
    addToLog({
      type: "PLAYER_DISCONNECTED",
      description: `Rozłączono gracza: ${player.name}`
    }, { before, after });
  }, [getGameSnapshot, gameSettings, addToLog, gameCode, onlineBackend]);

  const applyAuctionBid = useCallback((playerName, amount) => {
    if (!isValidAuctionBid(auctionBids, playerName, amount)) return false;
    const before = getGameSnapshot();
    const nextBids = { ...auctionBids, [playerName]: amount };
    const after = getGameSnapshot({ auctionBids: nextBids, auctionStage: 0 });
    setAuctionBids(nextBids);
    setAuctionStage(0);
    addToLog({
      type: "AUCTION_BID",
      description: `Oferta ${playerName}: ${amount > 0 ? amount : "WYCOFANA"}`
    }, { before, after });
    return true;
  }, [getGameSnapshot, auctionBids, addToLog]);

  const raiseAuctionBid = useCallback((playerName) => {
    const maxBid = Math.max(0, ...Object.values(auctionBids).map((bid) => Number(bid) || 0));
    applyAuctionBid(playerName, maxBid + 1);
  }, [auctionBids, applyAuctionBid]);

  const withdrawAuctionBid = useCallback((playerName) => {
    applyAuctionBid(playerName, 0);
  }, [applyAuctionBid]);

  const advanceAuctionStageGame = useCallback(() => {
    const nextStage = auctionStage < 3 ? auctionStage + 1 : 0;
    const before = getGameSnapshot();
    const after = getGameSnapshot({ auctionStage: nextStage });
    setAuctionStage(nextStage);
    const stageLabels = ["Reset etapu", "Po raz pierwszy...", "Po raz drugi...", "Po raz trzeci (koniec)!"];
    addToLog({
      type: "AUCTION_STAGE",
      description: `Licytacja: ${stageLabels[nextStage]}`
    }, { before, after });
  }, [getGameSnapshot, auctionStage, addToLog]);

  const undoAction = useCallback(() => {
    if (undoPointer >= 0 && quizLog[undoPointer]) {
      applyGameSnapshot(quizLog[undoPointer].before);
      setUndoPointer(prev => prev - 1);
    }
  }, [applyGameSnapshot, quizLog, undoPointer]);

  const redoAction = useCallback(() => {
    if (undoPointer < quizLog.length - 1 && quizLog[undoPointer + 1]) {
      applyGameSnapshot(quizLog[undoPointer + 1].after);
      setUndoPointer(prev => prev + 1);
    }
  }, [applyGameSnapshot, quizLog, undoPointer]);

  const jumpToLogIndex = useCallback((index) => {
    if (index >= -1 && index < quizLog.length) {
      const snapshot = index === -1 ? quizLog[0]?.before : quizLog[index]?.after;
      if (snapshot) {
        applyGameSnapshot(snapshot);
        setUndoPointer(index);
      }
    }
  }, [applyGameSnapshot, quizLog]);

  const resetSavedGame = useCallback(() => {
    setGameSettings({ players: [], quiz: null, wiemLepiejLimit: 1 });
    setScoreHistory([]);
    setQuizLog([]);
    setGameCode(null);
    setIsQuestionActive(false);
    setSelectedCategoryName(null);
    setWheelRoundState(null);
    setChooser(null);
    setChooserBuzzerMode(false);
    setUndoPointer(-1);
    setBuzzerQueue([]);
    setAuctionBids({});
    setPlayerAnswers({});
    setAuctionStage(0);
    setIsAuctionTimerRunning(false);
    setShowAnswer(false);
  }, []);

  const startNewQuiz = useCallback((quiz) => {
    const identifiedQuiz = ensureQuizIdentity(quiz, "game");
    setGameSettings(prev => ({
      ...prev,
      quiz: identifiedQuiz,
      players: prev.players.map((player) => ({ ...player, wiemLepiejUsed: 0 })),
    }));
    setScoreHistory([]);
    setQuizLog([]);
    setIsQuestionActive(false);
    setSelectedCategoryName(null);
    setWheelRoundState(null);
    setChooser(null);
    setChooserBuzzerMode(false);
    setUndoPointer(-1);
    setBuzzerQueue([]);
    setAuctionBids({});
    setPlayerAnswers({});
    setAuctionStage(0);
    setIsAuctionTimerRunning(false);
    setShowAnswer(false);
  }, []);

  const addCustomQuiz = useCallback((quiz) => {
    setCustomQuizzes(prev => {
      const identifiedQuiz = ensureQuizIdentity(quiz, "custom");
      const hasDuplicateId = prev.some((item) => item.id === identifiedQuiz.id)
        || defaultQuizzes.some((item, index) => (item.id || `default-${index + 1}`) === identifiedQuiz.id);
      return [...prev, hasDuplicateId
        ? ensureQuizIdentity({ ...identifiedQuiz, id: undefined }, "custom")
        : identifiedQuiz];
    });
  }, []);

  const removeCustomQuiz = useCallback((quizIdOrName) => {
    setCustomQuizzes(prev => prev.filter(q => q.id !== quizIdOrName && q.name !== quizIdOrName));
  }, []);

  const updateCustomQuiz = useCallback((index, updatedQuiz) => {
    setCustomQuizzes(prev => {
      const newQuizzes = [...prev];
      newQuizzes[index] = ensureQuizIdentity(updatedQuiz, "custom");
      return newQuizzes;
    });
  }, []);

  const loadDownloadedState = useCallback((state) => {
    const identifiedQuiz = state.gameSettings?.quiz
      ? ensureQuizIdentity(state.gameSettings.quiz, "imported-game")
      : null;
    setGameSettings({ ...state.gameSettings, quiz: identifiedQuiz });
    setScoreHistory(state.scoreHistory || []);
    setQuizLog(compactQuizLog(state.quizLog, identifiedQuiz));
    setGameCode(state.gameCode || null);
    setOnlineBackend(state.onlineBackend === "ntfy" || !isSupabaseConfigured() ? "ntfy" : "supabase");
    setIsQuestionActive(state.isQuestionActive || false);
    setSelectedCategoryName(state.selectedCategoryName || null);
    setWheelRoundState(state.wheelRoundState || null);
    setUndoPointer(state.undoPointer ?? (state.quizLog?.length ? state.quizLog.length - 1 : -1));
    setBuzzerQueue(state.buzzerQueue || []);
    setAuctionBids(state.auctionBids || {});
    setPlayerAnswers(state.playerAnswers || {});
    setAuctionStage(state.auctionStage || 0);
    setIsAuctionTimerRunning(Boolean(state.isAuctionTimerRunning));
    setShowAnswer(Boolean(state.showAnswer));
    navigate("/gra");
  }, [navigate]);

  const providerValue = useMemo(() => ({
    gameSettings,
    setGameSettings,
    scoreHistory,
    setScoreHistory,
    gameCode,
    setGameCode,
    onlineBackend,
    setOnlineBackend,
    generateGameCode,
    toggleWiemLepiej,
    buzzerQueue,
    setBuzzerQueue,
    auctionBids,
    setAuctionBids,
    playerAnswers,
    setPlayerAnswers,
    gameBets,
    settleBet,
    bettingRound,
    startBettingRound,
    setBettingAnswerer,
    revealBettingQuestion,
    settleBettingRound,
    answerer,
    setAnswererPick,
    evaluateAnswer,
    answerDeltaFor,
    questionPoints,
    resolveAuctionResult,
    brzytwaRemoved,
    brzytwaUsed,
    requestBrzytwa,
    foreheadQuestions,
    adjustForeheadQuestions,
    quizScoring,
    chooser,
    assignChooser,
    chooserBuzzerMode,
    drawRandomChooser,
    startChooserBuzzer,
    cancelChooserBuzzer,
    buzzerOverride,
    setQuestionBuzzerMode,
    resolveDuelOutcome,
    setDuelPair,
    pendingPicks,
    answererChoice,
    challengerChoice,
    answerPickEvent,
    wiemLepiejRejectEvent,
    approvePendingPick,
    rejectPendingPick,
    duelPair,
    duelDraftPair,
    setDuelDraftPair,
    circleRound,
    startCircleRound,
    circleEliminate,
    circleSetCurrent,
    circleNext,
    circleUndo,
    wiemLepiejChallenge,
    storageWarning,
    dismissStorageWarning: () => setStorageWarning(null),
    auctionStage,
    setAuctionStage,
    isAuctionTimerRunning,
    setIsAuctionTimerRunning,
    quizList,
    customQuizzes,
    setCustomQuizzes,
    editingQuiz,
    setEditingQuiz,
    isQuestionActive,
    setIsQuestionActive,
    selectedCategoryName,
    setSelectedCategoryName,
    wheelRoundState,
    setWheelRoundState,
    currentQuestionData,
    setCurrentQuestionData,
    quizLog,
    setQuizLog,
    addToLog,
    recordWheelRoundAction,
    getGameSnapshot,
    openCategory,
    closeCategory,
    finishQuestion,
    toggleAnswer,
    changePlayerPoints,
    applyEndBonuses,
    togglePlayerWiemLepiej,
    addPlayerInGame,
    removePlayerInGame,
    approvePlayer,
    disconnectPlayer,
    raiseAuctionBid,
    withdrawAuctionBid,
    advanceAuctionStageGame,
    auctionPassivePenalized,
    penalizeAuctionPassive,
    undoAction,
    redoAction,
    jumpToLogIndex,
    undoPointer,
    resetSavedGame,
    startNewQuiz,
    addCustomQuiz,
    removeCustomQuiz,
    updateCustomQuiz,
    loadDownloadedState,
    showAnswer,
    setShowAnswer,
    isAudioPlaying,
    setIsAudioPlaying,
    isResultsPinned,
    setIsResultsPinned,
    isLogsPinned,
    setIsLogsPinned,
    wheelControlEvent,
    appSettings,
    setAppSettings,
    loadGameFromState: loadDownloadedState,
    getDownloadableState: () => ({
      isQuestionActive,
      gameSettings,
      scoreHistory,
      quizLog,
      gameCode,
      onlineBackend,
      selectedCategoryName,
      wheelRoundState,
      undoPointer,
      buzzerQueue,
      auctionBids,
      playerAnswers,
      auctionStage,
      isAuctionTimerRunning,
      showAnswer,
      timestamp: new Date().toISOString()
    }),
  }), [
    gameSettings, scoreHistory, gameCode, onlineBackend, setOnlineBackend, generateGameCode, toggleWiemLepiej, buzzerQueue, storageWarning,
    auctionBids, auctionStage, isAuctionTimerRunning, quizList, customQuizzes, 
    editingQuiz, isQuestionActive, selectedCategoryName, quizLog, undoAction, 
    redoAction, jumpToLogIndex, undoPointer, addToLog, showAnswer, isAudioPlaying, 
    isResultsPinned, isLogsPinned, wheelControlEvent, appSettings, playerAnswers, wheelRoundState, currentQuestionData, recordWheelRoundAction,
    resetSavedGame, startNewQuiz, addCustomQuiz, removeCustomQuiz, updateCustomQuiz, 
    loadDownloadedState, setPlayerAnswers, getGameSnapshot, gameBets, settleBet, bettingRound,
    startBettingRound, setBettingAnswerer, revealBettingQuestion, settleBettingRound,
    answerer, setAnswererPick, evaluateAnswer, answerDeltaFor, questionPoints, resolveAuctionResult, brzytwaRemoved, brzytwaUsed, requestBrzytwa, foreheadQuestions, adjustForeheadQuestions, quizScoring, chooser, assignChooser, chooserBuzzerMode, drawRandomChooser, startChooserBuzzer, cancelChooserBuzzer, buzzerOverride, setQuestionBuzzerMode, resolveDuelOutcome, setDuelPair, pendingPicks, answererChoice, challengerChoice, answerPickEvent, wiemLepiejRejectEvent, approvePendingPick, rejectPendingPick, duelPair, duelDraftPair, setDuelDraftPair, circleRound, startCircleRound, circleEliminate, circleSetCurrent, circleNext, circleUndo, wiemLepiejChallenge,
    openCategory, closeCategory, finishQuestion, toggleAnswer, changePlayerPoints, applyEndBonuses,
    togglePlayerWiemLepiej, addPlayerInGame, removePlayerInGame, approvePlayer, disconnectPlayer, raiseAuctionBid, withdrawAuctionBid,
    advanceAuctionStageGame, auctionPassivePenalized, penalizeAuctionPassive
  ]);

  return (
    <AppContext.Provider value={providerValue}>{children}</AppContext.Provider>
  );
};

AppProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AppProvider;
