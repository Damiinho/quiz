import { useState, useEffect, useCallback, useContext, useRef, useMemo } from "react";
import { Typography, Paper, Modal, IconButton, Box } from "@mui/material";
import PropTypes from "prop-types";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PauseIcon from "@mui/icons-material/Pause";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import GavelIcon from "@mui/icons-material/Gavel";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CenterFocusStrongIcon from "@mui/icons-material/CenterFocusStrong";
import HourglassBottomIcon from "@mui/icons-material/HourglassBottom";
import ReplayIcon from "@mui/icons-material/Replay";
import CloseIcon from "@mui/icons-material/Close";
import { AppContext } from "../../contexts/AppContext";
import AnswerButton from "./AnswerButton";
import WheelQuestion from "./WheelQuestion";
import { circlePlacePoints } from "../../utils/quizScoring";
import GameTimer from "./GameTimer";
import { reactNodeToText } from "../../utils/quizStorage";

const IMAGE_REVEAL_MS = 12000;

const getQuestionFontSize = (text = "") => {
  const len = String(text).length;
  if (len > 250) return "clamp(1.1rem, 2.2vw, 1.6rem)";
  if (len > 140) return "clamp(1.3rem, 2.8vw, 2.1rem)";
  if (len > 70) return "clamp(1.5rem, 3.4vw, 2.6rem)";
  return "clamp(1.8rem, 4vw, 3.25rem)";
};

const getHiddenQuestionFontSize = (text = "") => {
  const len = String(text).length;
  if (len > 220) return "clamp(0.72rem, 1vw, 0.95rem)";
  if (len > 120) return "clamp(0.85rem, 1.4vw, 1.1rem)";
  if (len > 60) return "clamp(1rem, 1.8vw, 1.35rem)";
  if (len > 25) return "clamp(1.2rem, 2.3vw, 1.8rem)";
  return "clamp(1.5rem, 3vw, 2.35rem)";
};

const getHiddenQuestionLengthClass = (text = "") => {
  const length = String(text).trim().length;
  if (length <= 3) return "compact";
  if (length <= 24) return "regular";
  return "long";
};

const shuffleAnswers = (answers) => {
  const shuffled = [...answers];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
};

const getCategoryAccent = (name = "") => {
  const accents = ["#2ecc71", "#a855f7", "#3b82f6", "#ef4444", "#eab308", "#6366f1"];
  const seed = String(name).split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  return accents[seed % accents.length];
};

const getQuestionAccent = (category) => category?.accent || getCategoryAccent(category?.name);

const getCategoryBackground = (accent) => `radial-gradient(circle at 50% 12%, ${accent}99 0%, ${accent}45 44%, rgba(15, 23, 42, 0.08) 100%), linear-gradient(135deg, ${accent}26, rgba(15, 23, 42, 0.32))`;

const Question = ({ category }) => {
  const { 
    gameSettings, 
    showAnswer, 
    isAudioPlaying, 
    setIsAudioPlaying,
    appSettings,
    setAppSettings,
    auctionBids,
    auctionStage,
    isQuestionActive,
    playerAnswers,
    closeCategory,
    finishQuestion,
    wheelRoundState,
    setWheelRoundState,
    recordWheelRoundAction,
    toggleAnswer,
    raiseAuctionBid,
    withdrawAuctionBid,
    advanceAuctionStageGame,
    resolveAuctionResult,
    auctionPassivePenalized,
    penalizeAuctionPassive,
    wheelControlEvent,
    setCurrentQuestionData,
    bettingRound,
    awardBetPoints,
    answerer,
    answererChoice,
    challengerChoice,
    answerPickEvent,
    wiemLepiejRejectEvent,
    setAnswererPick,
    evaluateAnswer,
    answerDeltaFor,
    foreheadQuestions,
    adjustForeheadQuestions,
    quizScoring,
    questionPoints,
    brzytwaRemoved,
    brzytwaUsed,
    requestBrzytwa,
    pendingPicks,
    approvePendingPick,
    rejectPendingPick,
    duelPair,
    setDuelPair,
    duelDraftPair,
    setDuelDraftPair,
    circleRound,
    startCircleRound,
    circleEliminate,
    circleSetCurrent,
    circleUndo,
    resolveDuelOutcome,
    chooser,
    drawRandomChooser,
    wiemLepiejChallenge,
    assignChooser,
    buzzerOverride,
    setQuestionBuzzerMode,
  } = useContext(AppContext);
  const [answerEvaluated, setAnswerEvaluated] = useState(false);
  const [evalResult, setEvalResult] = useState(null);
  const [showBettingPanel, setShowBettingPanel] = useState(false);
  // Pojedynek: host najpierw wybiera wynik (zwycięzca/remis), potem
  // przydziela punkty, na końcu przechodzi do następnej rundy.
  const [duelOutcome, setDuelOutcome] = useState(null);
  const [duelAwarded, setDuelAwarded] = useState({ plus: false, minus: false, draw: false });
  const [duelFirstPick, setDuelFirstPick] = useState("");
  const [duelSecondPick, setDuelSecondPick] = useState("");
  const [circleAwardReady, setCircleAwardReady] = useState(false);
  const [circleAwarded, setCircleAwarded] = useState({});

  const [wiemLepiejNotify, setWiemLepiejNotify] = useState(null);
  const [answerPickToast, setAnswerPickToast] = useState(null);
  const [isContextOpen, setIsContextOpen] = useState(false);
  const prevWiemLepiejRef = useRef(Object.fromEntries(
    gameSettings.players.map((player) => [player.name, player.wiemLepiejUsed || 0])
  ));

  const selectedQuestion = useMemo(() => {
    if (!category?.list) return null;
    const unanswered = category.list.filter((q) => !q.done);
    if (unanswered.length === 0) return null;
    const questionsWithNo = unanswered.filter((q) => q.no != null);
    if (category?.randomizeQuestions) {
      return unanswered[Math.floor(Math.random() * unanswered.length)];
    }
    if (questionsWithNo.length > 0) {
      return [...questionsWithNo].sort((a, b) => a.no - b.no)[0];
    }
    return unanswered[0];
  }, [category]);

  const shuffledAnswers = useMemo(
    () => shuffleAnswers(selectedQuestion?.answers || []),
    [selectedQuestion]
  );

  useEffect(() => {
    setDuelOutcome(null);
    setDuelAwarded({ plus: false, minus: false, draw: false });
    setDuelFirstPick("");
    setDuelSecondPick("");
    setCircleAwardReady(false);
    setCircleAwarded({});
  }, [duelPair, selectedQuestion]);

  // Zatwierdzony wybór wyznaczającego wpada do selectów hosta -
  // pojedynek startuje dopiero po kliknięciu "USTAW POJEDYNEK".
  useEffect(() => {
    if (Array.isArray(duelDraftPair) && duelDraftPair[0] && duelDraftPair[1]) {
      setDuelFirstPick(duelDraftPair[0]);
      setDuelSecondPick(duelDraftPair[1]);
      setDuelDraftPair(null);
    }
  }, [duelDraftPair, setDuelDraftPair]);

  const questionContext = selectedQuestion?.context?.trim();
  const questionAccent = getQuestionAccent(category);
  const shouldRevealImage = Boolean(
    category?.type === "illustrated"
    && category?.revealImage === true
    && selectedQuestion?.image
    && !showAnswer
  );

  useEffect(() => {
    setIsContextOpen(false);
  }, [selectedQuestion?.no, selectedQuestion?.question, category?.name]);

  useEffect(() => {
    gameSettings.players.forEach((player) => {
        const prevUsed = prevWiemLepiejRef.current[player.name] || 0;
        const currentUsed = player.wiemLepiejUsed || 0;
        if (currentUsed > prevUsed && isQuestionActive) {
            setWiemLepiejNotify(player.name);
            setTimeout(() => setWiemLepiejNotify(null), 3500);
        }
        prevWiemLepiejRef.current[player.name] = currentUsed;
    });
  }, [gameSettings.players, isQuestionActive]);

  useEffect(() => {
    if (!answerPickEvent?.nonce) return;
    setAnswerPickToast(answerPickEvent.target === "challenger"
      ? "Wyzywający zaznaczył swoją odpowiedź"
      : "Odpowiadający zaznaczył swoją odpowiedź");
    const t = setTimeout(() => setAnswerPickToast(null), 3500);
    return () => clearTimeout(t);
  }, [answerPickEvent]);

  useEffect(() => {
    if (!wiemLepiejRejectEvent?.nonce) return;
    setAnswerPickToast(`${wiemLepiejRejectEvent.player}: WIEM LEPIEJ odrzucone — ${wiemLepiejRejectEvent.reason}`);
    const t = setTimeout(() => setAnswerPickToast(null), 3500);
    return () => clearTimeout(t);
  }, [wiemLepiejRejectEvent]);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [enlargedImage, setEnlargedImage] = useState(null);
  const [selectedAnswerIndex, setSelectedAnswerIndex] = useState(null);
  const [answerAnnouncement, setAnswerAnnouncement] = useState("");
  const [showHiddenQuestion, setShowHiddenQuestion] = useState(false);
  const [quickTimerSeconds, setQuickTimerSeconds] = useState(null);
  const [isQuickTimerRunning, setIsQuickTimerRunning] = useState(false);
  const [imageRevealStartedAt, setImageRevealStartedAt] = useState(null);
  const [imageRevealProgress, setImageRevealProgress] = useState(1);
  const [auctionWinnerPick, setAuctionWinnerPick] = useState(null);

  useEffect(() => {
    if (!shouldRevealImage || !imageRevealStartedAt) {
      setImageRevealProgress(1);
      return undefined;
    }
    setImageRevealProgress(0);
    const interval = window.setInterval(() => {
      setImageRevealProgress(Math.min(1, (Date.now() - imageRevealStartedAt) / IMAGE_REVEAL_MS));
    }, 100);
    return () => window.clearInterval(interval);
  }, [shouldRevealImage, imageRevealStartedAt]);
  const audioRef = useRef(null);
  const audioTickRef = useRef(null);
  const audioRevealRef = useRef(null);
  const audioZegarRef = useRef(null);
  const audioKoniecRef = useRef(null);

  const questionTimerSeconds = selectedQuestion?.timerSeconds || category?.timerSeconds || 30;
  const shouldShowTimer = category?.type === "auction" || category?.type === "openAnswer";
  const [timer, setTimer] = useState(questionTimerSeconds);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  // openAnswer: host klika +/-1 pod odpowiedziami - kliknięcia sumują
  // się w wynik, który nalicza się dopiero przy NASTĘPNE.
  const [openAnswerScores, setOpenAnswerScores] = useState({});
  const [crackType, setCrackType] = useState("crack-h");
  const [bgTheme, setBgTheme] = useState(null);
  const timerRef = useRef(null);
  const albumAutoOpenPendingRef = useRef(false);
  const answererLiveRef = useRef(answerer);
  answererLiveRef.current = answerer;
  const quizModeLiveRef = useRef(gameSettings.quiz?.answererMode);
  quizModeLiveRef.current = gameSettings.quiz?.answererMode;

  const allAlbumImages = useMemo(() => selectedQuestion?.images || [], [selectedQuestion]);
  const albumAnswerImage = useMemo(() => {
    if (selectedQuestion?.correctAnswerImage) return selectedQuestion.correctAnswerImage;
    if (allAlbumImages.length > 1) return allAlbumImages[allAlbumImages.length - 1];
    return null;
  }, [selectedQuestion, allAlbumImages]);
  const albumRiddleImages = useMemo(() => {
    if (albumAnswerImage && allAlbumImages.length > 1 && allAlbumImages[allAlbumImages.length - 1] === albumAnswerImage) {
      return allAlbumImages.slice(0, -1);
    }
    return allAlbumImages;
  }, [allAlbumImages, albumAnswerImage]);

  const playerQuestionImage = category.type === "album"
    ? (showAnswer ? albumAnswerImage : albumRiddleImages[currentImageIndex] || albumRiddleImages[0] || null)
    : selectedQuestion?.image || null;

  // Buzzer jest właściwością kategorii; pytanie jest tylko fallbackiem
  // dla starych quizów, w których flaga siedziała na pytaniu. "none"
  // traktujemy jak brak ustawienia, żeby nie zablokować fallbacku.
  const questionBuzzerMode = buzzerOverride
    || ((category?.buzzerMode && category.buzzerMode !== "none")
      ? category.buzzerMode
      : (selectedQuestion?.buzzerMode || "none"));

  useEffect(() => {
    if (!selectedQuestion) {
      setCurrentQuestionData(null);
      return;
    }
    setCurrentQuestionData({
      categoryName: category.name,
      question: reactNodeToText(selectedQuestion.question),
      answers: Array.isArray(selectedQuestion.answers) ? shuffledAnswers : [],
      image: playerQuestionImage,
      imageIsAnswer: category.type === "album" && showAnswer,
      imageReveal: shouldRevealImage && imageRevealStartedAt
        ? { startedAt: imageRevealStartedAt, durationMs: IMAGE_REVEAL_MS }
        : null,
      remainingSeconds: timer,
      acceptingAnswers: category.type === "openAnswer" && isTimerRunning && timer > 0,
      buzzerMode: questionBuzzerMode,
      betting: selectedQuestion?.betting === true,
      correctAnswer: Array.isArray(selectedQuestion?.correctAnswer) ? selectedQuestion.correctAnswer : [],
    });
  }, [questionBuzzerMode, buzzerOverride, category.name, category.type, isTimerRunning, playerQuestionImage, selectedQuestion, setCurrentQuestionData, shuffledAnswers, showAnswer, timer, shouldRevealImage, imageRevealStartedAt]);

  const hasMultipleRiddleImages = albumRiddleImages.length > 1;
  const hasCorrectAnswer = Array.isArray(selectedQuestion?.correctAnswer) && selectedQuestion.correctAnswer.some(answer => String(answer).trim());
  const shouldShowAnswerButton = (hasCorrectAnswer || category?.type === "openAnswer" || (category?.type === "album" && !!albumAnswerImage)) && category?.type !== "duel";

  const getAssetPath = (path) => {
    if (!path) return "";
    if (path.startsWith("http") || path.startsWith("data:") || path.startsWith("/")) return path;
    return `/${path}`;
  };

  // Losowanie efektów przy zmianie pytania
  useEffect(() => {
    if (!selectedQuestion) return;

    // Losowanie pęknięcia
    const cracks = ["crack-h", "crack-v", "crack-d1"];
    setCrackType(cracks[Math.floor(Math.random() * cracks.length)]);

    // Tło pytania korzysta z tego samego akcentu co karta kategorii.
    if (category?.type !== "auction") {
      setBgTheme(getCategoryBackground(questionAccent));
    } else {
        setBgTheme(null);
    }
  }, [selectedQuestion, category?.type, questionAccent]);

  const playEffect = useCallback((type) => {
    if (appSettings?.soundEffects === false) return;
    if (type === "tick" && audioTickRef.current) {
      audioTickRef.current.currentTime = 0;
      audioTickRef.current.play().catch(() => {});
    } else if (type === "reveal" && audioRevealRef.current) {
      audioRevealRef.current.currentTime = 0;
      audioRevealRef.current.play().catch(() => {});
    } else if (type === "koniec" && audioKoniecRef.current) {
      audioKoniecRef.current.volume = 0.35;
      audioKoniecRef.current.currentTime = 0;
      audioKoniecRef.current.play().catch(() => {});
    }
  }, [appSettings?.soundEffects]);

  // Odliczanie pytań: zegar tyka w pętli, dopóki którykolwiek timer
  // (główny albo klepsydra) biegnie. Milknie poTimeUp albo na stop.
  const anyTimerRunning = isTimerRunning || isQuickTimerRunning;
  useEffect(() => {
    const el = audioZegarRef.current;
    if (!el) return undefined;
    if (anyTimerRunning && appSettings?.soundEffects !== false) {
      el.currentTime = 0;
      el.play().catch(() => {});
    } else {
      el.pause();
      el.currentTime = 0;
    }
    return undefined;
  }, [anyTimerRunning, appSettings?.soundEffects]);

  // Gdy pytanie się zmienia/kończy - na wszelki wypadek wyłącz zegar.
  useEffect(() => () => {
    const el = audioZegarRef.current;
    if (el) { el.pause(); el.currentTime = 0; }
  }, []);

  useEffect(() => {
    if (quickTimerSeconds === null) return undefined;
    if (quickTimerSeconds <= 0) {
      setIsQuickTimerRunning(false);
      playEffect("koniec");
      return undefined;
    }
    if (!isQuickTimerRunning) return undefined;
    const timeoutId = window.setTimeout(() => {
      setQuickTimerSeconds((remaining) => remaining === null ? null : Math.max(0, remaining - 1));
    }, 1000);
    return () => window.clearTimeout(timeoutId);
  }, [quickTimerSeconds, isQuickTimerRunning, playEffect]);

  const handleGoBackWithLog = useCallback(() => {
    closeCategory(category.name);
  }, [category.name, closeCategory]);

  const handleShowAnswerToggle = useCallback(() => {
    toggleAnswer();
  }, [toggleAnswer]);

  const handleGoBackAndUpdate = useCallback(() => {
    if (!selectedQuestion) return;
    if (category?.type === "openAnswer") {
      // Najlepiej oceniony spośród odpowiadających zostaje wyznaczającym.
      const answeredNames = new Set(Object.keys(playerAnswers).map((n) => n.toLowerCase()));
      let chooserName = null;
      let bestScore = -Infinity;
      const scores = {};
      gameSettings.players.forEach((p) => {
        const delta = openAnswerScores[p.name] || 0;
        if (delta !== 0) scores[p.name] = delta;
        if (answeredNames.has(p.name.toLowerCase()) && delta > bestScore) {
          bestScore = delta;
          chooserName = p.name;
        }
      });
      finishQuestion(category.name, selectedQuestion, { scores, chooserName });
      return;
    }
    finishQuestion(category.name, selectedQuestion);
  }, [selectedQuestion, category?.name, category?.type, playerAnswers, gameSettings.players, openAnswerScores, finishQuestion]);

  useEffect(() => {
    if (!selectedQuestion) return;
    setSelectedAnswerIndex(null);
    setAnswerAnnouncement("");
    setAuctionWinnerPick(null);
    setCurrentImageIndex(0);
    setShowHiddenQuestion(false);
    setIsAudioPlaying(false);
    setTimer(questionTimerSeconds);
    setIsTimerRunning(false);
    setOpenAnswerScores({});
    setImageRevealStartedAt(
      category.revealImage === true && selectedQuestion.image ? Date.now() : null
    );
    if (category?.type === "album" && albumRiddleImages.length > 0) {
      // W trybie pick powiększenie czeka na wybór odpowiadającego.
      const awaitingAnswerer = quizModeLiveRef.current !== "buzzer" && !answererLiveRef.current;
      albumAutoOpenPendingRef.current = awaitingAnswerer;
      if (!awaitingAnswerer) setEnlargedImage(albumRiddleImages[0]);
    } else {
      albumAutoOpenPendingRef.current = false;
    }
  }, [selectedQuestion, category.type, questionTimerSeconds, setIsAudioPlaying, albumRiddleImages, category.revealImage]);

  // Otwórz powiększenie albumu dopiero gdy odpowiedzialność zostanie wybrana.
  useEffect(() => {
    if (!albumAutoOpenPendingRef.current) return;
    const awaitingAnswerer = quizModeLiveRef.current !== "buzzer" && !answerer;
    if (!awaitingAnswerer && !showAnswer && albumRiddleImages.length > 0) {
      albumAutoOpenPendingRef.current = false;
      setEnlargedImage(albumRiddleImages[0]);
    }
  }, [answerer, showAnswer, albumRiddleImages]);

  useEffect(() => {
    if (isTimerRunning && timerRef.current == null) {
      timerRef.current = setInterval(() => {
        setTimer((t) => {
          if (t <= 1) {
            clearInterval(timerRef.current);
            timerRef.current = null;
            setIsTimerRunning(false);
            playEffect("reveal");
            playEffect("koniec");
            return 0;
          }
          if (t <= 6) playEffect("tick");
          return t - 1;
        });
      }, 1000);
    } 
    return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };
  }, [isTimerRunning, playEffect]);

  useEffect(() => { setAnswerEvaluated(false); setEvalResult(null); }, [selectedQuestion?.id, category?.name, answerer]);
  useEffect(() => { if (showAnswer) playEffect("reveal"); }, [showAnswer, playEffect]);
  useEffect(() => { if (!isAudioPlaying && audioRef.current) audioRef.current.pause(); }, [isAudioPlaying]);

  useEffect(() => {
    if (category?.type === "album" && enlargedImage) {
      if (showAnswer && albumAnswerImage) {
        setEnlargedImage(albumAnswerImage);
      } else if (!showAnswer && albumRiddleImages.length > 0) {
        setEnlargedImage(albumRiddleImages[currentImageIndex] || albumRiddleImages[0]);
      }
    }
  }, [showAnswer, category?.type, albumAnswerImage, albumRiddleImages, currentImageIndex, enlargedImage]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (enlargedImage) setEnlargedImage(null);
        else handleGoBackWithLog();
      } else if (e.key === " " && e.target.tagName !== "BUTTON" && e.target.tagName !== "INPUT") {
        e.preventDefault();
        if (shouldShowAnswerButton) handleShowAnswerToggle();
      } else if (e.key === "ArrowRight") {
        if (category.type === "album" && hasMultipleRiddleImages && !showAnswer) {
          setCurrentImageIndex(p => {
            const nextIdx = p === albumRiddleImages.length - 1 ? 0 : p + 1;
            if (enlargedImage) setEnlargedImage(albumRiddleImages[nextIdx]);
            return nextIdx;
          });
        } else if (shouldShowTimer && !isTimerRunning && timer > 0) {
          setIsTimerRunning(true);
        }
      } else if (e.key === "ArrowLeft" && category.type === "album" && hasMultipleRiddleImages && !showAnswer) {
        setCurrentImageIndex(p => {
          const prevIdx = p === 0 ? albumRiddleImages.length - 1 : p - 1;
          if (enlargedImage) setEnlargedImage(albumRiddleImages[prevIdx]);
          return prevIdx;
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [category.type, albumRiddleImages, hasMultipleRiddleImages, showAnswer, isTimerRunning, timer, shouldShowAnswerButton, handleGoBackWithLog, handleShowAnswerToggle, enlargedImage, shouldShowTimer]);

  const playSound = (path) => {
    if (appSettings?.soundEffects === false) return;
    if (audioRef.current) {
      audioRef.current.src = getAssetPath(path);
      audioRef.current.play().catch(console.error);
      setIsAudioPlaying(true);
    }
  };

  const handleQuickTimerClick = () => {
    if (quickTimerSeconds === null || quickTimerSeconds === 0) {
      setQuickTimerSeconds(10);
      setIsQuickTimerRunning(true);
    } else {
      setIsQuickTimerRunning((running) => !running);
    }
  };

  const closeQuickTimer = () => {
    setQuickTimerSeconds(null);
    setIsQuickTimerRunning(false);
  };

  const isTimeUp = shouldShowTimer && timer === 0;
  // openAnswer: po upływie czasu LUB po pokazaniu odpowiedzi host
  // ocenia odpowiedzi klikając +/-1 (inaczej bez timera nie dało
  // się w ogóle punktować).
  const openAnswerScoringActive = category?.type === "openAnswer" && (isTimeUp || showAnswer);
  const quickTimerProgress = quickTimerSeconds === null
    ? 0
    : Math.min(1, Math.max(0, (10 - Math.max(0, quickTimerSeconds)) / 10));
  const upperSandSurfaceY = 3.85 + 7.3 * quickTimerProgress;
  const lowerSandSurfaceY = 21.4 - 9 * quickTimerProgress;
  const isCracked = category?.type === "auction" && isTimeUp;
  const timerProgress = shouldShowTimer
    ? Math.min(100, Math.max(0, ((questionTimerSeconds - timer) / questionTimerSeconds) * 100))
    : 0;
  const hasAnswers = Array.isArray(selectedQuestion?.answers) && selectedQuestion.answers.length > 0;
  const pickMode = gameSettings.quiz?.answererMode !== "buzzer"
    && ["standard", "illustrated", "forehead", "album"].includes(category?.type);
  const visibleAnswers = brzytwaRemoved ? shuffledAnswers.filter((a) => a !== brzytwaRemoved) : shuffledAnswers;
  const shouldShowGenericAnswers = hasAnswers && category?.type !== "forehead" && category?.type !== "auction" && category?.type !== "duel";
  const hasManyLongAnswers = shouldShowGenericAnswers
    && shuffledAnswers.length >= 5
    && shuffledAnswers.every((answer) => answer.length > 40);

  // Kołowa: miejsca wg kolejności odpadania - pierwszy odpadły ma
  // ostatnie miejsce, ostatni odpadły (zwycięzca) miejsce pierwsze.
  // Punkty: przy 2-3 graczach +1/0/-1, od 4 graczy +2/+1/0/-1,
  // a 5. miejsce i niżej zawsze -2.
  const circleMoves = useMemo(() => {
    if (!circleRound) return [];
    const n = circleRound.order.length;
    return circleRound.order
      .map((name) => {
        const e = circleRound.eliminated.indexOf(name);
        const place = n - e;
        return e >= 0 ? { name, place, delta: circlePlacePoints(place, quizScoring.circle) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.place - b.place);
  }, [circleRound, quizScoring]);
  const circleAllEliminated = Boolean(circleRound)
    && circleRound.eliminated.length === circleRound.order.length
    && circleRound.order.length > 0;
  const circleWinnerName = circleMoves[0]?.name || null;
  const shouldShowPlayerAnswers = showAnswer || appSettings?.alwaysShowPlayerAnswers;

  const selectAnswer = useCallback((index) => {
    if (!shouldShowGenericAnswers || showAnswer || !shuffledAnswers[index]) return;
    setSelectedAnswerIndex(index);
    setAnswerAnnouncement(`Wybrano odpowiedź ${String.fromCharCode(65 + index)}: ${shuffledAnswers[index]}`);
  }, [shouldShowGenericAnswers, showAnswer, shuffledAnswers]);

  useEffect(() => {
    const handleAnswerShortcut = (event) => {
      if (!shouldShowGenericAnswers || showAnswer || event.target.matches("input, textarea, select, button")) return;
      const numericIndex = Number.parseInt(event.key, 10) - 1;
      const letterIndex = event.key.toUpperCase().charCodeAt(0) - 65;
      const answerIndex = Number.isInteger(numericIndex) && numericIndex >= 0
        ? numericIndex
        : letterIndex >= 0 && letterIndex < shuffledAnswers.length ? letterIndex : -1;

      if (answerIndex >= 0 && answerIndex < shuffledAnswers.length) {
        event.preventDefault();
        selectAnswer(answerIndex);
      }
    };

    window.addEventListener("keydown", handleAnswerShortcut);
    return () => window.removeEventListener("keydown", handleAnswerShortcut);
  }, [selectAnswer, shouldShowGenericAnswers, showAnswer, shuffledAnswers.length]);

  if (!selectedQuestion) {
    return (
      <div className="question-view">
        <Typography variant="h4" color="#fff" textAlign="center" mt={10}>
          Brak pytań w tej kategorii!
        </Typography>
        <button onClick={handleGoBackWithLog} className="question-view__btn" style={{ margin: "20px auto", display: "block" }}>
          Wróć
        </button>
      </div>
    );
  }

  const getWinner = () => {
    const bids = Object.entries(auctionBids).filter(([, bid]) => bid > 0);
    if (bids.length === 0) return null;
    bids.sort((a, b) => b[1] - a[1]);
    return bids[0];
  };

  const winner = getWinner();

  if (category?.type === "wheel") {
    return (
      <WheelQuestion
        category={{ ...category, wheelValues: selectedQuestion.wheelValues ?? category.wheelValues, vowelCost: selectedQuestion.vowelCost ?? category.vowelCost ?? quizScoring.wheel.vowelCost, timerSeconds: selectedQuestion.timerSeconds ?? category.timerSeconds, wheelHint: selectedQuestion.wheelHint || selectedQuestion.context, wheelCategory: selectedQuestion.wheelCategory || "" }}
        question={selectedQuestion}
        players={gameSettings.players}
        wheelRoundState={wheelRoundState}
        onWheelRoundStateChange={setWheelRoundState}
        onWheelRoundAction={recordWheelRoundAction}
        onAssignChooser={assignChooser}
        onFinish={handleGoBackAndUpdate}
        onExit={handleGoBackWithLog}
        wheelControlEvent={wheelControlEvent}
        guessBonus={quizScoring.wheel.guessBonus}
      />
    );
  }

  return (
    <>
      <style>
        {`
          @keyframes pulseReveal {
            0%, 100% { transform: scale(1) translateY(0); box-shadow: 0 0 0 rgba(168, 85, 247, 0.2), 0 0 0 rgba(59, 130, 246, 0.1); }
            25% { transform: scale(1.02) translateY(-1px); }
            50% { transform: scale(1.06) translateY(-2px); box-shadow: 0 0 30px rgba(168, 85, 247, 0.5), 0 0 48px rgba(59, 130, 246, 0.22); }
          }
          @keyframes revealIn {
            0% { opacity: 0; transform: translateY(10px) scale(0.97); filter: blur(4px); }
            100% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
          }
          @keyframes spotlightSweep {
            0% { transform: translateX(-130%) skewX(-18deg); opacity: 0; }
            15% { opacity: 1; }
            100% { transform: translateX(130%) skewX(-18deg); opacity: 0; }
          }
        `}
      </style>
      <audio ref={audioRef} onEnded={() => setIsAudioPlaying(false)} />
      <audio ref={audioTickRef} src="/sounds/tick.mp3" />
      <audio ref={audioRevealRef} src="/sounds/reveal.mp3" />
      <audio ref={audioZegarRef} src="/usable/tykanie.mp3" loop />
      <audio ref={audioKoniecRef} src="/usable/koniec.mp3" />
      <div className="sr-only" aria-live="polite">{answerAnnouncement}</div>

      {/* Powiadomienia o wyborach graczy do zatwierdzenia */}
      {pendingPicks.map((pick) => (
        <div key={pick.nonce} style={{ position: "fixed", top: "20px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 70)", background: "rgba(234,179,8,0.95)", color: "#000", padding: "14px 22px", borderRadius: "14px", fontWeight: 900, display: "flex", alignItems: "center", gap: "14px", boxShadow: "0 10px 40px rgba(0,0,0,0.5)", flexWrap: "wrap", justifyContent: "center" }}>
          <span>
            {pick.kind === "category" && `${pick.player} wybrał kategorię: ${pick.value}`}
            {pick.kind === "answerer" && `${pick.player} wybrał ${category?.type === "circle" ? "pierwszego gracza" : "odpowiadającego"}: ${pick.value}`}
            {pick.kind === "duel" && `${pick.player} wybrał przeciwnika: ${pick.value}`}
            {pick.kind === "answerOption" && `${pick.player} wybrał odpowiedź${pick.target === "challenger" ? " (wyzwanie)" : ""}: ${String(pick.value).slice(0, 60)}`}
          </span>
          <button onClick={() => approvePendingPick(pick.nonce)} style={{ background: "#16a34a", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "10px", cursor: "pointer", fontWeight: 900 }}>✓ ZATWIERDŹ</button>
          <button onClick={() => rejectPendingPick(pick.nonce)} style={{ background: "#dc2626", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "10px", cursor: "pointer", fontWeight: 900 }}>✗ ODRZUĆ</button>
        </div>
      ))}

      {/* Pojedynek bez wyznaczającego: host wybiera, kto wyznaczy
          zawodników (może wybrać też siebie). */}
      {category?.type === "duel" && isQuestionActive && !duelPair && !chooser && (
        <div style={{
          position: "fixed", inset: 0, zIndex: "calc(var(--layer-header) - 1)",
          background: "rgba(15, 23, 42, 0.97)", backdropFilter: "blur(12px)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: "20px", padding: "24px", textAlign: "center"
        }}>
          <Typography variant="h4" fontWeight="900" sx={{ color: "#ef4444", textTransform: "uppercase" }}>KTO WYZNACZA?</Typography>
          <Typography sx={{ color: "rgba(255,255,255,0.6)", maxWidth: "520px" }}>
            Ta osoba wybierze zawodników pojedynku na swoim telefonie — może wybrać też siebie.
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, justifyContent: "center", maxWidth: "640px" }}>
            {gameSettings.players.map((player) => (
              <button key={player.name} onClick={() => assignChooser(player.name)} style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(239,68,68,0.4)", color: "#fff", padding: "14px 24px", borderRadius: "14px", fontWeight: "800", cursor: "pointer", fontSize: "1rem" }}>
                {player.name}
              </button>
            ))}
          </Box>
          <button
            onClick={drawRandomChooser}
            style={{ background: "rgba(255,255,255,0.1)", border: "1px dashed rgba(255,255,255,0.35)", color: "#fff", padding: "10px 24px", borderRadius: "12px", cursor: "pointer", fontWeight: 800, textTransform: "uppercase" }}
          >
            🎲 LOSUJ
          </button>
        </div>
      )}

      {/* Kołowa bez wyznaczającego: host wybiera, kto rozpoczyna rundę */}
      {category?.type === "circle" && isQuestionActive && !circleRound && (
        <div style={{
          position: "fixed", inset: 0, zIndex: "calc(var(--layer-header) - 1)",
          background: "rgba(15, 23, 42, 0.97)", backdropFilter: "blur(12px)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: "20px", padding: "24px", textAlign: "center"
        }}>
          <Typography variant="h4" fontWeight="900" sx={{ color: "#38bdf8", textTransform: "uppercase" }}>KTO ZACZYNA?</Typography>
          <Typography sx={{ color: "rgba(255,255,255,0.6)", maxWidth: "520px" }}>
            Wybierz gracza, od którego ruszy kołowa — reszta kolejki to gracze w kolejności listy.
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, justifyContent: "center", maxWidth: "640px" }}>
            {gameSettings.players.filter((p) => p.approved !== false).map((player) => (
              <button key={player.name} onClick={() => startCircleRound(player.name)} style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(56,189,248,0.4)", color: "#fff", padding: "14px 24px", borderRadius: "14px", fontWeight: "800", cursor: "pointer", fontSize: "1rem" }}>
                {player.name}
              </button>
            ))}
          </Box>
          <button
            onClick={() => {
              const pool = gameSettings.players.filter((p) => p.approved !== false);
              const pick = pool[Math.floor(Math.random() * pool.length)];
              if (pick) startCircleRound(pick.name);
            }}
            style={{ background: "rgba(255,255,255,0.1)", border: "1px dashed rgba(255,255,255,0.35)", color: "#fff", padding: "10px 24px", borderRadius: "12px", cursor: "pointer", fontWeight: 800, textTransform: "uppercase" }}
          >
            🎲 LOSUJ
          </button>
        </div>
      )}

      {/* Panel pojedynku: wybór pary (fallback hosta), potem wynik */}
      {category?.type === "duel" && isQuestionActive && (
        <div className="duel-panel" style={{
          position: "fixed", top: "6rem", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 65)",
          background: "linear-gradient(135deg,#dc2626,#7f1d1d)", color: "#fff",
          padding: "14px 22px", borderRadius: "14px", fontWeight: 900, fontSize: "1.05rem",
          boxShadow: "0 8px 30px rgba(0,0,0,0.5)", textAlign: "center", maxWidth: "92vw"
        }}>
          {!duelPair ? (
            <>
              <div>POJEDYNEK — wybierz zawodników</div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <select value={duelFirstPick} onChange={(e) => setDuelFirstPick(e.target.value)} style={{ background: "rgba(0,0,0,0.35)", color: "#fff", border: "1px solid rgba(255,255,255,0.25)", borderRadius: "10px", padding: "8px 10px", fontWeight: 700 }}>
                  <option value="">Zawodnik 1…</option>
                  {gameSettings.players.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
                <select value={duelSecondPick} onChange={(e) => setDuelSecondPick(e.target.value)} style={{ background: "rgba(0,0,0,0.35)", color: "#fff", border: "1px solid rgba(255,255,255,0.25)", borderRadius: "10px", padding: "8px 10px", fontWeight: 700 }}>
                  <option value="">Zawodnik 2…</option>
                  {gameSettings.players.filter((p) => p.name !== duelFirstPick).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
                <button
                  disabled={!duelFirstPick || !duelSecondPick}
                  onClick={() => setDuelPair([duelFirstPick, duelSecondPick])}
                  style={{ background: "#fff", color: "#7f1d1d", border: "none", padding: "9px 16px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: duelFirstPick && duelSecondPick ? 1 : 0.5 }}
                >
                  USTAW POJEDYNEK
                </button>
              </div>
              {chooser && (
                <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "rgba(255,255,255,0.7)", marginTop: "8px" }}>
                  Wyznaczający ({chooser}) wybiera parę na telefonie — możesz zatwierdzić jego wybór lub ustawić ręcznie.
                </div>
              )}
            </>
          ) : !duelOutcome ? (
            <>
              <div>POJEDYNEK: {duelPair[0]} vs {duelPair[1]}</div>
              <div style={{ fontSize: "0.85rem", fontWeight: 800, margin: "8px 0 4px", color: "#fecaca" }}>KTO WYGRYWA?</div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", flexWrap: "wrap" }}>
                <button onClick={() => setDuelOutcome({ kind: "win", winner: duelPair[0], loser: duelPair[1] })} style={{ background: "#fff", color: "#7f1d1d", border: "none", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer" }}>{duelPair[0]}</button>
                <button onClick={() => setDuelOutcome({ kind: "win", winner: duelPair[1], loser: duelPair[0] })} style={{ background: "#fff", color: "#7f1d1d", border: "none", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer" }}>{duelPair[1]}</button>
                <button onClick={() => setDuelOutcome({ kind: "draw" })} style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer" }}>REMIS</button>
              </div>
            </>
          ) : duelOutcome.kind === "draw" ? (
            <>
              <div>REMIS: {duelPair[0]} vs {duelPair[1]} — każdy dostaje +{questionPoints()} pkt</div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "10px", flexWrap: "wrap" }}>
                <button
                  disabled={duelAwarded.draw}
                  onClick={() => {
                    if (duelAwarded.draw) return;
                    resolveDuelOutcome([
                      { name: duelPair[0], delta: questionPoints() },
                      { name: duelPair[1], delta: questionPoints() },
                    ]);
                    setDuelAwarded((s) => ({ ...s, draw: true }));
                  }}
                  style={{ background: "#2ecc71", color: "#000", border: "none", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: duelAwarded.draw ? 0.5 : 1 }}
                >
                  {duelAwarded.draw ? "PRZYDZIELONO" : `PRZYDZIEL +${questionPoints()} PKT OBOJGU`}
                </button>
                <button onClick={handleGoBackAndUpdate} style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer" }}>NASTĘPNA RUNDA →</button>
              </div>
            </>
          ) : (
            <>
              <div>WYGRAŁ: {duelOutcome.winner} — {duelOutcome.loser} przegrywa</div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "10px", flexWrap: "wrap" }}>
                <button
                  disabled={duelAwarded.plus}
                  onClick={() => {
                    if (duelAwarded.plus) return;
                    resolveDuelOutcome([{ name: duelOutcome.winner, delta: questionPoints() }], duelOutcome.winner);
                    setDuelAwarded((s) => ({ ...s, plus: true }));
                  }}
                  style={{ background: "#2ecc71", color: "#000", border: "none", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: duelAwarded.plus ? 0.5 : 1 }}
                >
                  {duelAwarded.plus ? "DOLICZONO" : `+${questionPoints()} PKT → ${duelOutcome.winner}`}
                </button>
                <button
                  disabled={duelAwarded.minus}
                  onClick={() => {
                    if (duelAwarded.minus) return;
                    resolveDuelOutcome([{ name: duelOutcome.loser, delta: -questionPoints() }], duelOutcome.winner);
                    setDuelAwarded((s) => ({ ...s, minus: true }));
                  }}
                  style={{ background: "#ef4444", color: "#fff", border: "none", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: duelAwarded.minus ? 0.5 : 1 }}
                >
                  {duelAwarded.minus ? "ODJĘTO" : `−${questionPoints()} PKT → ${duelOutcome.loser}`}
                </button>
                <button onClick={handleGoBackAndUpdate} style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", padding: "10px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer" }}>NASTĘPNA RUNDA →</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Informacja o wyzwaniu WIEM LEPIEJ jest w nagłówku obok kategorii */}

      {/* Wybór odpowiadającego (tryb "mistrz gry wybiera") */}
      {pickMode && questionBuzzerMode !== "first" && isQuestionActive && !answerer && category?.type !== "circle" && !(bettingRound && !bettingRound.settled) && (
        <div style={{
          position: "fixed", inset: 0, zIndex: "calc(var(--layer-header) - 1)",
          background: "rgba(15, 23, 42, 0.97)", backdropFilter: "blur(12px)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: "20px", padding: "24px", textAlign: "center"
        }}>
          <Typography variant="h4" fontWeight="900" sx={{ color: "#2ecc71", textTransform: "uppercase" }}>KTO ODPOWIADA?</Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, justifyContent: "center", maxWidth: "640px" }}>
            {gameSettings.players.map((player) => (
              <button key={player.name} onClick={() => setAnswererPick(player.name, { bypassBlock: true })} style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(46,204,113,0.4)", color: "#fff", padding: "14px 24px", borderRadius: "14px", fontWeight: "800", cursor: "pointer", fontSize: "1rem" }}>
                {player.name}
              </button>
            ))}
          </Box>
          <button
            onClick={() => {
              const pool = gameSettings.players;
              const pick = pool[Math.floor(Math.random() * pool.length)];
              if (pick) setAnswererPick(pick.name, { bypassBlock: true });
            }}
            style={{ background: "rgba(255,255,255,0.1)", border: "1px dashed rgba(255,255,255,0.3)", color: "#fff", padding: "10px 24px", borderRadius: "12px", cursor: "pointer", fontWeight: 800 }}
          >
            🎲 LOSUJ
          </button>
          <button
            onClick={() => setQuestionBuzzerMode("first")}
            style={{ background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.5)", color: "#f87171", padding: "10px 24px", borderRadius: "12px", cursor: "pointer", fontWeight: 900, textTransform: "uppercase" }}
          >
            KTO PIERWSZY, TEN LEPSZY
          </button>
          <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.45)" }}>
            Trafienie: {answerDeltaFor("correct") > 0 ? "+" : ""}{answerDeltaFor("correct")} pkt · Pudło: {answerDeltaFor("wrong") > 0 ? "+" : ""}{answerDeltaFor("wrong")} pkt
          </Typography>
        </div>
      )}

      {/* Tryb buzzera wymuszony przez hosta - powrót do ręcznego wyboru */}
      {pickMode && buzzerOverride === "first" && isQuestionActive && !answerer && !(bettingRound && !bettingRound.settled) && (
        <button
          onClick={() => setQuestionBuzzerMode(null)}
          style={{ position: "fixed", bottom: "24px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 60)", background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.3)", color: "#fff", padding: "12px 28px", borderRadius: "12px", cursor: "pointer", fontWeight: 800, textTransform: "uppercase" }}
        >
          KTO PIERWSZY, TEN LEPSZY — czekam na buzzer… (WRÓĆ DO WYBORU)
        </button>
      )}

      {/* Kto odpowiada - informacja jest w nagłówku obok nazwy kategorii */}

      {category?.type === "forehead" && isQuestionActive && (
        <div style={{ position: "fixed", top: "68px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 60)", display: "flex", alignItems: "center", gap: "10px", background: "rgba(15,23,42,0.94)", border: "1px solid rgba(239,68,68,0.45)", borderRadius: "14px", padding: "8px 14px", color: "#fff" }}>
          <span style={{ fontSize: "0.72rem", fontWeight: 900, letterSpacing: "1px", color: "rgba(255,255,255,0.65)" }}>PYTAŃ DO HASŁA</span>
          <button onClick={() => adjustForeheadQuestions(-1)} disabled={foreheadQuestions <= 0} style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#fff", borderRadius: "8px", width: "30px", height: "30px", fontWeight: 900, cursor: "pointer", opacity: foreheadQuestions <= 0 ? 0.4 : 1 }}>−</button>
          <span style={{ fontSize: "1.05rem", fontWeight: 900, minWidth: "1.4em", textAlign: "center", color: "#f87171" }}>{foreheadQuestions}</span>
          <button onClick={() => adjustForeheadQuestions(1)} style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#fff", borderRadius: "8px", width: "30px", height: "30px", fontWeight: 900, cursor: "pointer" }}>+</button>
        </div>
      )}

      {/* Obstawianie - podgląd i rozliczanie typów graczy */}
      {bettingRound && isQuestionActive && !bettingRound.settled && (
        <>
          {showBettingPanel && (
            <div style={{ position: "fixed", inset: 0, zIndex: "calc(var(--layer-header) - 1)", background: "rgba(15, 23, 42, 0.96)", backdropFilter: "blur(10px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "16px", padding: "24px", textAlign: "center" }}>
              <Typography variant="h4" fontWeight="900" sx={{ color: "#eab308", textTransform: "uppercase" }}>OBSTAWIANIE</Typography>
              <Typography sx={{ color: "#fff", fontWeight: 800 }}>
                Typy na: <span style={{ color: "#eab308" }}>{bettingRound.answerer}</span>
              </Typography>
              <Typography variant="body2" sx={{ color: "rgba(255,255,255,0.6)", maxWidth: "560px" }}>
                {answerEvaluated
                  ? "Odpowiedź oceniona — przydziel punkty typom: trafiony typ +1 pkt, chybiony −1 pkt."
                  : "Gracze typują w trakcie pytania. Punkty przydzielisz po ocenie odpowiedzi."}
              </Typography>
              <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, width: "100%", maxWidth: "560px" }}>
                {gameSettings.players.filter((p) => p.approved !== false && p.name.toLowerCase() !== bettingRound.answerer.toLowerCase()).map((p) => {
                  const key = p.name.toLowerCase();
                  const bet = bettingRound.bets?.[key];
                  const awarded = bettingRound.awarded?.[key];
                  const expected = bet && evalResult ? (((bet === "yes") === (evalResult === "correct")) ? 1 : -1) : 0;
                  return (
                    <Box key={p.name} sx={{ display: "flex", alignItems: "center", gap: 2, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(234,179,8,0.25)", borderRadius: "12px", padding: "10px 16px", flexWrap: "wrap", justifyContent: "space-between" }}>
                      <Typography sx={{ color: "#fff", fontWeight: 800 }}>{p.name}</Typography>
                      <Typography sx={{ color: bet ? "#eab308" : "rgba(255,255,255,0.4)", fontWeight: 900, minWidth: "90px" }}>
                        {bet ? (bet === "yes" ? "TAK" : "NIE") : "—"}
                      </Typography>
                      {awarded !== undefined ? (
                        <Typography sx={{ color: awarded > 0 ? "#2ecc71" : awarded < 0 ? "#ef4444" : "rgba(255,255,255,0.5)", fontWeight: 900 }}>
                          {awarded > 0 ? "+" : ""}{awarded} pkt
                        </Typography>
                      ) : answerEvaluated && evalResult ? (
                        <button onClick={() => awardBetPoints(p.name, evalResult)} style={{ background: expected >= 0 ? "#2ecc71" : "#ef4444", color: expected >= 0 ? "#000" : "#fff", border: "none", padding: "8px 18px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", fontSize: "0.85rem" }}>
                          {bet ? `PRZYDZIEL (${expected > 0 ? "+" : ""}${expected})` : "BEZ TYPU (0)"}
                        </button>
                      ) : (
                        <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.4)" }}>oczekuje</Typography>
                      )}
                    </Box>
                  );
                })}
              </Box>
              {bettingRound.settled && (
                <Typography sx={{ color: "#2ecc71", fontWeight: 900 }}>Wszystkie typy rozliczone.</Typography>
              )}
              <button onClick={() => setShowBettingPanel(false)} style={{ background: "rgba(255,255,255,0.12)", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", padding: "10px 28px", borderRadius: "12px", fontWeight: 800, cursor: "pointer" }}>
                ZAMKNIJ
              </button>
            </div>
          )}
        </>
      )}

      {/* Ocena odpowiedzi odpowiadającego */}
      {pickMode && isQuestionActive && answerer && showAnswer && !answerEvaluated && (
        <div style={{ position: "fixed", bottom: "24px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 60)", display: "flex", gap: "12px" }}>
          <button onClick={() => { setAnswerEvaluated(true); setEvalResult("correct"); evaluateAnswer("correct"); }} style={{ background: "#2ecc71", color: "#000", border: "none", padding: "14px 28px", borderRadius: "14px", fontWeight: "900", cursor: "pointer" }}>
            {answerer.toUpperCase()} TRAFIŁ ({answerDeltaFor("correct") > 0 ? "+" : ""}{answerDeltaFor("correct")} pkt)
          </button>
          <button onClick={() => { setAnswerEvaluated(true); setEvalResult("wrong"); evaluateAnswer("wrong"); }} style={{ background: "#ef4444", color: "#fff", border: "none", padding: "14px 28px", borderRadius: "14px", fontWeight: "900", cursor: "pointer" }}>
            {answerer.toUpperCase()} PUDŁO ({answerDeltaFor("wrong") > 0 ? "+" : ""}{answerDeltaFor("wrong")} pkt)
          </button>
        </div>
      )}

      {answerPickToast && (
        <div style={{ position: "fixed", top: "64px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 65)", background: "rgba(46,204,113,0.92)", color: "#000", padding: "10px 26px", borderRadius: "14px", fontWeight: 900, fontSize: "0.95rem", boxShadow: "0 8px 30px rgba(0,0,0,0.5)", maxWidth: "90vw", textAlign: "center" }}>
          {answerPickToast}
        </div>
      )}

      {wiemLepiejNotify && (
        <div style={{
            position: "fixed",
            top: "20px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "linear-gradient(135deg, #a855f7, #ec4899)",
            color: "#fff",
            padding: "16px 32px",
            borderRadius: "50px",
            display: "flex",
            alignItems: "center",
            gap: "12px",
            zIndex: "var(--layer-game-notice)",
            boxShadow: "0 10px 40px rgba(168, 85, 247, 0.6)",
            animation: "slideDown 0.5s ease-out",
            border: "2px solid rgba(255,255,255,0.4)"
        }}>
            <AutoAwesomeIcon sx={{ fontSize: "28px" }} />
            <Typography variant="h6" sx={{ fontWeight: 900, letterSpacing: "-0.5px" }}>
                {wiemLepiejNotify} używa &quot;WIEM LEPIEJ!&quot;
            </Typography>
        </div>
      )}

      {quickTimerSeconds !== null && (
        <div className={`question-quick-timer-overlay ${quickTimerSeconds <= 3 ? "question-quick-timer-overlay--urgent" : ""}`} role="timer" aria-label={quickTimerSeconds === 0 ? "Czas minął!" : `Pozostało ${quickTimerSeconds} sekund`}>
          <div className="question-quick-timer-card">
            <div className="question-quick-timer-card__content">
              <div className="question-quick-timer-card__main">
                <div className="question-quick-timer-card__hourglass">
                <svg className={`question-quick-timer-card__hourglass-sand ${isQuickTimerRunning ? "is-running" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
                <defs>
                  <clipPath id="quick-timer-upper-chamber" clipPathUnits="userSpaceOnUse">
                    <path d="M7.85 3.85 H16.15 V7.5 L12 11.15 L7.85 7.5 Z" />
                  </clipPath>
                  <clipPath id="quick-timer-lower-chamber" clipPathUnits="userSpaceOnUse">
                    <path d="M12 12.4 L16.15 16.4 V21.4 H7.85 V16.4 Z" />
                  </clipPath>
                </defs>
                <path
                  className="question-quick-timer-card__hourglass-chamber-fill"
                  d="M7.85 3.85 H16.15 V7.5 L12 11.15 L7.85 7.5 Z"
                  style={{ fill: "#1e293b" }}
                />
                <path
                  className="question-quick-timer-card__hourglass-chamber-fill"
                  d="M12 12.4 L16.15 16.4 V21.4 H7.85 V16.4 Z"
                  style={{ fill: "#1e293b" }}
                />
                <rect
                  className="question-quick-timer-card__sand-top"
                  clipPath="url(#quick-timer-upper-chamber)"
                  x="0"
                  y={upperSandSurfaceY}
                  width="24"
                  height={24 - upperSandSurfaceY}
                />
                <rect
                  className="question-quick-timer-card__sand-bottom"
                  clipPath="url(#quick-timer-lower-chamber)"
                  x="0"
                  y={lowerSandSurfaceY}
                  width="24"
                  height={24 - lowerSandSurfaceY}
                />
                <path className="question-quick-timer-card__sand-stream" d="M12 11.5 V12.5" />
                <path
                  className="question-quick-timer-card__hourglass-frame"
                  d="M6 2 H18 M6 22 H18 M7 3 H17 V7.5 L12 12 L7 7.5 Z M12 12 L17 16.5 V22 H7 V16.5 Z"
                />
                </svg>
                </div>
                <div className="question-quick-timer-card__readout">
                  <span className={`question-quick-timer-card__time ${quickTimerSeconds === 0 ? "question-quick-timer-card__time--finished" : ""}`}>
                    {quickTimerSeconds === 0 ? "Czas minął!" : `00:${String(quickTimerSeconds).padStart(2, "0")}`}
                  </span>
                </div>
              </div>
            </div>
            <IconButton onClick={closeQuickTimer} aria-label="Zamknij odliczanie" className="question-quick-timer-card__close"><CloseIcon /></IconButton>
          </div>
        </div>
      )}

      <div 
        className={`question-view ${appSettings?.focusMode && isQuestionActive ? "question-view--focus" : ""} ${hasManyLongAnswers ? "question-view--many-long-answers" : ""} ${hasManyLongAnswers && shuffledAnswers.length >= 7 ? "question-view--seven-plus-answers" : ""} ${category?.type === "auction" ? `auction-mode ${isCracked ? 'is-cracked' : ''}` : ''}`}
        style={{
          ...(bgTheme ? {
            backgroundImage: bgTheme,
            backgroundSize: "cover",
            backgroundPosition: "center",
            backgroundAttachment: "fixed"
          } : {}),
          transition: "all 0.5s ease",
          "--question-accent": category?.type === "auction" ? "#eab308" : questionAccent,
          "--timer-progress": `${timerProgress}%`
        }}
      >
        <div className="question-view__header game-panel">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Typography variant="h6" color="rgba(255,255,255,0.4)" fontWeight="800">
              {category.name?.toUpperCase()}
            </Typography>
            <Typography variant="h6" color="#2ecc71" fontWeight="800">
              #{selectedQuestion.no}
            </Typography>
            {isQuestionActive && answerer && (
              <Typography
                variant="h6"
                component="span"
                sx={{
                  color: "#2ecc71",
                  fontWeight: 900,
                  background: "rgba(46, 204, 113, 0.12)",
                  border: "1px solid rgba(46, 204, 113, 0.4)",
                  px: 1.5,
                  py: 0.25,
                  borderRadius: "999px",
                  fontSize: "0.8rem",
                  whiteSpace: "nowrap"
                }}
              >
                ODPOWIADA: {answerer.toUpperCase()}
              </Typography>
            )}
            {wiemLepiejChallenge && (
              <Typography
                variant="h6"
                component="span"
                sx={{
                  color: "#f87171",
                  fontWeight: 900,
                  background: "rgba(239, 68, 68, 0.12)",
                  border: "1px solid rgba(239, 68, 68, 0.45)",
                  px: 1.5,
                  py: 0.25,
                  borderRadius: "999px",
                  fontSize: "0.8rem",
                  whiteSpace: "nowrap"
                }}
              >
                WIEM LEPIEJ: {wiemLepiejChallenge.challenger}
                {wiemLepiejChallenge.stage === "challengerTurn"
                  ? " — odpowiada za 1 pkt"
                  : " — wyzywa"}
              </Typography>
            )}
          </div>
          {shouldShowTimer && (
            <GameTimer
              seconds={timer}
              duration={questionTimerSeconds}
              isRunning={isTimerRunning}
              onToggle={() => {
                if (timer <= 0) {
                  setTimer(questionTimerSeconds);
                  setIsTimerRunning(true);
                } else {
                  setIsTimerRunning((running) => !running);
                }
              }}
            />
          )}
          {!shouldShowTimer && (
            <button
              type="button"
              className={`question-view__quick-timer ${quickTimerSeconds !== null ? "is-active" : ""}`}
              onClick={handleQuickTimerClick}
              aria-label={quickTimerSeconds === null || quickTimerSeconds === 0 ? "Uruchom odliczanie na 10 sekund" : isQuickTimerRunning ? "Wstrzymaj odliczanie" : "Wznów odliczanie"}
              title={quickTimerSeconds === null || quickTimerSeconds === 0 ? "Odlicz 10 sekund" : isQuickTimerRunning ? "Wstrzymaj odliczanie" : "Wznów odliczanie"}
            >
              <HourglassBottomIcon fontSize="small" />
              <span>{quickTimerSeconds === null || quickTimerSeconds === 0 ? "10 s" : isQuickTimerRunning ? "Pauza" : "Wznów"}</span>
            </button>
          )}
          {selectedQuestion.sound && (
            <div className="question-view__audio-controls">
              <div className="question-view__audio-main">
                {isAudioPlaying && (
                  <IconButton
                    className="question-view__audio-replay-btn"
                    onClick={() => playSound(selectedQuestion.sound)}
                    aria-label="Odtwórz muzykę od początku"
                    title="Odtwórz od początku"
                  >
                    <ReplayIcon />
                  </IconButton>
                )}
                <button
                  className="question-view__audio-btn"
                  aria-label={isAudioPlaying ? "Wstrzymaj dźwięk pytania" : "Odtwórz dźwięk pytania"}
                  onClick={() => {
                    if (isAudioPlaying) setIsAudioPlaying(false);
                    else playSound(selectedQuestion.sound);
                  }}
                >
                  {isAudioPlaying ? <PauseIcon fontSize="large" /> : <PlayArrowIcon fontSize="large" />}
                </button>
              </div>
            </div>
          )}
          {questionContext && (
            <button
              type="button"
              onClick={() => setIsContextOpen((prev) => !prev)}
              className={`question-view__context-btn ${isContextOpen ? "is-open" : ""}`}
            >
              {isContextOpen ? "Ukryj kontekst" : "Pokaż kontekst"}
            </button>
          )}
          {appSettings?.focusMode && isQuestionActive && (
            <button
              type="button"
              className="question-view__focus-toggle"
              onClick={() => setAppSettings((previous) => ({ ...previous, focusMode: false }))}
              title="Wyłącz tryb skupienia"
              aria-label="Wyłącz tryb skupienia"
            >
              <CenterFocusStrongIcon fontSize="small" />
              <span>Skupienie</span>
              <span className="question-view__focus-toggle-hint">Wyłącz</span>
            </button>
          )}
        </div>

        <div className="question-view__content">
          {category?.type === "forehead" && !showAnswer && (
            <div style={{ textAlign: "center", marginBottom: "30px", animation: "pulse 1.5s infinite" }}>
              <style>
                {`
                  @keyframes pulse {
                    0% { transform: scale(1); opacity: 0.9; }
                    50% { transform: scale(1.05); opacity: 1; text-shadow: 0 0 20px rgba(239, 68, 68, 0.8); }
                    100% { transform: scale(1); opacity: 0.9; }
                  }
                `}
              </style>
              <Typography variant="overline" sx={{ color: "#ef4444", fontWeight: "1000", letterSpacing: "8px", fontSize: "2.5rem", display: "block", mb: 0, lineHeight: 1 }}>
                UWAGA!
              </Typography>
              <Typography variant="h3" sx={{ fontWeight: "900", textTransform: "uppercase", letterSpacing: "-1px" }}>
                ODWRÓĆ SIĘ LUB ZAMKNIJ OCZY!
              </Typography>
            </div>
          )}

          {category?.type === "auction" && (
            <Box sx={{ 
              width: "100%", 
              background: "rgba(15, 23, 42, 0.95)", 
              backdropFilter: "blur(20px)",
              border: "2px solid #eab308", 
              borderRadius: "32px", 
              p: 4,
              mb: 4,
              boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
              textAlign: "center",
              position: "relative",
              zIndex: 1
            }}>
              {auctionStage < 3 ? (
                <>
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 4, flexWrap: "wrap", gap: 2 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                        <GavelIcon sx={{ color: "#eab308", fontSize: "2rem" }} />
                        <Typography variant="h4" sx={{ fontWeight: 900, color: "#eab308", letterSpacing: "-1px" }}>LICYTACJA</Typography>
                    </Box>

                    <button 
                        onClick={() => advanceAuctionStageGame()}
                        style={{ 
                            background: auctionStage > 0 ? "#eab308" : "rgba(234, 179, 8, 0.2)", 
                            border: "2px solid #eab308", 
                            color: auctionStage > 0 ? "#000" : "#eab308", 
                            padding: "14px 40px", 
                            borderRadius: "16px", 
                            fontWeight: "900", 
                            fontSize: "1.1rem",
                            cursor: "pointer",
                            transition: "all 0.2s",
                            boxShadow: auctionStage > 0 ? "0 0 20px rgba(234, 179, 8, 0.3)" : "none"
                        }}
                    >
                        {auctionStage === 0 && "PO RAZ PIERWSZY..."}
                        {auctionStage === 1 && "PO RAZ DRUGI..."}
                        {auctionStage === 2 && "PO RAZ TRZECI!"}
                    </button>
                  </Box>

                  <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 2 }}>
                    {(() => {
                      const topBid = Math.max(0, ...Object.values(auctionBids).map((b) => Number(b) || 0));
                      return gameSettings.players.map((player, idx) => {
                      const currentBid = auctionBids[player.name] || 0;
                      const isLeading = currentBid > 0 && currentBid === topBid;
                      const isOut = currentBid > 0 && currentBid < topBid;
                      return (
                        <Paper key={idx} sx={{ 
                            p: 2, 
                            background: isLeading ? "rgba(234, 179, 8, 0.15)" : "rgba(255,255,255,0.02)",
                            border: isLeading ? "2px solid #eab308" : "1px solid rgba(255,255,255,0.05)",
                            borderRadius: "20px",
                            textAlign: "center",
                            opacity: isOut ? 0.45 : 1,
                            transition: "opacity 0.2s"
                        }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 800, opacity: 0.6, mb: 1 }}>{player.name}</Typography>
                            <Typography variant="h4" sx={{ fontWeight: 900, color: isLeading ? "#eab308" : "#fff", mb: 2 }}>
                                {currentBid}
                            </Typography>
                            <Box sx={{ display: "flex", gap: 1 }}>
                                <button 
                                    onClick={() => raiseAuctionBid(player.name)}
                                    style={{ flex: 2, background: "rgba(234, 179, 8, 0.2)", border: "none", color: "#eab308", padding: "8px", borderRadius: "10px", fontWeight: "900", cursor: "pointer" }}
                                >
                                    PRZEBIJ
                                </button>
                                <button 
                                    onClick={() => withdrawAuctionBid(player.name)}
                                    disabled={currentBid <= 0}
                                    style={{ flex: 1, background: "rgba(255,255,255,0.05)", border: "none", color: "rgba(255,255,255,0.4)", padding: "8px", borderRadius: "10px", fontWeight: "900", cursor: currentBid > 0 ? "pointer" : "not-allowed" }}
                                >
                                    ✕
                                </button>
                            </Box>
                        </Paper>
                      );
                    });
                    })()}
                  </Box>
                </>
              ) : (
                <Box sx={{ py: 3, background: "rgba(234, 179, 8, 0.05)", borderRadius: "24px", border: "1px solid rgba(234, 179, 8, 0.3)" }}>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 3, mb: 1 }}>
                        <GavelIcon sx={{ color: "#eab308", fontSize: "2rem" }} />
                        <Typography variant="h4" sx={{ color: "#eab308", fontWeight: 900, letterSpacing: "-1px" }}>LICYTACJA ZAKOŃCZONA</Typography>
                    </Box>
                    
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, flexWrap: "wrap" }}>
                        {winner ? (
                            <>
                                <Box sx={{ textAlign: "right" }}>
                                    <Typography variant="overline" sx={{ color: "#eab308", fontWeight: 800, display: "block", mb: -1 }}>ZWYCIĘZCA</Typography>
                                    <Typography variant="h2" sx={{ fontWeight: 900, color: "#fff", letterSpacing: "-2px" }}>{auctionWinnerPick || winner[0]}</Typography>
                                </Box>
                                <Box sx={{ width: "2px", height: "40px", background: "rgba(234, 179, 8, 0.3)" }} />
                                <Box sx={{ textAlign: "left" }}>
                                    <Typography variant="h2" sx={{ fontWeight: 900, color: "#eab308", letterSpacing: "-1px" }}>{auctionWinnerPick ? (auctionBids[auctionWinnerPick] || 0) : winner[1]}</Typography>
                                </Box>
                            </>
                        ) : (
                            <Typography variant="h4" sx={{ fontWeight: 900, color: "#fff" }}>BRAK OFERT</Typography>
                        )}
                        <button 
                            onClick={() => advanceAuctionStageGame()}
                            style={{ marginLeft: "32px", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.4)", padding: "8px 16px", borderRadius: "8px", cursor: "pointer", fontWeight: "700", fontSize: "0.75rem" }}
                        >
                            Resetuj etap
                        </button>
                    </Box>

                    {/* Host może zmienić zwycięzcę licytacji */}
                    <Box sx={{ display: "flex", gap: 1, justifyContent: "center", mt: 2, flexWrap: "wrap" }}>
                        {gameSettings.players.map((player) => {
                          const isPicked = (auctionWinnerPick || winner?.[0]) === player.name;
                          const bid = auctionBids[player.name] || 0;
                          return (
                            <button
                              key={player.name}
                              onClick={() => setAuctionWinnerPick(auctionWinnerPick === player.name ? null : player.name)}
                              style={{
                                background: isPicked ? "#eab308" : "rgba(255,255,255,0.05)",
                                border: isPicked ? "2px solid #eab308" : "1px solid rgba(255,255,255,0.1)",
                                color: isPicked ? "#000" : "rgba(255,255,255,0.6)",
                                padding: "6px 14px",
                                borderRadius: "10px",
                                fontWeight: "800",
                                fontSize: "0.8rem",
                                cursor: "pointer"
                              }}
                            >
                              {player.name}{bid > 0 ? ` (${bid})` : ""}
                            </button>
                          );
                        })}
                    </Box>

                    {/* Kara za pasywność - gracze bez aktywnej oferty */}
                    {(() => {
                      const passivePlayers = gameSettings.players.filter(
                        (p) => (Number(auctionBids[p.name]) || 0) <= 0
                      );
                      if (passivePlayers.length === 0) return null;
                      return (
                        <Box sx={{ display: "flex", gap: 1, justifyContent: "center", mt: 2, flexWrap: "wrap", alignItems: "center" }}>
                          <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.45)", fontWeight: 700 }}>BRAK OFERTY:</Typography>
                          {passivePlayers.map((player) => {
                            const penalized = auctionPassivePenalized.includes(player.name);
                            return (
                              <button
                                key={player.name}
                                onClick={() => penalizeAuctionPassive(player.name)}
                                disabled={penalized}
                                title={penalized ? "Kara została nałożona" : "Nałóż karę −1 pkt za brak udziału w licytacji"}
                                style={{
                                  background: penalized ? "rgba(255,255,255,0.04)" : "rgba(239, 68, 68, 0.15)",
                                  border: penalized ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(239, 68, 68, 0.4)",
                                  color: penalized ? "rgba(255,255,255,0.3)" : "#f87171",
                                  padding: "5px 12px",
                                  borderRadius: "10px",
                                  fontWeight: "800",
                                  fontSize: "0.75rem",
                                  cursor: penalized ? "default" : "pointer"
                                }}
                              >
                                {player.name} {penalized ? "✓" : "−1 KARA"}
                              </button>
                            );
                          })}
                        </Box>
                      );
                    })()}

                    {(winner || auctionWinnerPick) ? (
                      <Box sx={{ display: "flex", gap: 2, justifyContent: "center", mt: 3, flexWrap: "wrap" }}>
                        <button
                          onClick={() => resolveAuctionResult(true, category.name, selectedQuestion, auctionWinnerPick)}
                          style={{ background: "#2ecc71", border: "none", color: "#000", padding: "14px 32px", borderRadius: "14px", fontWeight: "900", fontSize: "1rem", cursor: "pointer" }}
                        >
                          {(auctionWinnerPick || winner[0]).toUpperCase()} ZGADŁ (+{quizScoring.auction.correct} pkt)
                        </button>
                        <button
                          onClick={() => resolveAuctionResult(false, category.name, selectedQuestion, auctionWinnerPick)}
                          style={{ background: "#ef4444", border: "none", color: "#fff", padding: "14px 32px", borderRadius: "14px", fontWeight: "900", fontSize: "1rem", cursor: "pointer" }}
                        >
                          {(auctionWinnerPick || winner[0]).toUpperCase()} PUDŁO ({quizScoring.auction.wrong} pkt)
                        </button>
                      </Box>
                    ) : (
                      <Box sx={{ display: "flex", gap: 2, justifyContent: "center", mt: 3, flexWrap: "wrap" }}>
                        <button
                          onClick={() => resolveAuctionResult(true, category.name, selectedQuestion, null)}
                          style={{ background: "rgba(239, 68, 68, 0.8)", border: "none", color: "#fff", padding: "14px 32px", borderRadius: "14px", fontWeight: "900", fontSize: "1rem", cursor: "pointer" }}
                        >
                          BRAK ZWYCIĘZCY — PYTANIE PRZEPADA
                        </button>
                      </Box>
                    )}
                </Box>
              )}
            </Box>
          )}

          {selectedQuestion.question && (
            <div className={`question-box-container ${isCracked ? 'is-cracked' : ''} ${crackType}`}>
              <div 
                className="question-view__box original"
                style={{
                  fontSize: getQuestionFontSize(selectedQuestion.question),
                  wordBreak: "break-word",
                  overflowWrap: "anywhere",
                  lineHeight: 1.2
                }}
              >
                {selectedQuestion.question}
              </div>
              {isCracked && (
                <>
                  <div 
                    className="question-view__box part-1"
                    style={{
                      fontSize: getQuestionFontSize(selectedQuestion.question),
                      wordBreak: "break-word",
                      overflowWrap: "anywhere",
                      lineHeight: 1.2
                    }}
                  >
                    {selectedQuestion.question}
                  </div>
                  <div 
                    className="question-view__box part-2"
                    style={{
                      fontSize: getQuestionFontSize(selectedQuestion.question),
                      wordBreak: "break-word",
                      overflowWrap: "anywhere",
                      lineHeight: 1.2
                    }}
                  >
                    {selectedQuestion.question}
                  </div>
                </>
              )}
            </div>
          )}

          {category?.type === "openAnswer" && selectedQuestion.hiddenQuestion && (
            <Box sx={{ width: "100%", maxWidth: "900px", mx: "auto", display: "flex", justifyContent: "center", textAlign: "center" }}>
              {!showHiddenQuestion ? (
                <button
                  type="button"
                  onClick={() => setShowHiddenQuestion(true)}
                  className="question-view__reveal-btn"
                  aria-expanded={false}
                  aria-controls="hidden-question-card"
                >
                  <span>Pokaż dalej</span>
                </button>
              ) : (
                <Paper
                  id="hidden-question-card"
                  className={`question-view__hidden-card question-view__hidden-card--${getHiddenQuestionLengthClass(selectedQuestion.hiddenQuestion)}`}
                  role="status"
                  aria-live="polite"
                >
                  <div className="question-view__hidden-card-glow" />
                  <div className="question-view__hidden-card-content">
                    <Typography
                      className="question-view__hidden-card-text"
                      style={{ fontSize: getHiddenQuestionFontSize(selectedQuestion.hiddenQuestion) }}
                    >
                      {selectedQuestion.hiddenQuestion}
                    </Typography>
                    <button
                      type="button"
                      onClick={() => setShowHiddenQuestion(false)}
                      className="question-view__secondary-btn"
                    >
                      Ukryj
                    </button>
                  </div>
                </Paper>
              )}
            </Box>
          )}

          {questionContext && isContextOpen && (
            <Paper className="question-view__context-card" sx={{
              p: 2.5,
              mt: 2,
              background: "rgba(168, 85, 247, 0.08)",
              border: "1px solid rgba(168, 85, 247, 0.35)",
              borderRadius: "18px",
              width: "100%",
              maxWidth: "900px",
              mx: "auto"
            }}>
              <Typography variant="overline" sx={{ color: "#c084fc", fontWeight: 900, letterSpacing: "2px", display: "block", mb: 1 }}>
                KONTEKST / CIEKAWOSTKA
              </Typography>
              <Typography sx={{ color: "rgba(255,255,255,0.9)", fontSize: "1rem", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word", overflowWrap: "anywhere" }}>
                {questionContext}
              </Typography>
            </Paper>
          )}

          {(category?.type === "illustrated" || category?.type === "forehead" || category?.type === "openAnswer") && selectedQuestion.image && (
            <div style={{ textAlign: "center", width: "100%", marginBottom: "20px" }}>
              <img src={getAssetPath(selectedQuestion.image)} alt="Ilustracja pytania" loading="lazy" decoding="async" style={{ maxWidth: "100%", maxHeight: hasAnswers ? "30vh" : "45vh", borderRadius: "20px", boxShadow: "0 20px 60px rgba(0,0,0,0.5)", cursor: "pointer", objectFit: "contain", filter: imageRevealProgress < 1 ? `blur(${((1 - imageRevealProgress) * 18).toFixed(1)}px)` : "none", transition: "filter 0.3s linear" }} onClick={() => setEnlargedImage(selectedQuestion.image)} />
            </div>
          )}

          {category?.type === "album" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "16px", width: "100%" }}>
              {showAnswer && albumAnswerImage ? (
                <Paper sx={{ 
                  p: 3, 
                  textAlign: "center", 
                  background: "rgba(46, 204, 113, 0.1)", 
                  border: "3px solid #2ecc71", 
                  borderRadius: "24px",
                  boxShadow: "0 0 35px rgba(46, 204, 113, 0.35)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center"
                }}>
                  <Typography variant="overline" sx={{ color: "#2ecc71", fontWeight: "900", letterSpacing: "2px", fontSize: "14px", mb: 1.5 }}>
                    ROZWIĄZANIE / ODPOWIEDŹ
                  </Typography>
                  <img 
                    src={getAssetPath(albumAnswerImage)} 
                    alt="Rozwiązanie" 
                    style={{ maxWidth: "100%", maxHeight: "50vh", borderRadius: "16px", cursor: "pointer", objectFit: "contain" }} 
                    onClick={() => setEnlargedImage(albumAnswerImage)} 
                  />
                </Paper>
              ) : (
                albumRiddleImages.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "24px" }}>
                    {hasMultipleRiddleImages && (
                      <IconButton 
                        onClick={() => setCurrentImageIndex(p => (p === 0 ? albumRiddleImages.length - 1 : p - 1))} 
                        sx={{ color: "#fff", background: "rgba(255,255,255,0.08)", p: 2, '&:hover': { background: "rgba(255,255,255,0.2)" } }}
                      >
                        <ChevronLeftIcon fontSize="large" />
                      </IconButton>
                    )}
                    <img loading="lazy" decoding="async"
                      src={getAssetPath(albumRiddleImages[currentImageIndex] || albumRiddleImages[0])} 
                      alt="Album" 
                      style={{ maxWidth: "100%", maxHeight: "50vh", borderRadius: "20px", boxShadow: "0 20px 60px rgba(0,0,0,0.5)", cursor: "pointer", objectFit: "contain" }} 
                      onClick={() => setEnlargedImage(albumRiddleImages[currentImageIndex] || albumRiddleImages[0])} 
                    />
                    {hasMultipleRiddleImages && (
                      <IconButton 
                        onClick={(e) => { e.stopPropagation(); setCurrentImageIndex(p => (p === albumRiddleImages.length - 1 ? 0 : p + 1)); }} 
                        sx={{ color: "#fff", background: "rgba(255,255,255,0.08)", p: 2, '&:hover': { background: "rgba(255,255,255,0.2)" } }}
                      >
                        <ChevronRightIcon fontSize="large" />
                      </IconButton>
                    )}
                  </div>
                )
              )}
            </div>
          )}

          {/* Panel kołowej — w miejscu odpowiedzi */}
          {category?.type === "circle" && isQuestionActive && circleRound && (
            <div className="question-view__answers" style={{
              background: "linear-gradient(135deg,#0ea5e9,#0369a1)",
              color: "#fff",
              padding: "14px 18px",
              borderRadius: "14px",
              boxShadow: "0 6px 24px rgba(0,0,0,0.45)",
              width: "100%",
              boxSizing: "border-box"
            }}>
              <div style={{ fontSize: "1.05rem", fontWeight: 900, textAlign: "center", marginBottom: "8px" }}>
                KOŁOWA — odpowiadają na okrągło, jak siedzą
              </div>
              <div style={{ display: "flex", gap: "6px", justifyContent: "center", flexWrap: "wrap", marginBottom: "6px" }}>
                {circleRound.order.map((name, idx) => {
                  const eliminated = circleRound.eliminated.includes(name);
                  const isCurrent = !eliminated && circleRound.order[circleRound.currentIndex] === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={eliminated}
                      onClick={() => circleSetCurrent(name)}
                      style={{
                        background: eliminated ? "rgba(0,0,0,0.35)" : isCurrent ? "#fde047" : "rgba(255,255,255,0.14)",
                        color: eliminated ? "rgba(255,255,255,0.4)" : isCurrent ? "#0369a1" : "#fff",
                        border: `1px solid ${isCurrent ? "#fde047" : "rgba(255,255,255,0.3)"}`,
                        padding: "5px 10px", borderRadius: "10px", fontWeight: 800, fontSize: "0.82rem",
                        textDecoration: eliminated ? "line-through" : "none",
                        cursor: eliminated ? "default" : "pointer"
                      }}
                    >
                      {idx + 1}. {name}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "rgba(255,255,255,0.75)", textAlign: "center", marginBottom: "10px" }}>
                {circleRound.order[circleRound.currentIndex]
                  ? <>TERAZ: <span style={{ color: "#fde047" }}>{circleRound.order[circleRound.currentIndex]}</span> — kliknij nick gracza, który właśnie odpowiadał, potem odhacz odpadłych</>
                  : "Wszyscy odpadli — przydziel punkty."}
              </div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginBottom: "10px", flexWrap: "wrap" }}>
                <button
                  onClick={circleUndo}
                  disabled={circleRound.eliminated.length === 0}
                  style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", padding: "8px 14px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: circleRound.eliminated.length ? 1 : 0.5 }}
                >
                  COFNIJ ODPADEK
                </button>
                <button
                  onClick={() => circleEliminate(circleRound.order[circleRound.currentIndex])}
                  disabled={!circleRound.order[circleRound.currentIndex] || circleRound.eliminated.length >= circleRound.order.length}
                  style={{ background: "#ef4444", color: "#fff", border: "none", padding: "8px 14px", borderRadius: "10px", fontWeight: 900, cursor: "pointer", opacity: !circleRound.order[circleRound.currentIndex] ? 0.5 : 1 }}
                >
                  ODPADŁ — {circleRound.order[circleRound.currentIndex] || "?"}
                </button>
              </div>
              <div style={{ borderTop: "1px solid rgba(255,255,255,0.2)", paddingTop: "10px" }}>
                {!circleAllEliminated ? (
                  <div style={{ fontSize: "0.85rem", fontWeight: 700, textAlign: "center", color: "rgba(255,255,255,0.8)" }}>
                    Zostało {circleRound.order.length - circleRound.eliminated.length} graczy w grze — odhaczaj odpadłych, potem przydzielisz punkty.
                  </div>
                ) : !circleAwardReady ? (
                  <button
                    onClick={() => setCircleAwardReady(true)}
                    style={{ display: "block", margin: "0 auto", background: "#fde047", color: "#1e293b", border: "none", padding: "10px 20px", borderRadius: "12px", fontWeight: 900, cursor: "pointer", fontSize: "0.95rem" }}
                  >
                    WSZYSCY ODPADLI — PRZYDZIEL PUNKTY
                  </button>
                ) : (() => {
                  const nextMove = circleMoves.find((m) => !circleAwarded[m.name]) || null;
                  const allDone = circleMoves.every((m) => circleAwarded[m.name]);
                  return (
                  <div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 900, textAlign: "center", marginBottom: "8px", color: "#fde047" }}>
                      WYNIKI — POTWIERDZAJ PO KOLEI
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "10px" }}>
                      {circleMoves.map((m) => {
                        const awarded = circleAwarded[m.name];
                        const isNext = nextMove && nextMove.name === m.name;
                        const sign = m.delta > 0 ? `+${m.delta}` : `${m.delta}`;
                        const color = m.delta > 0 ? "#22c55e" : m.delta < 0 ? "#ef4444" : "#94a3b8";
                        return (
                          <div
                            key={m.name}
                            style={{
                              display: "flex", justifyContent: "space-between", alignItems: "center",
                              background: awarded ? "rgba(34,197,94,0.15)" : isNext ? "rgba(253,224,71,0.18)" : "rgba(255,255,255,0.08)",
                              color: awarded ? "#86efac" : "#fff",
                              border: `1px solid ${awarded ? "#22c55e" : isNext ? "#fde047" : "rgba(255,255,255,0.2)"}`,
                              padding: "8px 12px", borderRadius: "10px",
                              fontWeight: 800,
                              fontSize: "0.85rem"
                            }}
                          >
                            <span>MIEJSCE {m.place} — {m.name}</span>
                            <span style={{ color: awarded ? "#86efac" : color, fontWeight: 900 }}>{awarded ? "✓ DOLICZONO" : `${sign} PKT`}</span>
                          </div>
                        );
                      })}
                    </div>
                    {nextMove ? (
                      <button
                        onClick={() => {
                          resolveDuelOutcome([{ name: nextMove.name, delta: nextMove.delta }], nextMove.name === circleWinnerName ? nextMove.name : null, "Kołowa");
                          setCircleAwarded((prev) => ({ ...prev, [nextMove.name]: true }));
                        }}
                        style={{ display: "block", margin: "0 auto", background: "#fde047", color: "#1e293b", border: "none", padding: "10px 20px", borderRadius: "12px", fontWeight: 900, cursor: "pointer", fontSize: "0.9rem" }}
                      >
                        PRZYDZIEL PUNKTY: {nextMove.name} ({nextMove.delta > 0 ? `+${nextMove.delta}` : nextMove.delta} PKT)
                      </button>
                    ) : allDone && (
                      <button
                        onClick={() => {
                          setCircleAwardReady(false);
                          setCircleAwarded({});
                          handleGoBackAndUpdate();
                        }}
                        style={{ display: "block", margin: "0 auto", background: "#2ecc71", color: "#000", border: "none", padding: "10px 22px", borderRadius: "12px", fontWeight: 900, cursor: "pointer" }}
                      >
                        NASTĘPNA RUNDA →
                      </button>
                    )}
                  </div>
                  );
                })()}
              </div>
            </div>
          )}

          {shouldShowGenericAnswers && category?.type !== "circle" && (
            <div className="question-view__answers">
              {shuffledAnswers.map((answer, index) => (
                <AnswerButton
                  key={`${answer}-${index}`}
                  answer={answer}
                  index={index}
                  isCorrect={showAnswer && answer === selectedQuestion.correctAnswer?.[0]}
                  isSelected={selectedAnswerIndex === index}
                  isWrong={selectedAnswerIndex === index && answer !== selectedQuestion.correctAnswer?.[0] && showAnswer}
                  isEliminated={answer === brzytwaRemoved}
                  hasImage={Boolean(selectedQuestion.image)}
                  isClaimed={showAnswer && answer === answererChoice}
                  isChallenged={showAnswer && answer === challengerChoice}
                  disabled={showAnswer}
                  onSelect={() => selectAnswer(index)}
                />
              ))}
            </div>
          )}

          {showAnswer && !shouldShowGenericAnswers && category?.type !== "album" && (selectedQuestion.correctAnswer?.[0] || selectedQuestion.correctAnswerImage) && (
            <Paper sx={{ 
              p: 4, 
              textAlign: "center", 
              background: "rgba(46, 204, 113, 0.1)", 
              border: "2px solid #2ecc71", 
              borderRadius: "20px",
              mb: 4,
              width: "100%",
              maxWidth: "800px",
              margin: "0 auto 30px auto"
            }}>
              <Typography variant="overline" sx={{ color: "#2ecc71", fontWeight: "800", letterSpacing: "2px" }}>POPRAWNA ODPOWIEDŹ</Typography>
              {selectedQuestion.correctAnswer?.[0] && (
                <Typography 
                  variant="h3" 
                  color="#fff" 
                  fontWeight="800" 
                  sx={{ 
                    mt: 1,
                    fontSize: (selectedQuestion.correctAnswer[0]?.length > 100) 
                      ? "1.4rem" 
                      : (selectedQuestion.correctAnswer[0]?.length > 50) 
                        ? "1.8rem" 
                        : "2.5rem",
                    wordBreak: "break-word",
                    overflowWrap: "anywhere"
                  }}
                >
                  {selectedQuestion.correctAnswer[0]}
                </Typography>
              )}
              {selectedQuestion.correctAnswerImage && (
                <Box sx={{ mt: 2 }}>
                    <img loading="lazy" decoding="async"
                    src={getAssetPath(selectedQuestion.correctAnswerImage)} 
                    alt="Poprawna odpowiedź" 
                    style={{ maxWidth: "100%", maxHeight: "300px", borderRadius: "12px", border: "2px solid rgba(255,255,255,0.1)" }} 
                  />
                </Box>
              )}
            </Paper>
          )}

          {category?.type === "openAnswer" && (
            <Box sx={{ width: "100%", mt: 4 }}>
               <Typography variant="h5" fontWeight="900" sx={{ mb: 3, textAlign: "center", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", letterSpacing: "2px" }}>
                Odpowiedzi graczy:
              </Typography>
              <Box sx={{ 
                display: "grid", 
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", 
                gap: 3,
                width: "100%"
              }}>
                {gameSettings.players.map((player, idx) => {
                  const playerAns = Object.entries(playerAnswers).find(([name]) => name.toLowerCase() === player.name.toLowerCase())?.[1];
                  const openScore = openAnswerScores[player.name] || 0;
                  return (
                    <Paper key={idx} sx={{ 
                      p: 2, 
                      background: playerAns?.isConfirmed ? "rgba(46, 204, 113, 0.05)" : "rgba(255,255,255,0.02)",
                      border: playerAns?.isConfirmed ? "2px solid #2ecc71" : "1px solid rgba(255,255,255,0.05)",
                      borderRadius: "20px",
                      position: "relative",
                      overflow: "hidden",
                      minHeight: "120px",
                      display: "flex",
                      flexDirection: "column"
                    }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
                        <Typography variant="subtitle1" fontWeight="900" sx={{ color: playerAns?.isConfirmed ? "#2ecc71" : "#fff", opacity: playerAns?.isConfirmed ? 1 : 0.6 }}>
                          {player.name}
                        </Typography>
                        {playerAns?.isConfirmed && (
                          <Box sx={{ background: "#2ecc71", color: "#000", px: 1, py: 0.5, borderRadius: "6px", fontSize: "10px", fontWeight: "900" }}>ZATWIERDZONE</Box>
                        )}
                      </Box>
                      
                      <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {playerAns?.answer ? (
                          shouldShowPlayerAnswers ? (
                            (playerAns.answer.startsWith("data:image") || playerAns.answer.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i) || playerAns.answer.startsWith("http")) ? (
                              <img loading="lazy" decoding="async"
                                  src={playerAns.answer.startsWith("data:image") ? playerAns.answer : getAssetPath(playerAns.answer)} 
                                  alt={`Odpowiedź ${player.name}`} 
                                  style={{ maxWidth: "100%", maxHeight: "150px", borderRadius: "8px", objectFit: "contain", cursor: "pointer" }} 
                                  onClick={() => setEnlargedImage(playerAns.answer)}
                              />
                            ) : (
                              <Typography 
                                variant="h6" 
                                fontWeight="700" 
                                sx={{ 
                                  textAlign: "center", 
                                  wordBreak: "break-word", 
                                  overflowWrap: "anywhere",
                                  fontSize: (playerAns.answer?.length > 80) ? "0.95rem" : (playerAns.answer?.length > 40) ? "1.1rem" : "1.25rem",
                                  cursor: "pointer" 
                                }}
                                onClick={() => setEnlargedImage(null)}
                              >
                                {playerAns.answer}
                              </Typography>
                            )
                          ) : (
                            <Typography variant="body2" sx={{ opacity: 0.5, fontWeight: "800", color: "#f39c12" }}>ODPOWIEDŹ UKRYTA</Typography>
                          )
                        ) : (
                          <Typography variant="body2" sx={{ opacity: 0.3, fontStyle: "italic" }}>Oczekiwanie...</Typography>
                        )}
                      </Box>
                      {openAnswerScoringActive && (
                        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1, mt: 1.5, flexWrap: "wrap" }}>
                          <button
                            onClick={() => setOpenAnswerScores((prev) => ({ ...prev, [player.name]: (prev[player.name] || 0) - 5 }))}
                            aria-label={`Minus 5 punktów dla ${player.name}`}
                            style={{ minWidth: "44px", height: "44px", padding: "0 8px", borderRadius: "12px", border: "1px solid rgba(239,68,68,0.5)", background: "rgba(239,68,68,0.12)", color: "#f87171", fontWeight: 900, fontSize: "0.95rem", cursor: "pointer" }}
                          >
                            −5
                          </button>
                          <button
                            onClick={() => setOpenAnswerScores((prev) => ({ ...prev, [player.name]: (prev[player.name] || 0) - 1 }))}
                            aria-label={`Minus punkt dla ${player.name}`}
                            style={{ width: "44px", height: "44px", borderRadius: "12px", border: "1px solid rgba(239,68,68,0.5)", background: "rgba(239,68,68,0.12)", color: "#f87171", fontWeight: 900, fontSize: "1.1rem", cursor: "pointer" }}
                          >
                            −1
                          </button>
                          <Typography sx={{ minWidth: "3ch", textAlign: "center", fontWeight: 900, fontSize: "1.15rem", color: openScore > 0 ? "#2ecc71" : openScore < 0 ? "#ef4444" : "rgba(255,255,255,0.55)" }}>
                            {openScore > 0 ? `+${openScore}` : openScore}
                          </Typography>
                          <button
                            onClick={() => setOpenAnswerScores((prev) => ({ ...prev, [player.name]: (prev[player.name] || 0) + 1 }))}
                            aria-label={`Plus punkt dla ${player.name}`}
                            style={{ width: "44px", height: "44px", borderRadius: "12px", border: "1px solid rgba(46,204,113,0.5)", background: "rgba(46,204,113,0.12)", color: "#2ecc71", fontWeight: 900, fontSize: "1.1rem", cursor: "pointer" }}
                          >
                            +1
                          </button>
                          <button
                            onClick={() => setOpenAnswerScores((prev) => ({ ...prev, [player.name]: (prev[player.name] || 0) + 5 }))}
                            aria-label={`Plus 5 punktów dla ${player.name}`}
                            style={{ minWidth: "44px", height: "44px", padding: "0 8px", borderRadius: "12px", border: "1px solid rgba(46,204,113,0.5)", background: "rgba(46,204,113,0.12)", color: "#2ecc71", fontWeight: 900, fontSize: "0.95rem", cursor: "pointer" }}
                          >
                            +5
                          </button>
                        </Box>
                      )}
                    </Paper>
                  );
                })}
              </Box>
            </Box>
          )}
        </div>

        <div className="question-view__footer game-panel">
          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            <button onClick={handleGoBackWithLog} style={{ background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "16px 32px", borderRadius: "12px", cursor: "pointer", fontWeight: "700" }}>← Wróć (Esc)</button>
            {bettingRound && !bettingRound.settled && (
              <button
                onClick={() => setShowBettingPanel((v) => !v)}
                style={{ background: "rgba(234,179,8,0.92)", color: "#000", border: "none", padding: "14px 24px", borderRadius: "12px", cursor: "pointer", fontWeight: 900, textTransform: "uppercase", fontSize: "0.85rem" }}
              >
                Obstawianie ({Object.keys(bettingRound.bets || {}).length})
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: "16px" }}>
            {gameSettings.quiz?.brzytwaEnabled !== false && !brzytwaUsed && !showAnswer && visibleAnswers.length > 2 && isQuestionActive && answerer && questionBuzzerMode !== "first" && (
              <button
                onClick={() => requestBrzytwa(answerer)}
                title="Usuń jedną złą odpowiedź (pierwsze użycie za darmo, kolejne −połowa pkt pytania)"
                style={{ background: "linear-gradient(135deg,#7c3aed,#a855f7)", border: "none", color: "#fff", padding: "14px 26px", borderRadius: "12px", cursor: "pointer", fontWeight: "900", fontSize: "14px" }}
              >
                BRZYTWA
              </button>
            )}
            <button disabled={!shouldShowAnswerButton} onClick={handleShowAnswerToggle} style={{ background: shouldShowAnswerButton ? (showAnswer ? "#ef4444" : "#2ecc71") : "#4b5563", border: "none", color: "#fff", padding: "16px 40px", borderRadius: "12px", cursor: shouldShowAnswerButton ? "pointer" : "not-allowed", fontWeight: "800", fontSize: "16px" }}>
              {showAnswer ? "UKRYJ" : "POKAŻ ODPOWIEDŹ"}
            </button>
            <button onClick={handleGoBackAndUpdate} style={{ background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "16px 32px", borderRadius: "12px", cursor: "pointer", fontWeight: "700" }}>NASTĘPNE →</button>
          </div>
        </div>
      </div>

      <Modal open={!!enlargedImage} onClose={() => setEnlargedImage(null)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
        <Paper sx={{ p: 1, background: 'transparent !important', border: 'none !important', boxShadow: 'none !important', outline: 'none', position: 'relative' }}>
          {category?.type === "album" && hasMultipleRiddleImages && !showAnswer && (
            <IconButton 
              onClick={(e) => { 
                e.stopPropagation(); 
                const n = currentImageIndex === 0 ? albumRiddleImages.length - 1 : currentImageIndex - 1; 
                setCurrentImageIndex(n); 
                setEnlargedImage(albumRiddleImages[n]); 
              }} 
              sx={{ position: 'absolute', left: '-60px', top: '50%', color: '#fff', background: 'rgba(0,0,0,0.5)', '&:hover': { background: 'rgba(0,0,0,0.8)' } }}
            >
              <ChevronLeftIcon fontSize="large" />
            </IconButton>
          )}
                              <img loading="lazy" decoding="async"
            src={getAssetPath(enlargedImage)} 
            alt="Zoom" 
            style={{ 
              maxWidth: '100%', 
              maxHeight: '92vh', 
              borderRadius: '12px',
              border: (category?.type === "album" && showAnswer) ? "3px solid #2ecc71" : "none",
              boxShadow: (category?.type === "album" && showAnswer) ? "0 0 35px rgba(46, 204, 113, 0.5)" : "0 20px 60px rgba(0,0,0,0.8)"
            }} 
            onClick={() => setEnlargedImage(null)} 
          />
          {category?.type === "album" && hasMultipleRiddleImages && !showAnswer && (
            <IconButton 
              onClick={(e) => { 
                e.stopPropagation(); 
                const n = currentImageIndex === albumRiddleImages.length - 1 ? 0 : currentImageIndex + 1; 
                setCurrentImageIndex(n); 
                setEnlargedImage(albumRiddleImages[n]); 
              }} 
              sx={{ position: 'absolute', right: '-60px', top: '50%', color: '#fff', background: 'rgba(0,0,0,0.5)', '&:hover': { background: 'rgba(0,0,0,0.8)' } }}
            >
              <ChevronRightIcon fontSize="large" />
            </IconButton>
          )}
          {category?.type === "album" && albumAnswerImage && (
            <button 
              onClick={(e) => { 
                e.stopPropagation(); 
                handleShowAnswerToggle();
              }}
              style={{
                position: 'absolute',
                bottom: '16px',
                right: '16px',
                background: showAnswer ? '#ef4444' : '#2ecc71',
                color: '#fff',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '12px',
                fontWeight: '800',
                fontSize: '14px',
                cursor: 'pointer',
                boxShadow: '0 8px 30px rgba(0,0,0,0.8)',
                zIndex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.2s ease'
              }}
            >
              {showAnswer ? "UKRYJ ODPOWIEDŹ" : "POKAŻ ODPOWIEDŹ"}
            </button>
          )}
        </Paper>
      </Modal>
    </>
  );
};

Question.propTypes = {
  category: PropTypes.object.isRequired,
};

export default Question;
