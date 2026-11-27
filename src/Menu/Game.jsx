import { useContext, useCallback, useMemo, useState, useEffect } from "react";
import { AppContext } from "../contexts/AppContext";
import { Typography, Box } from "@mui/material";
import Question from "./Game/Question";
import Results from "./Game/Results";
import QuizLog from "./Game/QuizLog";
import Ranking from "./Ranking";
import HistoryIcon from "@mui/icons-material/History";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import CasinoIcon from "@mui/icons-material/Casino";
import { getCategoryTypeIcons } from "../utils/categoryIcons";
import GameRulesModal from "./GameRulesModal";
import { getQuizScoring } from "../utils/quizScoring";

const getCategoryCardBackground = (index, accent) => {
  if (accent) return `color-mix(in srgb, ${accent} 45%, transparent)`;
  const colors = [
    "rgba(46, 204, 113, 0.45)", // Green
    "rgba(168, 85, 247, 0.45)", // Purple
    "rgba(59, 130, 246, 0.45)", // Blue
    "rgba(239, 68, 68, 0.45)",  // Red
    "rgba(234, 179, 8, 0.45)",  // Yellow
    "rgba(99, 102, 241, 0.45)"  // Indigo
  ];
  return colors[index % colors.length];
};

const getDynamicFontSize = (text, baseSize) => {
  const matches = baseSize.match(/([\d.]+)(rem|vw|px)/g);
  let maxVal = 2.4; 
  if (matches && matches.length > 0) {
    maxVal = parseFloat(matches[matches.length - 1]);
  }

  const length = text.length;
  if (length < 8) return `${maxVal * 1.15}rem`;
  if (length < 12) return `${maxVal * 1.0}rem`;
  if (length < 18) return `${maxVal * 0.95}rem`;
  if (length < 26) return `${maxVal * 1.15}rem`;
  return `${maxVal * 0.95}rem`;
};

const getCategoryLengthClass = (name = "") => {
  const normalizedName = String(name).trim();
  const length = normalizedName.length;
  const words = normalizedName ? normalizedName.split(/\s+/) : [];
  const wordCount = words.length;
  const longestWord = words.reduce(
    (longest, word) => Math.max(longest, word.length),
    0
  );

  let sizeClass = "short";
  if (length <= 8) sizeClass = "tiny";
  else if (length <= 12) sizeClass = "compact";
  else if (length <= 16) sizeClass = "short";
  else if (length <= 22) sizeClass = "medium";
  else if (length <= 28) sizeClass = "long";
  else sizeClass = "verylong";

  const heightClass =
    wordCount >= 3 && length > 18 ? "tall"
    : "regular";

  let wordClass = "compactwords";
  if (longestWord > 15) wordClass = wordCount > 1 ? "ultrawideword" : "extrawideword";
  else if (longestWord > 11) wordClass = wordCount > 1 ? "longwordmulti" : "extrawideword";
  else if (longestWord > 8) wordClass = "wideword";

  const shortNameClass = length <= 8 ? "tiny" : "standard";
  const textSizeClass =
    length <= 8 ? "text-compact"
    : length <= 12 ? "text-medium"
    : length <= 18 ? "text-large"
    : "text-dense";

  let rowClass = "low";
  if (length <= 8) rowClass = "low";
  else if (wordCount > 1 && length <= 18) rowClass = "mid";
  else if (length > 26) rowClass = "high";
  else if (wordCount === 1 && length <= 16) rowClass = "low";
  else rowClass = "base";

  const specialHeightClass =
    (wordCount === 2 && longestWord > 10) || (wordCount >= 3 && length > 18)
      ? "quiz-card--taller"
      : "";

  const detailClass =
    wordCount >= 3 ? "multiline"
    : wordCount === 2 ? "twowords"
    : "singleline";

  const needsExtraWidth =
    longestWord >= 7 ||
    length >= 18 ||
    (wordCount >= 2 && longestWord >= 9 && length >= 14);

  const extraWidthClass = needsExtraWidth ? "wide-name-card" : "";

  return `${sizeClass} ${wordClass} ${shortNameClass} ${textSizeClass} ${detailClass} quiz-card--${heightClass} ${specialHeightClass} ${extraWidthClass} quiz-card--row-${rowClass}`;
};

const getCategoryLayoutGroup = (name = "") => {
  const normalizedName = String(name).trim();
  const words = normalizedName ? normalizedName.split(/\s+/) : [];
  if (words.length > 1 && normalizedName.length > 18) return 0;
  if (normalizedName.length > 26) return 1;
  if (normalizedName.length > 12) return 2;
  return 3;
};

const getCategoryLayoutSeed = (name = "") => String(name).split("").reduce(
  (seed, character) => ((seed * 31) + character.charCodeAt(0)) >>> 0,
  7
);

const shuffleCategories = (categories, shuffleVersion = 0) => {
  const shuffled = [...categories];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  if (shuffled.length === 0) return shuffled;
  const rotation = shuffleVersion % shuffled.length;
  return [...shuffled.slice(rotation), ...shuffled.slice(0, rotation)];
};

// const getSpecificCategoryClass = (name = "") => {
//   const normalized = String(name).trim().toUpperCase();

//   if (normalized.includes("BIOMECHANIKA CHODU")) return "card-fix-biomechanika";
//   if (normalized.includes("MIEJSCOWOŚCI") || normalized.includes("MIEJSCOWOSCI")) return "card-fix-miejscowosci";
//   if (normalized.includes("KRÓL LEW") || normalized.includes("KROL LEW")) return "card-fix-krol-lew";
//   if (normalized.includes("CHMURY")) return "card-fix-chmury";
//   if (normalized.includes("PRAWO O RUCHU DROGOWYM")) return "card-fix-prawo-ruch";
//   if (normalized.includes("PAŃSTWA MIASTA") || normalized.includes("PANSTWA MIASTA")) return "card-fix-country";
//   if (normalized.includes("IMIONA ŚWIATA") || normalized.includes("IMIONA SWIATA")) return "card-fix-country";
//   if (normalized.includes("LUDZIE ULICY")) return "card-fix-urban";

//   return "";
// };

const boardScaleSettings = {
  compact: {
    maxWidth: "800px",
    cardMinHeight: "110px",
    cardPadding: "0.75rem",
    titleSize: "1.4rem",
    gridTemplate: "repeat(auto-fill, minmax(220px, 1fr))",
  },
  normal: {
    maxWidth: "980px",
    cardMinHeight: "140px",
    cardPadding: "1rem",
    titleSize: "1.8rem",
    gridTemplate: "repeat(auto-fill, minmax(280px, 1fr))",
  },
  large: {
    maxWidth: "1300px",
    cardMinHeight: "190px",
    cardPadding: "1.5rem",
    titleSize: "2.5rem",
    gridTemplate: "repeat(auto-fill, minmax(360px, 1fr))",
  },
  extraLarge: {
    maxWidth: "1600px",
    cardMinHeight: "240px",
    cardPadding: "2rem",
    titleSize: "3.2rem",
    gridTemplate: "repeat(auto-fill, minmax(460px, 1fr))",
  },
};


const Game = () => {
  const [isRankingOpen, setIsRankingOpen] = useState(false);
  const [mobilePanel, setMobilePanel] = useState(null);
  const [categoryShuffleVersion, setCategoryShuffleVersion] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const {
    gameSettings,
    quizLog,
    isQuestionActive,
    selectedCategoryName,
    openCategory,
    closeCategory,
    undoAction,
    redoAction,
    dashboardBg,
    appSettings,
    buzzerQueue,
    setBuzzerQueue,
    pendingPicks,
    approvePendingPick,
    rejectPendingPick,
    chooser,
  } = useContext(AppContext);

  // Globalne skróty klawiszowe dla Undo / Redo w trakcie gry
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          redoAction();
        } else {
          undoAction();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redoAction();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undoAction, redoAction]);

  const getUnusedQuestionsCount = (category) =>
    category.list?.filter((question) => question && !question.done).length || 0;

  const handleCategorySelect = useCallback((category) => {
    if (!category.list || category.list.length === 0) return;
    openCategory(category.name);
  }, [openCategory]);

  const handleGoBack = useCallback(() => {
    closeCategory();
  }, [closeCategory]);

  useEffect(() => {
    if (!isQuestionActive) return;
    return () => setCategoryShuffleVersion((version) => version + 1);
  }, [isQuestionActive]);

  const currentCategory = useMemo(() => {
    if (!selectedCategoryName || !gameSettings.quiz?.categories) return null;
    const category = gameSettings.quiz.categories.find(c => c.name === selectedCategoryName);
    return category ? { ...category, randomizeQuestions: gameSettings.quiz?.randomizeQuestions } : null;
  }, [gameSettings.quiz?.categories, gameSettings.quiz?.randomizeQuestions, selectedCategoryName]);

  const shouldHidePanels = appSettings?.focusMode && isQuestionActive;
  const boardScale = boardScaleSettings[appSettings?.boardScale] || boardScaleSettings.normal;
  const shouldShowLog = appSettings?.logVisibility !== "hidden";
  const orderedCategories = useMemo(() => {
    const categories = gameSettings.quiz?.categories || [];
    const groupedCategories = [...categories].sort((first, second) => {
      const groupDifference = getCategoryLayoutGroup(first.name) - getCategoryLayoutGroup(second.name);
      if (groupDifference !== 0) return groupDifference;
      return getCategoryLayoutSeed(first.name) - getCategoryLayoutSeed(second.name);
    });
    return shuffleCategories(groupedCategories, categoryShuffleVersion);
  }, [categoryShuffleVersion, gameSettings.quiz?.categories]);

  const handleRandomCategorySelect = useCallback(() => {
    const candidates = orderedCategories.filter((category) => getUnusedQuestionsCount(category) > 0);
    if (candidates.length === 0) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    handleCategorySelect(pick);
  }, [orderedCategories, handleCategorySelect]);

  const firstBuzzer = buzzerQueue.length > 0 ? buzzerQueue[0] : null;
  const otherBuzzers = buzzerQueue.length > 1 ? buzzerQueue.slice(1) : [];

  return (
    <div className={isQuestionActive ? "game-shell game-shell--question" : "game-shell game-shell--categories"} style={{ width: "100%", maxWidth: isQuestionActive ? "none" : "min(100%, 1400px)", margin: "0 auto" }}>
      <Ranking open={isRankingOpen} onClose={() => setIsRankingOpen(false)} />

      {/* Powiadomienia o wyborach graczy do zatwierdzenia */}
      {pendingPicks.map((pick) => (
        <div key={pick.nonce} style={{ position: "fixed", top: "20px", left: "50%", transform: "translateX(-50%)", zIndex: "var(--layer-game-buzzer, 70)", background: "rgba(234,179,8,0.95)", color: "#000", padding: "14px 22px", borderRadius: "14px", fontWeight: 900, display: "flex", alignItems: "center", gap: "14px", boxShadow: "0 10px 40px rgba(0,0,0,0.5)", flexWrap: "wrap", justifyContent: "center" }}>
          <span>
            {pick.kind === "category" && `${pick.player} wybrał kategorię: ${pick.value}`}
            {pick.kind === "answerer" && `${pick.player} wybrał odpowiadającego: ${pick.value}`}
            {pick.kind === "duel" && `${pick.player} wybrał przeciwnika: ${pick.value}`}
            {pick.kind === "answerOption" && `${pick.player} wybrał odpowiedź${pick.target === "challenger" ? " (wyzwanie)" : ""}: ${String(pick.value).slice(0, 60)}`}
          </span>
          <button onClick={() => approvePendingPick(pick.nonce)} style={{ background: "#16a34a", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "10px", cursor: "pointer", fontWeight: 900 }}>✓ ZATWIERDŹ</button>
          <button onClick={() => rejectPendingPick(pick.nonce)} style={{ background: "#dc2626", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "10px", cursor: "pointer", fontWeight: 900 }}>✗ ODRZUĆ</button>
        </div>
      ))}

      {/* Buzzer Notification Overlay */}
      {firstBuzzer && (
        <div className="game-buzzer-overlay" style={{
          position: "fixed",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          zIndex: "var(--layer-game-buzzer)",
          background: "rgba(15, 23, 42, 0.98)",
          backdropFilter: "blur(25px)",
          color: "#fff",
          padding: "40px",
          borderRadius: "40px",
          border: "4px solid #ef4444",
          boxShadow: "0 0 100px rgba(239, 68, 68, 0.4), 0 40px 80px rgba(0,0,0,0.9)",
          textAlign: "center",
          animation: "buzzerPop 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
          width: "auto",
          minWidth: "450px",
          maxWidth: "90vw",
          display: "flex",
          flexDirection: "column",
          alignItems: "center"
        }}>
          <style>
            {`
              @keyframes buzzerPop {
                0% { transform: translate(-50%, -50%) scale(0.8); opacity: 0; }
                100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
              }
              @keyframes pulseRed {
                0% { box-shadow: 0 0 40px rgba(239, 68, 68, 0.3); }
                50% { box-shadow: 0 0 70px rgba(239, 68, 68, 0.6); }
                100% { box-shadow: 0 0 40px rgba(239, 68, 68, 0.3); }
              }
            `}
          </style>
          <div className="game-buzzer-overlay__glow" style={{ 
            animation: "pulseRed 2s infinite ease-in-out", 
            position: "absolute", 
            top: 0, left: 0, right: 0, bottom: 0, 
            borderRadius: "36px", 
            pointerEvents: "none" 
          }} />
          
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 1 }}>
            <Typography variant="overline" sx={{ color: "#ef4444", fontWeight: "1000", letterSpacing: "4px", fontSize: "1.2rem" }}>
                {otherBuzzers.length > 0 ? "KOLEJKA ZGŁOSZEŃ" : "ZGŁOSZENIE!"}
            </Typography>
            {buzzerQueue.length > 1 && (
                <Box sx={{ background: "#ef4444", color: "#fff", px: 1.5, py: 0.5, borderRadius: "10px", fontWeight: "900", fontSize: "1rem" }}>
                    {buzzerQueue.length}
                </Box>
            )}
          </Box>

          <Typography variant="h2" sx={{ 
            fontWeight: "900", 
            mb: 2, 
            mt: 1,
            textTransform: "uppercase", 
            letterSpacing: "-2px",
            textShadow: "0 0 20px rgba(239, 68, 68, 0.5)",
            lineHeight: 1.1
          }}>
            {firstBuzzer.player}
          </Typography>

          {/* Kolejne osoby w kolejce - Sekcja rozszerzająca się */}
          {otherBuzzers.length > 0 && (
            <Box className="game-buzzer-overlay__queue" sx={{ 
              mt: 1, 
              mb: 4, 
              width: "100%",
              background: "rgba(0,0,0,0.3)",
              borderRadius: "24px",
              border: "1px solid rgba(255,255,255,0.05)",
              overflow: "hidden"
            }}>
              <Box sx={{ p: 2, borderBottom: "1px solid rgba(255,255,255,0.05)", background: "rgba(255,255,255,0.02)" }}>
                 <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.4)", fontWeight: "900", textTransform: "uppercase", letterSpacing: "1px" }}>
                    Następni w kolejce:
                 </Typography>
              </Box>
              <Box sx={{ 
                maxHeight: "200px", 
                overflowY: "auto", 
                p: 2,
                display: "flex",
                flexDirection: "column",
                gap: 1.5
              }}>
                {otherBuzzers.map((buzzer, idx) => (
                  <Box key={idx} sx={{ display: "flex", alignItems: "center", gap: 2, justifyContent: "center" }}>
                    <Typography sx={{ color: "rgba(255,255,255,0.3)", fontWeight: "900", fontSize: "1.1rem" }}>{idx + 2}.</Typography>
                    <Typography variant="h5" sx={{ fontWeight: "800", color: "rgba(255,255,255,0.9)" }}>
                        {buzzer.player}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          )}
          
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2, width: "100%", mt: otherBuzzers.length === 0 ? 2 : 0 }}>
            <button
              className="game-buzzer-overlay__primary"
                onClick={() => setBuzzerQueue(prev => prev.slice(1))}
                style={{
                background: "#ef4444",
                color: "#fff",
                border: "none",
                padding: "18px 60px",
                borderRadius: "24px",
                fontWeight: "900",
                cursor: "pointer",
                fontSize: "1.5rem",
                textTransform: "uppercase",
                transition: "all 0.2s",
                boxShadow: "0 8px 0 #b91c1c",
                width: "100%"
                }}
                onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'translateY(4px)';
                    e.currentTarget.style.boxShadow = '0 4px 0 #b91c1c';
                }}
                onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 8px 0 #b91c1c';
                }}
            >
                {otherBuzzers.length > 0 ? "NASTĘPNY" : "ROZUMIEM"}
            </button>

            {otherBuzzers.length > 0 && (
                <button 
                    onClick={() => setBuzzerQueue([])}
                    style={{ 
                        background: "transparent",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: "rgba(255,255,255,0.4)",
                        padding: "10px",
                        borderRadius: "16px",
                        cursor: "pointer",
                        fontWeight: "800",
                        fontSize: "0.8rem",
                        textTransform: "uppercase"
                    }}
                >
                    Wyczyść wszystkich
                </button>
            )}
          </Box>
        </div>
      )}

      {/* Warstwa "napaćkanego" tła */}
      {!isQuestionActive && (
        <div 
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            zIndex: "var(--layer-base)",
            pointerEvents: "none",
            ...dashboardBg
          }} 
        />
      )}

      {!shouldHidePanels && (
        <>
          <div className="game-mobile-tools" aria-label="Narzędzia prowadzącego">
            <button
              type="button"
              className={mobilePanel === "results" ? "is-active" : ""}
              aria-expanded={mobilePanel === "results"}
              onClick={() => setMobilePanel((current) => current === "results" ? null : "results")}
            >
              <EmojiEventsIcon fontSize="small" /> Wyniki <span>{gameSettings.players.length}</span>
            </button>
            {shouldShowLog && (
              <button
                type="button"
                className={mobilePanel === "history" ? "is-active" : ""}
                aria-expanded={mobilePanel === "history"}
                onClick={() => setMobilePanel((current) => current === "history" ? null : "history")}
              >
                <HistoryIcon fontSize="small" /> Historia <span>{quizLog.length}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRandomCategorySelect}
              aria-label="Wylosuj kategorię"
            >
              <CasinoIcon fontSize="small" /> Losuj
            </button>
          </div>
          <Results
            mobileOpen={mobilePanel === "results"}
            onMobileToggle={() => setMobilePanel((current) => current === "results" ? null : "results")}
          />
          {shouldShowLog && (
            <QuizLog
              mobileOpen={mobilePanel === "history"}
              onMobileToggle={() => setMobilePanel((current) => current === "history" ? null : "history")}
            />
          )}
        </>
      )}

      {isQuestionActive && currentCategory ? (
        <Question category={currentCategory} handleGoBack={handleGoBack} />
      ) : (
        <div className="category-screen">
          <div className="category-screen__header" style={{ textAlign: "center" }}>
            <h1 
              style={{ 
                fontSize: "3.5rem", 
                fontWeight: "900", 
                textTransform: "uppercase", 
                letterSpacing: "-2px",
                margin: 0,
                lineHeight: 1
              }}
            >
              KATEGORIE
            </h1>
            <div style={{ marginTop: "14px", display: "flex", alignItems: "center", justifyContent: "center", gap: "14px", flexWrap: "wrap" }}>
              {chooser && (
                <div style={{ color: "rgba(255,255,255,0.65)", fontWeight: 800, fontSize: "0.95rem", textTransform: "uppercase", letterSpacing: "1px" }}>
                  Wyznacza: <span style={{ color: "#eab308" }}>{chooser}</span>
                </div>
              )}
              <button
                onClick={() => setShowRules(true)}
                style={{ background: "rgba(74,222,128,0.12)", border: "1px solid rgba(74,222,128,0.4)", color: "#4ade80", borderRadius: "10px", padding: "8px 18px", fontWeight: 800, fontSize: "0.72rem", letterSpacing: "1.5px", cursor: "pointer" }}
              >
                ZASADY
              </button>
            </div>
          </div>
          
          <div 
            className="quiz-grid"
            style={{ 
              display: "grid",
              gap: "1rem"
            }}
          >
            {orderedCategories.map((category, index) => {
              const unusedQuestionsCount = getUnusedQuestionsCount(category);
              const isActive = unusedQuestionsCount > 0;
              const cardBg = getCategoryCardBackground(index, category.accent);
              const dynamicSize = getDynamicFontSize(category.name, boardScale.titleSize);
              const categoryIcons = getCategoryTypeIcons(category, gameSettings.quiz?.answererMode === "buzzer");

              return (
                <div 
                  key={index} 
                  className={`quiz-card quiz-card--${getCategoryLengthClass(category.name)}`.trim()} 
                  role="button"
                  tabIndex={isActive ? 0 : -1}
                  aria-disabled={!isActive}
                  onClick={() => isActive && handleCategorySelect(category)}
                  onKeyDown={(event) => {
                    if (!isActive) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleCategorySelect(category);
                    }
                  }}
                  style={{ 
                    opacity: isActive ? 1 : 0.4, 
                    cursor: isActive ? "pointer" : "not-allowed",
                    border: "1px solid rgba(255,255,255,0.1)",
                    background: cardBg,
                    backgroundColor: cardBg,
                    backdropFilter: "blur(8px)",
                    minHeight: "clamp(6.5rem, 18vh, 11rem)",
                    display: "grid",
                    placeItems: "center",
                    textAlign: "center",
                    padding: boardScale.cardPadding,
                    borderRadius: "24px",
                    boxShadow: isActive ? "0 10px 30px rgba(0,0,0,0.3)" : "none",
                    transition: "all 0.3s ease",
                    overflow: "hidden",
                    wordBreak: "normal",
                    position: "relative"
                  }}
                >
                  {categoryIcons.length > 0 && (
                    <div style={{ position: "absolute", top: "10px", left: "12px", display: "flex", gap: "6px", zIndex: 2 }}>
                      {categoryIcons.map((Icon, iconIndex) => (
                        <Icon
                          key={iconIndex}
                          sx={{ fontSize: "1.15rem", color: "rgba(255,255,255,0.85)", filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.6))" }}
                        />
                      ))}
                    </div>
                  )}
                  <h3
                    className="quiz-card__title"
                    style={{
                      fontFamily: "inherit",
                      fontSize: dynamicSize,
                      fontWeight: 900,
                      lineHeight: 1.1,
                      margin: 0,
                      textAlign: "center",
                      width: "100%",
                      color: "#fff",
                      textTransform: "uppercase",
                      letterSpacing: "-1.5px",
                      wordBreak: "normal",
                      overflowWrap: "normal",
                      whiteSpace: "normal",
                      textShadow: "0 2px 10px rgba(0,0,0,0.5)",
                    }}
                  >
                    {category.name}
                  </h3>
                  <div className="quiz-card__info-wrap">
                    <p className="quiz-card__info" style={{ color: "rgba(255,255,255,0.7)", fontWeight: 800, fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "1px" }}>
                      POZOSTAŁO: {unusedQuestionsCount}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="category-screen__ranking" style={{ textAlign: "center", display: "flex", gap: "12px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleRandomCategorySelect}
              aria-label="Wylosuj kategorię"
              style={{
                background: "rgba(234, 179, 8, 0.12)",
                color: "#eab308",
                border: "1px solid rgba(234, 179, 8, 0.35)",
                padding: "16px 24px",
                borderRadius: "12px",
                fontWeight: "800",
                cursor: "pointer",
                fontSize: "1rem",
                textTransform: "uppercase",
                letterSpacing: "1px",
                transition: "all 0.2s",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px"
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = "rgba(234, 179, 8, 0.22)";
                e.currentTarget.style.transform = "translateY(-2px)";
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = "rgba(234, 179, 8, 0.12)";
                e.currentTarget.style.transform = "translateY(0)";
              }}
            >
              <CasinoIcon fontSize="small" /> LOSUJ KATEGORIĘ
            </button>
            <button 
              onClick={() => setIsRankingOpen(true)}
              style={{ 
                background: "rgba(255,255,255,0.05)", 
                color: "#fff", 
                border: "1px solid rgba(255,255,255,0.1)", 
                padding: "16px 48px", 
                borderRadius: "12px", 
                fontWeight: "800", 
                cursor: "pointer", 
                fontSize: "1rem",
                textTransform: "uppercase",
                letterSpacing: "1px",
                transition: "all 0.2s"
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = "rgba(255,255,255,0.1)";
                e.currentTarget.style.transform = "translateY(-2px)";
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = "rgba(255,255,255,0.05)";
                e.currentTarget.style.transform = "translateY(0)";
              }}
            >
              RANKING GRACZY
            </button>
          </div>
              <GameRulesModal
        open={showRules}
        onClose={() => setShowRules(false)}
        scoring={getQuizScoring(gameSettings.quiz)}
      />
    </div>
      )}
    </div>
  );
};

export default Game;
