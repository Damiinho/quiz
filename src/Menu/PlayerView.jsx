import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PropTypes from "prop-types";
import { Box, Typography, Paper, TextField, Button, IconButton } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SensorsIcon from "@mui/icons-material/Sensors";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import SendIcon from "@mui/icons-material/Send";
import DeleteIcon from "@mui/icons-material/Delete";
import { listenForEvents, listenForGameState, hitBuzzer, joinGame, submitBid, hitWiemLepiej, submitAnswer, sendWheelControl, submitBettingBet, sendBrzytwa, sendPickCategory, sendPickAnswerer, sendDuelPick, concedeWiemLepiej, sendPing, sendAnswerPick } from "../utils/cloudSync";
import GameRulesModal from "./GameRulesModal";
import { getQuizScoring } from "../utils/quizScoring";
import { getCategoryTypeIcons } from "../utils/categoryIcons";
import { isAnswerWindowOpen } from "../utils/answerWindow";
import { isWheelVowel, revealWheelPhrase } from "../utils/wheelGame";

const WHEEL_LETTERS = "AĄBCĆDEĘFGHIJKLŁMNŃOÓPRSŚTUVWYZŹŻ".split("");

const DrawingCanvas = ({ onUpdate, initialValue, disabled = false }) => {
  const canvasRef = useRef(null);
  const initialValueRef = useRef(initialValue);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    if (initialValueRef.current) {
        const img = new Image();
        img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        img.src = initialValueRef.current;
    }
  }, []);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const startDrawing = (e) => {
    if (disabled) return;
    setIsDrawing(true);
    const { x, y } = getCoords(e);
    const ctx = canvasRef.current.getContext('2d');
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const stopDrawing = () => {
    if (disabled) return;
    if (!isDrawing) return;
    setIsDrawing(false);
    
    // Optymalizacja rozmiaru danych dla ntfy.sh (bardzo rygorystyczny limit 4KB)
    const canvas = canvasRef.current;
    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');
    
    // Skalujemy do bardzo małego rozmiaru (host i tak widzi to w małym okienku)
    tempCanvas.width = 120;
    tempCanvas.height = 90;
    
    // Wypełniamy tłem
    tempCtx.fillStyle = '#0f172a';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
    
    // Rysujemy pomniejszony obraz
    tempCtx.drawImage(canvas, 0, 0, 400, 300, 0, 0, 120, 90);
    
    // JPEG 0.3 to ok. 1.5-2.5KB dla takich wymiarów - powinno przejść przez ntfy
    const compressedData = tempCanvas.toDataURL('image/jpeg', 0.3);
    onUpdate(compressedData);
  };

  const draw = (e) => {
    if (disabled || !isDrawing) return;
    e.preventDefault();
    const { x, y } = getCoords(e);
    const ctx = canvasRef.current.getContext('2d');
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    onUpdate("");
  };

  return (
    <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box sx={{ 
        width: '100%', 
        aspectRatio: '4/3', 
        background: '#0f172a', 
        borderRadius: '16px', 
        border: '2px solid rgba(255,255,255,0.1)',
        overflow: 'hidden',
        touchAction: 'none'
      }}>
        <canvas
          ref={canvasRef}
          width={400}
          height={300}
          style={{ width: '100%', height: '100%', cursor: 'crosshair' }}
          onMouseDown={startDrawing}
          onMouseUp={stopDrawing}
          onMouseOut={stopDrawing}
          onMouseMove={draw}
          onTouchStart={startDrawing}
          onTouchEnd={stopDrawing}
          onTouchMove={draw}
        />
      </Box>
      <Button 
        startIcon={<DeleteIcon />} 
        onClick={clear} 
        disabled={disabled}
        sx={{ color: '#ef4444', alignSelf: 'flex-end', fontWeight: '800' }}
      >
        WYCZYŚĆ
      </Button>
    </Box>
  );
};

DrawingCanvas.propTypes = {
  onUpdate: PropTypes.func.isRequired,
  initialValue: PropTypes.string,
  disabled: PropTypes.bool,
};

DrawingCanvas.defaultProps = {
  initialValue: "",
};

const PlayerView = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState("");
  const [joined, setJoined] = useState(false);
  const [gameState, setGameState] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("idle");
  const [playerName, setPlayerName] = useState("");
  const [bidAmount, setBidAmount] = useState("");
  const [answer, setAnswer] = useState("");
  const [isAnswerConfirmed, setIsAnswerConfirmed] = useState(false);
  const [isAnswerSending, setIsAnswerSending] = useState(false);
  const [answerDeliveryStatus, setAnswerDeliveryStatus] = useState("idle");
  const [duelFirst, setDuelFirst] = useState("");
  const [duelSecond, setDuelSecond] = useState("");
  const pendingAnswerIdRef = useRef(null);
  const answerAckTimeoutRef = useRef(null);
  const answerTimeoutRef = useRef(null);
  const playerIdRef = useRef(null);
  const joinAttemptRef = useRef(null);
  const [joinRejected, setJoinRejected] = useState(false);
  const hadRosterEntryRef = useRef(false);
  const [wasRemovedFromGame, setWasRemovedFromGame] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [wasKicked, setWasKicked] = useState(false);
  const lastBuzzCountRef = useRef(0);

  const getStoredPlayerId = (gameCode, name) => {
    try {
      const raw = localStorage.getItem(`sz-player-${String(gameCode).toLowerCase()}`);
      const stored = raw ? JSON.parse(raw) : null;
      return stored && stored.name?.toLowerCase() === String(name).toLowerCase() ? stored.playerId : null;
    } catch {
      return null;
    }
  };

  const storePlayerId = (gameCode, name, id) => {
    try {
      localStorage.setItem(`sz-player-${String(gameCode).toLowerCase()}`, JSON.stringify({ name, playerId: id, savedAt: Date.now() }));
    } catch {
      // Brak miejsca / prywatny tryb - gracz straci id po odświeżeniu, host może go zatwierdzić ponownie.
    }
  };

  const clearStoredPlayerId = (gameCode) => {
    try {
      localStorage.removeItem(`sz-player-${String(gameCode).toLowerCase()}`);
    } catch {
      // ignoruj
    }
  };

  // Sprzątanie starych zapisów tożsamości (starsze niż 7 dni) - jeden klucz na grę
  useEffect(() => {
    try {
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      Object.keys(localStorage)
        .filter((key) => key.startsWith("sz-player-"))
        .forEach((key) => {
          try {
            const stored = JSON.parse(localStorage.getItem(key) || "null");
            if (!stored?.playerId || !stored?.savedAt || stored.savedAt < cutoff) {
              localStorage.removeItem(key);
            }
          } catch {
            localStorage.removeItem(key);
          }
        });
    } catch {
      // Brak dostępu do localStorage - pomijamy sprzątanie.
    }
  }, []);
  const answerWindowOpen = isAnswerWindowOpen(gameState);
  const answerWindowOpenRef = useRef(answerWindowOpen);
  answerWindowOpenRef.current = answerWindowOpen;
  const imageReveal = gameState?.questionData?.imageReveal || null;
  const [imageRevealProgress, setImageRevealProgress] = useState(1);

  useEffect(() => {
    if (!imageReveal?.startedAt) {
      setImageRevealProgress(1);
      return undefined;
    }
    const updateProgress = () => setImageRevealProgress(
      Math.min(1, Math.max(0, (Date.now() - imageReveal.startedAt) / (imageReveal.durationMs || 12000)))
    );
    updateProgress();
    const interval = window.setInterval(updateProgress, 250);
    return () => window.clearInterval(interval);
  }, [imageReveal?.startedAt, imageReveal?.durationMs]);

  useEffect(() => {
    const invitedCode = searchParams.get("code")?.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 7);
    if (invitedCode?.length === 6 || invitedCode?.length === 7) setCode(invitedCode);
  }, [searchParams]);

  useEffect(() => {
    if (!gameState?.isQuestionActive) {
        setAnswer("");
        setIsAnswerConfirmed(false);
      setIsAnswerSending(false);
      setAnswerDeliveryStatus("idle");
      pendingAnswerIdRef.current = null;
      clearTimeout(answerAckTimeoutRef.current);
    }
  }, [gameState?.isQuestionActive]);

  useEffect(() => {
    if (!answerWindowOpen && answerTimeoutRef.current) {
      clearTimeout(answerTimeoutRef.current);
      answerTimeoutRef.current = null;
    }
  }, [answerWindowOpen]);

  const buzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch { /* brak haptyki */ } };

  // Wibracja na telefonie gracza przy każdym nowym buzzerze
  // w kolejce (synchronizowanej z hosta). Gdy kolejka się resetuje
  // (nowe pytanie), licznik startuje od nowa.
  useEffect(() => {
    const queue = gameState?.buzzerQueue || [];
    const count = queue.length;
    if (count < lastBuzzCountRef.current) lastBuzzCountRef.current = 0;
    if (count > lastBuzzCountRef.current && gameState?.isQuestionActive) {
      buzz([180, 60, 180]);
    }
    lastBuzzCountRef.current = count;
  }, [gameState?.buzzerQueue, gameState?.isQuestionActive]);

  // Haptyka przy zmianach stanu gry: nowe pytanie, koniec pytania,
  // wyzerowanie się czasu.
  const prevQuestionActiveRef = useRef(false);
  const prevSecondsRef = useRef(null);
  useEffect(() => {
    const active = Boolean(gameState?.isQuestionActive);
    if (active && !prevQuestionActiveRef.current) buzz([90]);
    if (!active && prevQuestionActiveRef.current) buzz([140, 60, 140]);
    prevQuestionActiveRef.current = active;

    const secs = gameState?.questionData?.remainingSeconds;
    if (Number.isFinite(secs)) {
      if (prevSecondsRef.current !== null && secs === 0 && prevSecondsRef.current > 0) {
        buzz([250, 80, 250]);
      }
      prevSecondsRef.current = secs;
    }
  }, [gameState?.isQuestionActive, gameState?.questionData?.remainingSeconds]);

  // Haptyka, gdy ktoś użył BRZYTWA (zsynchronizowane usunięcie odpowiedzi).
  const prevBrzytwaRef = useRef(null);
  useEffect(() => {
    const v = gameState?.brzytwaRemoved;
    if (v && v !== prevBrzytwaRef.current) buzz([120, 50, 120]);
    prevBrzytwaRef.current = v ?? null;
  }, [gameState?.brzytwaRemoved]);

  useEffect(() => {
    let eventSource = null;
    if (joined && code) {
      setConnectionStatus("connecting");
      eventSource = listenForGameState(code.toUpperCase(), (data) => {
        setGameState(data);

        // Śledź obecność gracza na liście hosta: zniknięcie PO tym, jak był
        // na liście, oznacza tryb podglądu - gracz może poprosić o powrót.
        if (playerName && Array.isArray(data.players)) {
          const stillExists = data.players.some(p => p.name.toLowerCase() === playerName.toLowerCase());
          if (stillExists) {
            hadRosterEntryRef.current = true;
            setWasRemovedFromGame(false);
          } else if (hadRosterEntryRef.current) {
            setWasRemovedFromGame(true);
          }
        }
      }, (isConnected) => setConnectionStatus(isConnected ? "connected" : "reconnecting"));
    }
    return () => {
      if (eventSource) eventSource.close();
    };
  }, [joined, code, playerName]);

  // Heartbeat - host oznacza gracza jako online, gdy przychodzą PING-i.
  useEffect(() => {
    if (!joined || !code || !playerName || !playerIdRef.current) return undefined;
    const send = () => sendPing(code.toUpperCase(), playerName, playerIdRef.current);
    send();
    const id = setInterval(send, 15000);
    return () => clearInterval(id);
  }, [joined, code, playerName]);

  useEffect(() => {
    if (!joined || !code || !playerName) return undefined;
    const eventSource = listenForEvents(code.toUpperCase(), (eventData) => {
      if (
        eventData.type === "PLAYER_ID"
        && eventData.player?.toLowerCase() === playerName.toLowerCase()
        && eventData.playerId
        && eventData.attemptId === joinAttemptRef.current
      ) {
        playerIdRef.current = eventData.playerId;
        storePlayerId(code, playerName, eventData.playerId);
        setJoinRejected(false);
        return;
      }
      if (
        eventData.type === "JOIN_REJECTED"
        && eventData.player?.toLowerCase() === playerName.toLowerCase()
        && eventData.attemptId === joinAttemptRef.current
      ) {
        setJoinRejected(true);
        clearStoredPlayerId(code);
        playerIdRef.current = null;
        return;
      }
      if (
        eventData.type === "PLAYER_KICKED"
        && eventData.player?.toLowerCase() === playerName.toLowerCase()
        && (!eventData.playerId || eventData.playerId === playerIdRef.current)
      ) {
        clearStoredPlayerId(code);
        playerIdRef.current = null;
        setJoined(false);
        setWasKicked(true);
        return;
      }
      if (
        eventData.type === "ANSWER_ACK"
        && eventData.player?.toLowerCase() === playerName.toLowerCase()
        && eventData.eventId === pendingAnswerIdRef.current
      ) {
        clearTimeout(answerAckTimeoutRef.current);
        pendingAnswerIdRef.current = null;
        setIsAnswerConfirmed(true);
        setIsAnswerSending(false);
        setAnswerDeliveryStatus("received");
      }
    });
    return () => eventSource?.close();
  }, [joined, code, playerName]);

  const handleJoin = () => {
    if ((code.length === 6 || code.length === 7) && playerName) {
      setConnectionStatus("connecting");
      setJoined(true);
      setJoinRejected(false);
      setWasKicked(false);
      playerIdRef.current = getStoredPlayerId(code, playerName);
      joinAttemptRef.current = globalThis.crypto?.randomUUID?.()
        || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      joinGame(code.toUpperCase(), playerName, playerIdRef.current, joinAttemptRef.current);
    }
  };

  const getCurrentBid = () => {
    if (!gameState?.auctionBids || !playerName) return 0;
    return gameState.auctionBids[playerName] || 0;
  };

  const getMaxBid = () => {
    if (!gameState?.auctionBids) return 0;
    return Math.max(0, ...Object.values(gameState.auctionBids).map((b) => Number(b) || 0));
  };

  const getOthersMaxBid = () => {
    if (!gameState?.auctionBids || !playerName) return 0;
    return Math.max(0, ...Object.entries(gameState.auctionBids)
      .filter(([name]) => name !== playerName)
      .map(([, b]) => Number(b) || 0));
  };

  const isBidValid = (amount) => {
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0) return false;
    return num === 0 || num > getOthersMaxBid();
  };

  const getWinner = () => {
    if (!gameState?.auctionBids) return null;
    const playersWithBids = Object.entries(gameState.auctionBids).filter(([, amount]) => amount > 0);
    if (playersWithBids.length === 0) return null;
    return playersWithBids.reduce((prev, current) => (prev[1] > current[1] ? prev : current));
  };

  const handleBuzzer = () => {
    if (isApproved && joined && code && playerName && !gameState?.isBiddingClosed) {
      buzz([220, 70, 220]);
      if (gameState?.isAuction) {
          // Przebijanie: nowa oferta musi przewyższać najwyższą złożoną.
          const nextBid = getMaxBid() + 1;
          setBidAmount(nextBid.toString());
          submitBid(code.toUpperCase(), playerName, nextBid, playerIdRef.current);
      } else {
          hitBuzzer(code.toUpperCase(), playerName, playerIdRef.current);
      }
    }
  };

  const handleWiemLepiej = () => {
    if (isApproved && joined && code && playerName && canUseWiemLepiej) {
      hitWiemLepiej(code.toUpperCase(), playerName, playerIdRef.current);
    }
  };

  const handleWheelControl = (action, extra = {}) => {
    if (isApproved && joined && code && playerName && gameState?.isWheel) {
      sendWheelControl(code.toUpperCase(), playerName, action, playerIdRef.current, undefined, extra);
    }
  };

  const getWiemLepiejUsed = () => {
    if (!gameState?.players || !playerName) return 0;
    const p = gameState.players.find(p => p.name === playerName);
    return p?.wiemLepiejUsed || 0;
  };

  const isChooser = Boolean(playerName) && gameState?.chooser === playerName;
  const pickModeActive = gameState?.answererMode !== "buzzer";
  const activeSyncedCat = (gameState?.categories || []).find(
    (c) => c.name === (gameState?.questionData?.categoryName || gameState?.currentQuestion)
  );
  const catType = activeSyncedCat?.type;
  // Buzzer kategorii; "none" traktujemy jak brak ustawienia, żeby
  // fallback na pytanie (stare quizy) nadal działał.
  // Tryb buzzera liczymy z questionData (host liczy go z override'em
  // "KTO PIERWSZY" i flag pytania/kategorii); zsynchronizowana kategoria
  // jest tylko fallbackiem, gdy questionData jeszcze nie doszło.
  const effectiveBuzzerMode = (gameState?.questionData?.buzzerMode && gameState.questionData.buzzerMode !== "none")
    ? gameState.questionData.buzzerMode
    : ((activeSyncedCat?.buzzerMode && activeSyncedCat.buzzerMode !== "none")
      ? activeSyncedCat.buzzerMode
      : "none");
  // Pytanie "kto pierwszy, ten lepszy": odpowiadają wszyscy, wybór
  // odpowiadającego nie jest potrzebny, a BRZYTWA nie działa.
  const firstBuzzerMode = pickModeActive && effectiveBuzzerMode === "first";
  // WIEM LEPIEJ działa tylko w kategoriach standard/illustrated/album/openAnswer
  // - nie w licytacji, kole fortuny, pojedynku ani forehead.
  const wiemLepiejAllowedType = ["standard", "illustrated", "album", "openAnswer"].includes(catType);
  const canUseWiemLepiej = gameState?.isQuestionActive
    && gameState?.answererMode !== "buzzer"
    && wiemLepiejAllowedType
    && gameState?.wiemLepiejLocked !== true
    && Boolean(gameState?.answerer)
    && gameState?.answerer?.toLowerCase() !== playerName?.toLowerCase()
    && getWiemLepiejUsed() < (gameState?.wiemLepiejLimit || 1);
  const buzzerBlockedByMode = pickModeActive
    && ["standard", "illustrated", "forehead", "album", "circle"].includes(catType)
    && effectiveBuzzerMode === "none"
    && !gameState?.isAuction && !gameState?.isWheel;
  const bettingPhaseActive = Boolean(gameState?.bettingRound && !gameState.bettingRound.revealed && !gameState.bettingRound.settled);
  const wheelState = gameState?.wheel || null;
  const isMyWheelTurn = Boolean(wheelState?.turnPlayer) && wheelState.turnPlayer === playerName;
  const wheelGuessed = wheelState?.guessedLetters || [];
  const wheelDrawnValue = wheelState?.wheelValue ?? null;
  const wheelSpinning = wheelState?.spinPhase === "spinning" || wheelState?.spinPhase === "stopping";
  const wheelHasStandings = (gameState?.players || []).some((p) => (Number(p.wheelPoints) || 0) > 0 || (Number(p.wheelWins) || 0) > 0);
  const wheelStandings = wheelHasStandings
    ? [...(gameState?.players || [])]
      .sort((a, b) => (Number(b.wheelPoints) || 0) - (Number(a.wheelPoints) || 0))
    : [];
  const myPendingPick = (gameState?.pendingPicks || []).find((p) => p.player === playerName) || null;
  const sendPick = (kind, value) => {
    if (kind === "category") sendPickCategory(code.toUpperCase(), playerName, value, playerIdRef.current);
    else if (kind === "answerer") sendPickAnswerer(code.toUpperCase(), playerName, value, playerIdRef.current);
    else sendDuelPick(code.toUpperCase(), playerName, duelFirst, duelSecond, playerIdRef.current);
  };

  const handleSendBid = () => {
    if (isApproved && joined && code && playerName && bidAmount !== "" && !gameState?.isBiddingClosed) {
        const newBid = parseInt(bidAmount, 10);
        if (isBidValid(newBid)) {
            submitBid(code.toUpperCase(), playerName, String(newBid), playerIdRef.current);
        }
    }
  };

  const handleWithdrawBid = () => {
    if (isApproved && joined && code && playerName && !gameState?.isBiddingClosed) {
        setBidAmount("");
        submitBid(code.toUpperCase(), playerName, "0", playerIdRef.current);
    }
  };

  const handleAnswerUpdate = (val) => {
    if (!isApproved || !answerWindowOpenRef.current || isAnswerConfirmed || isAnswerSending) return;
    setAnswer(val);
    setAnswerDeliveryStatus("idle");
    
    // Debounce dla tekstu, żeby nie wysyłać każdej literki
    if (answerTimeoutRef.current) clearTimeout(answerTimeoutRef.current);
    
    // Jeśli to obrazek (rysunek), wysyłamy od razu po podniesieniu pędzla
    if (val.startsWith("data:image")) {
        submitAnswer(code.toUpperCase(), playerName, val, false, null, playerIdRef.current);
    } else {
        // Jeśli to tekst, czekamy 400ms na koniec pisania
        answerTimeoutRef.current = setTimeout(() => {
          if (!answerWindowOpenRef.current) return;
            submitAnswer(code.toUpperCase(), playerName, val, false, null, playerIdRef.current);
        }, 400);
    }
  };

  const handleConfirmAnswer = () => {
    if (!isApproved || !answerWindowOpenRef.current || isAnswerSending || isAnswerConfirmed || !answer) return;
    const eventId = globalThis.crypto?.randomUUID?.()
      || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pendingAnswerIdRef.current = eventId;
    setIsAnswerSending(true);
    setAnswerDeliveryStatus("sending");

    submitAnswer(code.toUpperCase(), playerName, answer, true, eventId, playerIdRef.current).then((published) => {
      if (pendingAnswerIdRef.current !== eventId) return;
      setIsAnswerSending(false);
      if (!published) {
        pendingAnswerIdRef.current = null;
        setAnswerDeliveryStatus("error");
        return;
      }

      setAnswerDeliveryStatus("waiting");
      answerAckTimeoutRef.current = window.setTimeout(() => {
        if (pendingAnswerIdRef.current !== eventId) return;
        pendingAnswerIdRef.current = null;
        setAnswerDeliveryStatus("error");
      }, 10000);
    });
  };

  const myPlayerEntry = gameState?.players?.find(
    (p) => p.name.toLowerCase() === String(playerName || "").toLowerCase()
  );
  const isApproved = Boolean(myPlayerEntry) && myPlayerEntry.approved !== false && !joinRejected;
  const canBuzz = isApproved
    && (gameState?.isQuestionActive || gameState?.chooserBuzzer)
    && !gameState?.isBiddingClosed
    && !buzzerBlockedByMode
    && !bettingPhaseActive;
  const isMyAnswerTurn = isApproved
    && gameState?.answerer
    && String(gameState.answerer).toLowerCase() === String(playerName).toLowerCase()
    && !gameState?.answerRevealed
    && !bettingPhaseActive
    && (gameState?.questionData?.answers?.length || 0) > 0;
  // Challenger wyzwania WIEM LEPIEJ odpowiada RÓWNOLEGLE z odpowiadającym.
  // W turze challengera (po pudle/koncesji odpowiadającego) "obecny
  // odpowiadający" to wyzywający - jego wybór siedzi w challengerChoice.
  const currentTurnPick = gameState?.wiemLepiejChallenge?.stage === "challengerTurn"
    ? gameState.challengerChoice
    : gameState?.answererChoice;
  const isMyChallengePick = isApproved
    && gameState?.wiemLepiejChallenge?.challenger
    && String(gameState.wiemLepiejChallenge.challenger).toLowerCase() === String(playerName).toLowerCase()
    && gameState?.wiemLepiejChallenge?.stage !== "challengerTurn"
    && !gameState?.answerRevealed
    && !bettingPhaseActive
    && (gameState?.questionData?.answers?.length || 0) > 0;
  const isAwaitingApproval = Boolean(myPlayerEntry) && myPlayerEntry.approved === false;
  const isNotOnRoster = !myPlayerEntry;
  const bettingRound = gameState?.bettingRound || null;
  const bettingAnswerer = bettingRound?.answerer || null;
  const myBetChoice = bettingRound?.bets?.[String(playerName || "").toLowerCase()] || null;
  const canBet = Boolean(
    isApproved && joined && code && playerName &&
    bettingRound && !bettingRound.revealed && !bettingRound.settled &&
    bettingAnswerer && String(playerName).toLowerCase() !== bettingAnswerer.toLowerCase()
  );

  const handlePlaceBet = (choice) => {
    if (!canBet || (choice !== "yes" && choice !== "no")) return;
    submitBettingBet(code.toUpperCase(), playerName, choice, playerIdRef.current);
  };

  const handleRejoinRequest = () => {
    if (!joined || !code || !playerName) return;
    setWasRemovedFromGame(false);
    setJoinRejected(false);
    joinAttemptRef.current = globalThis.crypto?.randomUUID?.()
      || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    joinGame(code.toUpperCase(), playerName, playerIdRef.current, joinAttemptRef.current);
  };

  if (!joined) {
    return (
      <Box sx={{ width: "100%", maxWidth: "400px", margin: "0 auto", textAlign: "center" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, marginBottom: 4 }}>
          <IconButton onClick={() => navigate("/")} sx={{ color: "#fff", background: "rgba(255,255,255,0.05)" }}>
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h4" fontWeight="800">Dołącz do gry</Typography>
        </Box>

        {wasKicked && (
          <Paper sx={{ p: 3, mb: 3, textAlign: 'center', background: 'rgba(251, 191, 36, 0.1)', border: '1px solid rgba(251, 191, 36, 0.4)', borderRadius: '16px' }}>
            <Typography variant="h6" fontWeight="900" sx={{ color: '#fbbf24' }}>ZOSTAŁEŚ ROZŁĄCZONY</Typography>
            <Typography sx={{ color: 'rgba(255,255,255,0.7)', mt: 1 }}>
              Prowadzący rozłączył Cię z gry. Możesz dołączyć ponownie - czekać Cię będzie zatwierdzenie.
            </Typography>
          </Paper>
        )}
        <Paper sx={{ p: 4, display: "flex", flexDirection: "column", gap: 3 }}>
          <TextField
            label="KOD GRY"
            variant="outlined"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 7))}
            inputProps={{ maxLength: 7, style: { textAlign: 'center', fontSize: '24px', fontWeight: '900', letterSpacing: '4px' } }}
            fullWidth
          />
          <TextField
            label="TWOJA NAZWA (DLA BUZZERA)"
            variant="outlined"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            fullWidth
          />
          <Button 
            variant="contained" 
            size="large" 
            onClick={handleJoin}
            disabled={(code.length !== 6 && code.length !== 7) || !playerName}
            sx={{ background: "#2ecc71", color: "#000", fontWeight: "800", "&:hover": { background: "#27ae60" } }}
          >
            DOŁĄCZ
          </Button>
        </Paper>
      </Box>
    );
  }

  return (
    <Box className="player-view" sx={{ width: "100%", maxWidth: "500px", margin: "0 auto" }}>
      <Box className="player-view__topbar" sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <IconButton className="player-view__back" aria-label="Opuść grę" onClick={() => setJoined(false)} sx={{ color: "#fff", background: "rgba(255,255,255,0.05)" }}>
            <ArrowBackIcon />
          </IconButton>
          <Typography className="player-view__title" variant="h5" fontWeight="800">Tryb Gracza</Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <button
          onClick={() => setShowRules(true)}
          style={{ background: "rgba(74,222,128,0.12)", border: "1px solid rgba(74,222,128,0.4)", color: "#4ade80", borderRadius: "10px", padding: "8px 14px", fontWeight: 800, fontSize: "0.68rem", letterSpacing: "1px", cursor: "pointer" }}
        >
          ZASADY
        </button>
        <Box
          className={`player-view__connection player-view__connection--${connectionStatus}`}
          title={connectionStatus === "connected" ? "Połączono z grą" : connectionStatus === "reconnecting" ? "Ponawianie połączenia" : "Łączenie z grą"}
          aria-label={connectionStatus === "connected" ? "Połączono z grą" : connectionStatus === "reconnecting" ? "Ponawianie połączenia" : "Łączenie z grą"}
        >
          <span className="player-view__connection-dot" />
          <Typography component="span">{code.toUpperCase()}</Typography>
        </Box>
        </Box>
      </Box>

      {!gameState ? (
        <Paper sx={{ p: 4, textAlign: 'center' }}>
          <Typography color={connectionStatus === "reconnecting" ? "#fbbf24" : "rgba(255,255,255,0.5)"}>
            {connectionStatus === "reconnecting" ? "Połączenie przerwane. Ponawiam próbę..." : "Łączenie z grą i oczekiwanie na dane z hosta..."}
          </Typography>
        </Paper>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {gameState.chooser && !gameState.isQuestionActive && (
            <Typography variant="body2" fontWeight="800" sx={{ color: 'rgba(255,255,255,0.65)', textTransform: 'uppercase', letterSpacing: '1px', textAlign: 'center' }}>
              Wyznacza: <Box component="span" sx={{ color: '#eab308' }}>{gameState.chooser}</Box>
            </Typography>
          )}
          {/* Status oczekiwania na zatwierdzenie / tryb podglądu */}
          {isAwaitingApproval && (
            <Paper sx={{ p: 3, textAlign: 'center', background: 'rgba(234, 179, 8, 0.1)', border: '1px solid rgba(234, 179, 8, 0.4)', borderRadius: '16px' }}>
              <Typography variant="h6" fontWeight="900" sx={{ color: '#eab308' }}>OCZEKIWANIE NA ZATWIERDZENIE</Typography>
              <Typography sx={{ color: 'rgba(255,255,255,0.7)', mt: 1 }}>
                Prowadzący musi zatwierdzić Twoje dołączenie. Ten ekran aktualizuje się automatycznie.
              </Typography>
            </Paper>
          )}
          {joinRejected && (
            <Paper sx={{ p: 3, textAlign: 'center', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '16px' }}>
              <Typography variant="h6" fontWeight="900" sx={{ color: '#f87171' }}>NICK JEST ZAJĘTY</Typography>
              <Typography sx={{ color: 'rgba(255,255,255,0.7)', mt: 1 }}>
                Ten nick jest już używany przez inne urządzenie w tej grze. Wybierz inny nick.
              </Typography>
            </Paper>
          )}
          {isNotOnRoster && !isAwaitingApproval && (
            <Paper sx={{ p: 3, textAlign: 'center', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '16px' }}>
              <Typography variant="h6" fontWeight="900" sx={{ color: '#f87171' }}>{wasRemovedFromGame ? "TRYB PODGLĄDU" : "OCZEKIWANIE NA REJESTRACJĘ"}</Typography>
              <Typography sx={{ color: 'rgba(255,255,255,0.7)', mt: 1 }}>
                {wasRemovedFromGame
                  ? "Zostałeś usunięty z gry przez hosta. Widzisz przebieg, ale nie możesz nic zmieniać."
                  : "Twoje dołączenie nie zostało jeszcze zarejestrowane przez hosta."}
              </Typography>
              <Button
                variant="contained"
                size="large"
                sx={{ mt: 2, background: '#2ecc71', color: '#000', fontWeight: '800' }}
                onClick={handleRejoinRequest}
              >
                PROŚ O POWRÓT DO GRY
              </Button>
            </Paper>
          )}

          {/* Sekcja Aktywnego Pytania */}
          {gameState.isQuestionActive && (
          <Paper className="player-question-card" sx={{ p: 2, textAlign: 'left', border: '1px solid rgba(46, 204, 113, 0.28)' }}>
            <Typography variant="subtitle2" fontWeight="900" sx={{ color: '#2ecc71', mb: 0.75 }}>
              {gameState.questionData?.categoryName || gameState.currentQuestion}
            </Typography>
            {gameState.isWriting && gameState.isQuestionActive && Number.isFinite(gameState.questionData?.remainingSeconds) && (
              <span className={`player-question-card__timer ${answerWindowOpen ? "" : "player-question-card__timer--closed"}`}>
                {gameState.questionData.remainingSeconds}s
              </span>
            )}
            {gameState.questionData?.question && (
              <Typography className="player-question-card__prompt" variant="body1" fontWeight="700">
                {gameState.questionData.question}
              </Typography>
            )}
            {gameState.questionData?.image && (
              <img
                className="player-question-card__image"
                src={gameState.questionData.image.startsWith("http") || gameState.questionData.image.startsWith("data:") || gameState.questionData.image.startsWith("/")
                  ? gameState.questionData.image
                  : `/${gameState.questionData.image}`}
                alt={gameState.questionData.imageIsAnswer ? "Obraz rozwiązania" : "Ilustracja pytania"}
                loading="eager"
                decoding="async"
                style={{ filter: imageRevealProgress < 1 ? `blur(${((1 - imageRevealProgress) * 18).toFixed(1)}px)` : "none", transition: "filter 0.3s linear" }}
              />
            )}
            {gameState.answerer && (
              <Typography variant="subtitle2" fontWeight="900" sx={{ color: '#2ecc71', mb: 1, letterSpacing: '0.05em' }}>
                ODPOWIADA: {String(gameState.answerer).toUpperCase()}
              </Typography>
            )}
            {(isMyAnswerTurn || isMyChallengePick) ? (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, width: '100%' }}>
                {isMyAnswerTurn && currentTurnPick ? (
                  <Typography variant="body2" fontWeight="800" sx={{ color: '#2ecc71', textAlign: 'center' }}>
                    Twoja odpowiedź: {currentTurnPick} — oczekuje na ocenę.
                  </Typography>
                ) : isMyChallengePick && gameState.challengerChoice ? (
                  <Typography variant="body2" fontWeight="800" sx={{ color: '#f87171', textAlign: 'center' }}>
                    Twój wariant wyzwania: {gameState.challengerChoice} — oceni host.
                  </Typography>
                ) : (
                  <>
                    <Typography variant="caption" fontWeight="800" sx={{ color: 'rgba(255,255,255,0.6)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {isMyAnswerTurn ? "Wskaż swoją odpowiedź (host zatwierdzi)" : "Wskaż swoją odpowiedź na wyzwanie"}
                    </Typography>
                    {(gameState.questionData.answers || []).map((option, index) => {
                      const eliminated = option === gameState.brzytwaRemoved;
                      return (
                        <Button
                          key={`${index}-${option}`}
                          variant="outlined"
                          disabled={eliminated}
                          onClick={() => sendAnswerPick(code.toUpperCase(), playerName, option, playerIdRef.current)}
                          sx={{
                            justifyContent: 'flex-start', textAlign: 'left', py: 1.5,
                            borderColor: eliminated ? 'rgba(168,85,247,0.4)' : 'rgba(46,204,113,0.4)',
                            color: eliminated ? 'rgba(255,255,255,0.4)' : '#fff',
                            textDecoration: eliminated ? 'line-through' : 'none',
                            '&:hover': { borderColor: '#2ecc71', background: 'rgba(46,204,113,0.08)' }
                          }}
                        >
                          <strong style={{ marginRight: 10, color: eliminated ? '#c084fc' : '#2ecc71' }}>
                            {eliminated ? "✕" : String.fromCharCode(65 + index)}
                          </strong>
                          {option}
                        </Button>
                      );
                    })}
                  </>
                )}
              </Box>
            ) : (gameState.answerRevealed || firstBuzzerMode) && gameState.questionData?.answers?.length > 0 ? (
              <ol className="player-question-card__answers">
                {(gameState.questionData.answers || []).map((option, index) => {
                  const eliminated = option === gameState.brzytwaRemoved;
                  const isAnswererPick = gameState.answerRevealed && option === gameState.answererChoice;
                  const isChallengerPick = gameState.answerRevealed && option === gameState.challengerChoice;
                  const pickFrame = isAnswererPick && isChallengerPick ? "both" : isAnswererPick ? "answerer" : isChallengerPick ? "challenger" : null;
                  return (
                    <li
                      key={`${index}-${option}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        ...(eliminated ? { opacity: 0.5, textDecoration: "line-through" } : {}),
                        ...(pickFrame === "answerer" ? { border: "1px solid rgba(46,204,113,0.7)", background: "rgba(46,204,113,0.14)", borderRadius: "10px", padding: "4px 10px" } : {}),
                        ...(pickFrame === "challenger" ? { border: "1px solid rgba(239,68,68,0.7)", background: "rgba(239,68,68,0.14)", borderRadius: "10px", padding: "4px 10px" } : {}),
                        ...(pickFrame === "both" ? { border: "1px solid rgba(168,85,247,0.8)", background: "linear-gradient(90deg, rgba(46,204,113,0.14), rgba(239,68,68,0.14))", borderRadius: "10px", padding: "4px 10px" } : {}),
                      }}
                    >
                      <span>{eliminated ? "✕" : String.fromCharCode(65 + index)}</span>{option}
                      {(isAnswererPick || isChallengerPick) && (
                        <span style={{ display: "flex", gap: 6, flexShrink: 0, marginLeft: "auto" }}>
                          {isAnswererPick && (
                            <span style={{ fontSize: "0.65rem", fontWeight: 900, color: "#2ecc71", textTransform: "uppercase", letterSpacing: "0.08em", border: "1px solid rgba(46,204,113,0.6)", borderRadius: "6px", padding: "1px 6px", background: "rgba(46,204,113,0.12)" }}>ODP</span>
                          )}
                          {isChallengerPick && (
                            <span style={{ fontSize: "0.65rem", fontWeight: 900, color: "#f87171", textTransform: "uppercase", letterSpacing: "0.08em", border: "1px solid rgba(239,68,68,0.6)", borderRadius: "6px", padding: "1px 6px", background: "rgba(239,68,68,0.12)" }}>WL</span>
                          )}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : gameState.questionData?.answers?.length > 0 ? (
              <Typography variant="caption" sx={{ display: 'block', textAlign: 'center', color: 'rgba(255,255,255,0.4)', fontWeight: 700 }}>
                Opcje odpowiedzi pojawią się po ujawnieniu poprawnej odpowiedzi.
              </Typography>
            ) : null}
          </Paper>
          )}

          {/* Obstawianie przed pytaniem */}
          {bettingRound && !bettingRound.revealed && !bettingRound.settled && isApproved && (
            <Paper sx={{ p: 3, background: 'rgba(234, 179, 8, 0.07)', border: '1px solid rgba(234, 179, 8, 0.3)', borderRadius: '20px' }}>
              <Typography variant="subtitle2" fontWeight="900" sx={{ color: '#eab308', mb: 1.5, textTransform: 'uppercase', letterSpacing: '1px' }}>
                Obstawianie
              </Typography>
              {!bettingAnswerer ? (
                <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>
                  Mistrz gry wybiera, kto odpowiada…
                </Typography>
              ) : String(playerName).toLowerCase() === bettingAnswerer.toLowerCase() ? (
                <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>
                  Ty odpowiadasz — obserwuj.
                </Typography>
              ) : myBetChoice ? (
                <Typography variant="body2" sx={{ color: '#eab308', fontWeight: 900 }}>
                  Twój typ: {myBetChoice === "yes" ? "ODPOWIE DOBRZE" : "PUDŁO"} — czekaj na pytanie.
                </Typography>
              ) : (
                <>
                  <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.75)', fontWeight: 700, mb: 1.5 }}>
                    Czy <strong>{bettingAnswerer}</strong> odpowie dobrze na to pytanie? Typujesz tylko na podstawie kategorii — pytanie zobaczysz po złożeniu typów.
                  </Typography>
                  <Box sx={{ display: 'flex', gap: 1.5 }}>
                    <Button
                      variant="contained"
                      onClick={() => handlePlaceBet("yes")}
                      sx={{ flex: 1, background: '#2ecc71', color: '#000', fontWeight: 900, borderRadius: '12px', '&:hover': { background: '#27ae60' } }}
                    >
                      TAK — TRAFI
                    </Button>
                    <Button
                      variant="contained"
                      onClick={() => handlePlaceBet("no")}
                      sx={{ flex: 1, background: '#ef4444', color: '#fff', fontWeight: 900, borderRadius: '12px', '&:hover': { background: '#dc2626' } }}
                    >
                      NIE — PUDŁO
                    </Button>
                  </Box>
                  <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'rgba(255,255,255,0.45)', fontWeight: 600 }}>
                    Trafiony typ: +1 pkt. Pudło: −1 pkt.
                  </Typography>
                </>
              )}
            </Paper>
          )}

          {/* Tryb buzzera dla wyznaczenia pierwszego gracza */}
          {isApproved && gameState?.chooserBuzzer && !gameState?.isQuestionActive && (
            <Paper sx={{ p: 3, background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '20px', textAlign: 'center' }}>
              <Typography variant="h6" fontWeight="900" sx={{ color: '#f87171', textTransform: 'uppercase' }}>
                Kto pierwszy, ten lepszy
              </Typography>
              <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.7)', fontWeight: 600, mt: 0.5 }}>
                Pierwszy buzzer zostaje wyznaczającym.
              </Typography>
            </Paper>
          )}

          {/* Wybierający: kategoria / odpowiadający / pojedynek */}
          {isApproved && pickModeActive && isChooser && (
            <Paper sx={{ p: 3, background: 'rgba(46, 204, 113, 0.08)', border: '1px solid rgba(46, 204, 113, 0.35)', borderRadius: '20px' }}>
              {myPendingPick ? (
                <Typography variant="body2" sx={{ color: '#eab308', fontWeight: 800 }}>
                  Twój wybór ({myPendingPick.kind === "category" ? "kategoria" : myPendingPick.kind === "answerer" ? "odpowiadający" : "przeciwnik"}: {myPendingPick.value}) czeka na zatwierdzenie hosta.
                </Typography>
              ) : !gameState.isQuestionActive ? (
                <>
                  <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.75)', fontWeight: 700, mb: 1 }}>
                    Wybierz kategorię na następne pytanie:
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxHeight: '40vh', overflowY: 'auto' }}>
                    {(gameState.categories || [])
                      .filter((cat) => cat.remainingQuestions == null || cat.remainingQuestions > 0)
                      .map((cat) => {
                      const catIcons = getCategoryTypeIcons(cat, gameState.answererMode === "buzzer");
                      return (
                        <Button key={cat.name} variant="outlined" onClick={() => sendPick("category", cat.name)} sx={{ color: '#fff', borderColor: 'rgba(46,204,113,0.4)', justifyContent: 'flex-start', textTransform: 'none' }}>
                          {cat.name}
                          <Box component="span" sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                            {catIcons.map((Icon, iconIndex) => (
                              <Icon key={iconIndex} sx={{ fontSize: '1rem', color: 'rgba(255,255,255,0.8)' }} />
                            ))}
                          </Box>
                        </Button>
                      );
                    })}
                  </Box>
                </>
              ) : !gameState.answerer && !gameState.circle && !firstBuzzerMode && ["standard", "illustrated", "forehead", "album", "circle"].includes(catType) ? (
                <>
                  <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.75)', fontWeight: 700, mb: 1 }}>
                    {catType === "circle" ? "Wybierz pierwszego gracza:" : "Wybierz, kto odpowiada:"}
                  </Typography>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {(gameState.players || []).map((p) => {
                      const isBlocked = p.name === gameState.blockedAnswerer;
                      return (
                        <Button key={p.name} size="small" variant="outlined" disabled={isBlocked} onClick={() => sendPick("answerer", p.name)} sx={{ color: isBlocked ? 'rgba(255,255,255,0.3)' : '#fff', borderColor: 'rgba(46,204,113,0.4)', opacity: isBlocked ? 0.4 : 1, textDecoration: isBlocked ? 'line-through' : 'none' }}>
                          {p.name}
                        </Button>
                      );
                    })}
                  </Box>
                </>
              ) : firstBuzzerMode && !gameState.answerer ? (
                <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.75)', fontWeight: 700 }}>
                  Pytanie na buzzer — odpowiada pierwszy, kto uderzy w ZGŁOŚ SIĘ.
                </Typography>
              ) : catType === "duel" && !gameState.duelPair ? (
                <>
                  <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.75)', fontWeight: 700, mb: 1 }}>
                    Pojedynek: wskaż dwie osoby (możesz siebie + kogoś albo dwie inne osoby):
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 1.5 }}>
                    <select value={duelFirst} onChange={(e) => setDuelFirst(e.target.value)} style={{ background: 'rgba(0,0,0,0.35)', color: '#fff', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '12px', padding: '10px 12px', fontWeight: 700 }}>
                      <option value="">Pierwszy zawodnik…</option>
                      {(gameState.players || []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                    </select>
                    <select value={duelSecond} onChange={(e) => setDuelSecond(e.target.value)} style={{ background: 'rgba(0,0,0,0.35)', color: '#fff', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '12px', padding: '10px 12px', fontWeight: 700 }}>
                      <option value="">Drugi zawodnik…</option>
                      {(gameState.players || []).filter((p) => p.name !== duelFirst).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                    </select>
                    <Button
                      variant="contained"
                      disabled={!duelFirst || !duelSecond}
                      onClick={() => sendPick("duel")}
                      sx={{ background: '#eab308', color: '#000', fontWeight: 900, borderRadius: '12px' }}
                    >
                      WYŚLIJ POJEDYNEK
                    </Button>
                  </Box>
                </>
              ) : null}
            </Paper>
          )}
          {/* WIEM LEPIEJ - wyzwanie */}
          {gameState.wiemLepiejChallenge && isApproved && (
            <Paper sx={{ p: 3, background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '20px' }}>
              {gameState.wiemLepiejChallenge.challenger === playerName ? (
                <Typography variant="body2" sx={{ color: '#f87171', fontWeight: 800 }}>
                  TWOJE WYZWANIE WIEM LEPIEJ jest aktywne — wskaż swoją odpowiedź powyżej, równolegle z {gameState.answerer || "odpowiadającym"}. Jeśli on odpowie dobrze, Twój wybór nie będzie się liczył (−1 pkt).
                </Typography>
              ) : gameState.answerer === playerName ? (
                <>
                  <Typography variant="body2" sx={{ color: '#fff', fontWeight: 800, mb: 1.5 }}>
                    {gameState.wiemLepiejChallenge.challenger} mówi WIEM LEPIEJ. Przyznajesz, że nie znasz odpowiedzi?
                  </Typography>
                  <Button
                    variant="contained"
                    disabled={Boolean(gameState.answerRevealed)}
                    onClick={() => concedeWiemLepiej(code.toUpperCase(), playerName, playerIdRef.current)}
                    sx={gameState.answerRevealed
                      ? { background: '#475569', color: 'rgba(255,255,255,0.45)', fontWeight: 900, borderRadius: '12px', cursor: 'not-allowed' }
                      : { background: '#ef4444', color: '#fff', fontWeight: 900, borderRadius: '12px' }}
                  >
                    PRZYZNAJĘ — NIE WIEM (−1 pkt, on +1 i wyznacza)
                  </Button>
                </>
              ) : (
                <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>
                  {gameState.wiemLepiejChallenge.challenger} rzucił wyzwanie WIEM LEPIEJ.
                </Typography>
              )}
            </Paper>
          )}

          {/* BRZYTWA - ratownik usuwający złą odpowiedź */}
          {gameState.isQuestionActive && isApproved && !firstBuzzerMode && gameState.brzytwaEnabled !== false && !gameState.brzytwaUsed && !gameState.answerRevealed && gameState.answerer && gameState.answerer.toLowerCase() === playerName.toLowerCase() && (gameState.questionData?.answers?.length || 0) > 2 && (
            <Button
              variant="contained"
              onClick={() => sendBrzytwa(code.toUpperCase(), playerName, playerIdRef.current)}
              sx={{ width: '100%', background: 'linear-gradient(135deg,#7c3aed,#a855f7)', color: '#fff', fontWeight: 900, borderRadius: '12px', py: 1.5, mb: 1, '&:hover': { background: '#6d28d9' } }}
            >
              BRZYTWA — usuń złą odpowiedź
            </Button>
          )}

          {/* Interface: Buzzer, Auction or Writing */}
          {gameState.isWriting ? (
             gameState.answerRevealed ? null : (
             <Paper sx={{ p: 4, textAlign: 'center', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(46, 204, 113, 0.2)', borderRadius: '24px' }}>
                <Typography variant="h6" fontWeight="900" sx={{ mb: 2, color: '#fff' }}>
                    TWOJA ODPOWIEDŹ
                </Typography>

                {!answerWindowOpen && !isAnswerConfirmed && answerDeliveryStatus !== "waiting" && answerDeliveryStatus !== "sending" && (
                  <Typography className="player-answer-closed" role="status" aria-live="polite">
                    {!gameState.isQuestionActive
                      ? "Prowadzący nie otworzył jeszcze rundy odpowiedzi."
                      : Number(gameState.questionData?.remainingSeconds) === 0
                        ? "Czas minął. Odpowiedzi są zamknięte."
                        : "Odpowiedzi są wstrzymane. Czekaj na uruchomienie licznika przez prowadzącego."}
                  </Typography>
                )}

                {gameState.inputMethod === 'drawing' ? (
                    <DrawingCanvas onUpdate={handleAnswerUpdate} initialValue={answer} disabled={!isApproved || !answerWindowOpen || isAnswerConfirmed || isAnswerSending} />
                ) : (
                    <TextField
                        fullWidth
                        multiline
                        rows={3}
                        value={answer}
                        onChange={(e) => handleAnswerUpdate(e.target.value)}
                        disabled={!isApproved || !answerWindowOpen || isAnswerConfirmed || isAnswerSending}
                        placeholder="Wpisz swoją odpowiedź tutaj..."
                        variant="outlined"
                        sx={{ mb: 3 }}
                    />
                )}

                <Button
                    fullWidth
                    variant="contained"
                    size="large"
                    disabled={!isApproved || !answer || !answerWindowOpen || isAnswerConfirmed || isAnswerSending || answerDeliveryStatus === "waiting"}
                    onClick={handleConfirmAnswer}
                    startIcon={isAnswerConfirmed ? null : <SendIcon />}
                    sx={{ 
                        mt: 2,
                        height: '64px',
                        background: isAnswerConfirmed ? 'rgba(46, 204, 113, 0.2)' : '#2ecc71', 
                        color: isAnswerConfirmed ? '#2ecc71' : '#000', 
                        fontWeight: '900', 
                        borderRadius: '16px',
                        '&:hover': { background: isAnswerConfirmed ? 'rgba(46, 204, 113, 0.2)' : '#27ae60' }
                    }}
                >
                    {isAnswerConfirmed ? "WYSŁANO" : isAnswerSending ? "WYSYŁANIE..." : answerDeliveryStatus === "waiting" ? "OCZEKIWANIE NA POTWIERDZENIE..." : !answerWindowOpen ? "ODPOWIEDZI ZAMKNIĘTE" : answerDeliveryStatus === "error" ? "SPRÓBUJ PONOWNIE" : "ZATWIERDŹ ODPOWIEDŹ"}
                </Button>
                {answerDeliveryStatus === "error" && (
                  <Typography
                    role="status"
                    aria-live="polite"
                    sx={{ mt: 1.5, color: "#fca5a5", fontWeight: 700 }}
                  >
                    Nie otrzymano potwierdzenia. Możesz wysłać odpowiedź ponownie.
                  </Typography>
                )}
             </Paper>
             )
          ) : gameState.isWheel ? (
             <Paper sx={{ p: 4, textAlign: 'center', background: 'rgba(234, 179, 8, 0.08)', border: '1px solid rgba(234, 179, 8, 0.35)', borderRadius: '24px' }}>
                <Typography variant="h6" fontWeight="900" sx={{ mb: 2, color: '#eab308' }}>
                    KOŁO FORTUNY
                </Typography>
                {wheelState?.phrase && (
                  <Typography
                    sx={{ fontSize: { xs: '1.05rem', sm: '1.5rem' }, fontWeight: 900, letterSpacing: { xs: '1px', sm: '2px' }, mb: 2, minHeight: '2.2em', color: '#fff', lineHeight: 1.4, maxWidth: '100%', wordBreak: 'break-word', overflowWrap: 'break-word' }}
                    aria-label="Hasło do odgadnięcia"
                  >
                    {revealWheelPhrase(wheelState.phrase, wheelGuessed).map((character, index) => (
                      <Box component="span" key={index} sx={{ opacity: character === "_" ? 0.3 : 1, mx: character === " " ? 0.4 : 0 }}>
                        {character === " " ? "\u00A0" : character}
                      </Box>
                    ))}
                  </Typography>
                )}
                {isMyWheelTurn ? (
                  <>
                    {wheelDrawnValue === null && (
                      <Button
                        variant="outlined"
                        disabled={!isApproved}
                        onClick={() => handleWheelControl('buyVowel')}
                        sx={{ mb: 2, color: '#eab308', borderColor: 'rgba(234,179,8,0.5)', fontWeight: 900, borderRadius: '12px' }}
                      >
                        KUP SAMOGŁOSKĘ ({wheelState?.vowelCost ?? 1} pkt)
                      </Button>
                    )}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'center', mb: 3, maxWidth: 420, mx: 'auto' }}>
                      {WHEEL_LETTERS.filter((letter) => !wheelGuessed.includes(letter)).map((letter) => {
                        const vowel = isWheelVowel(letter);
                        const needsVowelPurchase = vowel && wheelDrawnValue !== "freeVowel";
                        const needsConsonantTurn = !vowel && wheelDrawnValue === "freeVowel";
                        const letterDisabled = !isApproved || wheelDrawnValue === null || needsVowelPurchase || needsConsonantTurn;
                        return (
                          <Button
                            key={letter}
                            size="small"
                            variant="outlined"
                            disabled={letterDisabled}
                            onClick={() => handleWheelControl('letter', { letter })}
                            sx={{
                              minWidth: 46,
                              color: letterDisabled ? 'rgba(255,255,255,0.3)' : '#fff',
                              borderColor: vowel ? 'rgba(96,165,250,0.55)' : 'rgba(255,255,255,0.25)',
                              fontWeight: 900,
                              borderRadius: '10px',
                              opacity: letterDisabled ? 0.5 : 1,
                            }}
                          >
                            {letter}
                          </Button>
                        );
                      })}
                    </Box>
                    {wheelDrawnValue === null && (
                      <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                        <Button
                          variant="contained"
                          disabled={!isApproved}
                          onClick={() => handleWheelControl(wheelSpinning ? 'stop' : 'start')}
                          sx={wheelSpinning
                            ? { background: '#ef4444', color: '#fff', fontWeight: 900, px: 5 }
                            : { background: '#eab308', color: '#111827', fontWeight: 900, px: 5 }}
                        >
                          {wheelSpinning ? 'STOP' : 'START'}
                        </Button>
                      </Box>
                    )}
                  </>
                ) : (
                  <Typography sx={{ color: 'rgba(255,255,255,0.65)', fontWeight: 700 }}>
                    Tura: {wheelState?.turnPlayer || "—"}
                  </Typography>
                )}
                {wheelState && (
                  <>
                    <Typography variant="caption" sx={{ display: 'block', mt: 2.5, color: 'rgba(255,255,255,0.6)', fontWeight: 700 }}>
                      Wyniki rundy:{' '}
                      {(gameState?.players || []).map((p, index) => (
                        <span key={p.name}>
                          {index > 0 && ' · '}
                          {p.name} <Box component="span" sx={{ color: '#eab308', fontWeight: 900 }}>+{wheelState.roundPoints?.[p.name] || 0}</Box>
                        </span>
                      ))}
                    </Typography>
                    {wheelStandings.length > 0 && (
                      <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                        <Typography variant="caption" sx={{ display: 'block', mb: 0.5, color: '#38bdf8', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '1px' }}>
                          Klasyfikacja kół
                        </Typography>
                        {wheelStandings.map((p, index) => (
                          <Typography key={p.name} variant="caption" sx={{ display: 'block', color: index === 0 ? '#fff' : 'rgba(255,255,255,0.6)', fontWeight: index === 0 ? 900 : 600 }}>
                            {index + 1}. {p.name} — {p.wheelPoints} pkt
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </>
                )}
             </Paper>
          ) : gameState.circle ? (
             <Paper sx={{ p: 4, textAlign: 'center', background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.35)', borderRadius: '24px' }}>
                <Typography variant="h6" fontWeight="900" sx={{ mb: 1, color: '#38bdf8' }}>
                    KOŁOWA
                </Typography>
                <Typography variant="h5" fontWeight="900" sx={{ color: '#fff', mb: gameState.circle.eliminated?.length ? 1 : 2 }}>
                    Rozpoczyna: {gameState.circle.order?.[0] || "—"}
                </Typography>
                {(gameState.circle.eliminated || []).length > 0 && (
                  <Typography variant="caption" sx={{ display: 'block', color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>
                    Odpadli: {(gameState.circle.eliminated || []).join(", ")}
                  </Typography>
                )}
             </Paper>
          ) : gameState.isAuction ? (
             <Paper sx={{ p: 4, textAlign: 'center', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(46, 204, 113, 0.2)', borderRadius: '24px', opacity: gameState.isBiddingClosed ? 0.6 : 1 }}>
                {gameState.auctionStage === 3 ? (
                    <Box sx={{ py: 2 }}>
                        <Typography variant="h6" fontWeight="900" sx={{ color: '#eab308', mb: 1 }}>WYGRYWA:</Typography>
                        {getWinner() ? (
                            <>
                                <Typography variant="h4" fontWeight="900" sx={{ color: '#fff' }}>{getWinner()[0]}</Typography>
                                <Typography variant="h5" fontWeight="900" sx={{ color: '#eab308' }}>{getWinner()[1]}</Typography>
                            </>
                        ) : (
                            <Typography variant="h5" fontWeight="900" sx={{ color: '#fff' }}>BRAK OFERT</Typography>
                        )}
                    </Box>
                ) : (
                    <>
                        <Typography variant="h6" fontWeight="900" sx={{ mb: 1, opacity: 0.8, color: '#2ecc71' }}>
                            {gameState.isBiddingClosed ? "LICYTACJA ZAKOŃCZONA" : "TWOJA LICYTACJA"}
                        </Typography>
                        <Typography variant="h4" sx={{ display: 'block', mb: 3, fontWeight: '900', color: '#fff' }}>
                            {getCurrentBid()}
                        </Typography>
                        
                        {!gameState.isBiddingClosed && (
                            <>
                                <Box sx={{ display: 'flex', gap: 2, mb: 3 }}>
                                    <TextField
                                        type="number"
                                        fullWidth
                                        value={bidAmount}
                                        disabled={!isApproved}
                                        onChange={(e) => setBidAmount(e.target.value)}
                                        placeholder="Ile dajesz?"
                                        sx={{ 
                                            '& .MuiInputBase-input': { textAlign: 'center', fontSize: '24px', fontWeight: '900', color: '#fff' },
                                            '& .MuiOutlinedInput-root': { borderRadius: '16px' }
                                        }}
                                    />
                                    <Button 
                                        variant="contained" 
                                        onClick={handleSendBid}
                                        disabled={!isApproved || !bidAmount || !isBidValid(parseInt(bidAmount, 10))}
                                        sx={{ background: '#2ecc71', color: '#000', fontWeight: '900', px: 4, borderRadius: '16px', '&:hover': { background: '#27ae60' } }}
                                    >
                                        DAJĘ!
                                    </Button>
                                    <Button 
                                        variant="outlined"
                                        onClick={handleWithdrawBid}
                                        disabled={!isApproved || getCurrentBid() <= 0}
                                        sx={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)', fontWeight: '900', px: 3, borderRadius: '16px' }}
                                    >
                                        ✕
                                    </Button>
                                </Box>
                                <Box sx={{ display: 'flex', gap: 1 }}>
                                    {[1, 5, 10, 50].map(val => (
                                        <Button 
                                            key={val}
                                            variant="outlined" 
                                            fullWidth 
                                            disabled={!isApproved}
                                            onClick={() => {
                                                if (!isApproved) return;
                                                const next = (getMaxBid() + val).toString();
                                                setBidAmount(next);
                                                submitBid(code.toUpperCase(), playerName, next, playerIdRef.current);
                                            }}
                                            sx={{ color: '#2ecc71', borderColor: 'rgba(46, 204, 113, 0.3)', fontWeight: '800', borderRadius: '12px' }}
                                        >
                                            +{val}
                                        </Button>
                                    ))}
                                </Box>
                            </>
                        )}
                    </>
                )}
             </Paper>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', alignItems: 'center' }}>
                {gameState?.isQuestionActive && (gameState?.buzzerQueue || []).length > 0 && (
                  <Paper sx={{ p: 1.5, width: '100%', background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '14px', textAlign: 'center' }}>
                    <Typography variant="caption" sx={{ display: 'block', color: 'rgba(255,255,255,0.55)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '1px', mb: 0.5 }}>
                      Kolejka buzera
                    </Typography>
                    {(gameState.buzzerQueue || []).map((b, i) => (
                      <Typography key={`${b.player}-${i}`} variant="body2" sx={{ fontWeight: i === 0 ? 900 : 600, color: i === 0 ? '#fde047' : 'rgba(255,255,255,0.75)' }}>
                        {i + 1}. {b.player}
                      </Typography>
                    ))}
                  </Paper>
                )}
                {canBuzz && (
                <button
                  type="button"
                  onClick={handleBuzzer}
                  className="player-buzzer"
                  aria-label={gameState.isAuction ? "Zgłoś ofertę w licytacji" : "Zgłoś się do odpowiedzi"}
                >
                  <SensorsIcon aria-hidden="true" />
                  <span>{gameState.isAuction ? "LICYTUJ" : "ZGŁOŚ SIĘ"}</span>
                  <small>{gameState.isAuction ? "dotknij, aby podbić" : "naciśnij buzzer"}</small>
                </button>
                )}

                {canUseWiemLepiej && (
                  <Button
                    className="player-wiem-lepiej"
                    startIcon={<AutoAwesomeIcon />}
                    onClick={handleWiemLepiej}
                    disabled={!isApproved}
                    variant="outlined"
                  >
                    WIEM LEPIEJ
                  </Button>
                )}
            </Box>
          )}

          {/* Odpowiedzi wszystkich graczy - widoczne po POKAŻ ODPOWIEDŹ */}
          {gameState.isWriting && gameState.answerRevealed && Object.keys(gameState.playerAnswers || {}).length > 0 && (
            <Paper sx={{ p: 3, background: 'rgba(46, 204, 113, 0.06)', border: '1px solid rgba(46, 204, 113, 0.3)', borderRadius: '20px' }}>
              <Typography variant="subtitle2" fontWeight="900" sx={{ color: '#2ecc71', mb: 2, textTransform: 'uppercase', letterSpacing: '1px' }}>
                ODPOWIEDZI GRACZY
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {Object.entries(gameState.playerAnswers).map(([name, pa]) => {
                  const ans = pa?.answer;
                  if (!ans) return null;
                  const isImg = ans.startsWith("data:image") || ans.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i) || ans.startsWith("http");
                  const imgSrc = isImg ? (ans.startsWith("data:image") || ans.startsWith("http") || ans.startsWith("/") ? ans : `/${ans}`) : null;
                  return (
                    <Box key={name}>
                      <Typography variant="subtitle2" fontWeight="900" sx={{ color: '#fff', mb: 0.5 }}>{name}</Typography>
                      {isImg ? (
                        <img
                          src={imgSrc}
                          alt={`Odpowiedź ${name}`}
                          style={{ maxWidth: '100%', maxHeight: '180px', borderRadius: '10px', objectFit: 'contain', border: '1px solid rgba(255,255,255,0.12)' }}
                        />
                      ) : (
                        <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.85)', fontWeight: 600, wordBreak: 'break-word' }}>
                          {ans}
                        </Typography>
                      )}
                    </Box>
                  );
                })}
              </Box>
            </Paper>
          )}

          {/* Wyniki Graczy */}
          <Typography variant="subtitle2" fontWeight="800" sx={{ color: 'rgba(255,255,255,0.4)', textAlign: 'center' }}>AKTUALNE WYNIKI</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            {gameState.players?.map((player, i) => (
                <Paper key={i} sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.2)' }}>
                    <Typography variant="body2" fontWeight="700">{player.name}</Typography>
                    <Typography variant="body2" fontWeight="900" color="#2ecc71">{player.points}</Typography>
                </Paper>
            ))}
          </Box>
        </Box>
      )}
      <GameRulesModal open={showRules} onClose={() => setShowRules(false)} scoring={getQuizScoring({ scoring: gameState?.scoring })} />
    </Box>
  );
};

export default PlayerView;
