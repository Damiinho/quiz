export const compactGameSnapshot = (state, referenceQuiz = state?.gameSettings?.quiz) => {
  if (!state) return null;
  const sourceSettings = state.gameSettings || { players: [], quiz: null, wiemLepiejLimit: 1 };
  const quiz = sourceSettings.quiz || referenceQuiz;
  const completedQuestionIds = state.completedQuestionIds || (quiz?.categories || [])
    .flatMap((category) => (category.list || [])
      .filter((question) => question.done)
      .map((question) => question.id))
    .filter(Boolean);

  return {
    gameSettings: {
      ...sourceSettings,
      players: JSON.parse(JSON.stringify(sourceSettings.players || [])),
      quiz: undefined,
    },
    quizId: state.quizId || quiz?.id || null,
    completedQuestionIds,
    scoreHistory: JSON.parse(JSON.stringify(state.scoreHistory || [])),
    isQuestionActive: Boolean(state.isQuestionActive),
    selectedCategoryName: state.selectedCategoryName || null,
    wheelRoundState: state.wheelRoundState ? JSON.parse(JSON.stringify(state.wheelRoundState)) : null,
    showAnswer: Boolean(state.showAnswer),
    isAudioPlaying: false,
    buzzerQueue: JSON.parse(JSON.stringify(state.buzzerQueue || [])),
    auctionBids: JSON.parse(JSON.stringify(state.auctionBids || {})),
    playerAnswers: JSON.parse(JSON.stringify(state.playerAnswers || {})),
    auctionStage: state.auctionStage || 0,
    isAuctionTimerRunning: Boolean(state.isAuctionTimerRunning),
  };
};

export const restoreQuizProgress = (quiz, completedQuestionIds = []) => {
  if (!quiz) return null;
  const completedIds = new Set(completedQuestionIds);
  return {
    ...quiz,
    categories: (quiz.categories || []).map((category) => ({
      ...category,
      list: (category.list || []).map((question) => ({
        ...question,
        done: completedIds.has(question.id),
      })),
    })),
  };
};

export const compactQuizLog = (log, referenceQuiz) => (Array.isArray(log) ? log : []).map((entry) => {
  const compactLegacySnapshot = (snapshot) => {
    if (!snapshot?.gameSettings) return snapshot;
    const sourceQuiz = snapshot.gameSettings.quiz;
    const completedQuestionIds = snapshot.completedQuestionIds || (sourceQuiz?.categories || [])
      .flatMap((category, categoryIndex) => (category.list || [])
        .map((question, questionIndex) => ({ question, categoryIndex, questionIndex }))
        .filter(({ question }) => question.done)
        .map(({ question, categoryIndex, questionIndex }) =>
          question.id || referenceQuiz?.categories?.[categoryIndex]?.list?.[questionIndex]?.id
        ))
      .filter(Boolean);

    return {
      ...snapshot,
      gameSettings: { ...snapshot.gameSettings, quiz: undefined },
      quizId: snapshot.quizId || sourceQuiz?.id || referenceQuiz?.id || null,
      completedQuestionIds,
    };
  };

  return {
    ...entry,
    before: compactLegacySnapshot(entry.before),
    after: compactLegacySnapshot(entry.after),
  };
});

export const getScoreTimeline = (quizLog = [], undoPointer = quizLog.length - 1, fallbackPlayers = []) => {
  const activeLog = (quizLog || []).slice(0, Math.max(0, undoPointer + 1));
  const initialPlayers = activeLog[0]?.before?.gameSettings?.players || fallbackPlayers;
  const playerNames = new Set(initialPlayers.map((player) => player.name));
  const labels = ["Start"];
  const valuesByPlayer = new Map(initialPlayers.map((player) => [player.name, [Number(player.points) || 0]]));
  const changes = [];

  activeLog.forEach((entry) => {
    const beforePlayers = entry.before?.gameSettings?.players;
    const afterPlayers = entry.after?.gameSettings?.players;
    if (!beforePlayers || !afterPlayers) return;

    const beforePoints = new Map(beforePlayers.map((player) => [player.name, Number(player.points) || 0]));
    const afterPoints = new Map(afterPlayers.map((player) => [player.name, Number(player.points) || 0]));
    const names = new Set([...beforePoints.keys(), ...afterPoints.keys()]);
    const changedPlayers = [...names]
      .filter((name) => beforePoints.get(name) !== afterPoints.get(name))
      .map((name) => ({
        name,
        before: beforePoints.get(name) ?? 0,
        after: afterPoints.get(name) ?? 0,
        delta: (afterPoints.get(name) ?? 0) - (beforePoints.get(name) ?? 0),
      }));
    if (changedPlayers.length === 0) return;

    changedPlayers.forEach(({ name }) => playerNames.add(name));
    const label = entry.timestamp || `Akcja ${labels.length}`;
    labels.push(label);
    playerNames.forEach((name) => {
      if (!valuesByPlayer.has(name)) valuesByPlayer.set(name, Array(labels.length - 1).fill(null));
      const values = valuesByPlayer.get(name);
      if (values.length < labels.length - 1) values.push(null);
      values.push(afterPoints.has(name) ? afterPoints.get(name) : null);
    });
    changes.push({ timestamp: label, description: entry.description || entry.type || "Zmiana punktów", players: changedPlayers });
  });

  return {
    labels,
    series: [...valuesByPlayer].map(([name, values]) => ({ name, values })),
    changes,
  };
};

const createEmptyPlayerStats = (name) => ({
  name,
  positiveChanges: 0,
  negativeChanges: 0,
  pointsGained: 0,
  currentStreak: 0,
  longestStreak: 0,
  firstBuzzers: 0,
  buzzCount: 0,
  fastestResponseMs: null,
  longestLossStreak: 0,
  currentLossStreak: 0,
  riskWins: 0,
  pointsByCategory: {},
});

export const buildPlayerStats = (quizLog = [], undoPointer = quizLog.length - 1, players = [], quiz = null) => {
  const riskCategoryNames = new Set(
    (quiz?.categories || [])
      .filter((cat) => ["auction", "wheel", "duel"].includes(cat?.type))
      .map((cat) => cat.name)
  );
  const activeLog = (quizLog || []).slice(0, Math.max(0, undoPointer + 1));
  const statsByName = new Map((players || []).map((player) => [player.name, createEmptyPlayerStats(player.name)]));
  const ensureStats = (name) => {
    if (!statsByName.has(name)) statsByName.set(name, createEmptyPlayerStats(name));
    return statsByName.get(name);
  };

  const applyPointsDelta = (playerName, delta, categoryName) => {
    if (!playerName || delta === 0) return;
    const playerStats = ensureStats(playerName);
    if (delta > 0) {
      playerStats.positiveChanges += 1;
      playerStats.pointsGained += delta;
      playerStats.currentStreak += 1;
      playerStats.longestStreak = Math.max(playerStats.longestStreak, playerStats.currentStreak);
      playerStats.currentLossStreak = 0;
      if (riskCategoryNames.has(categoryName)) playerStats.riskWins += 1;
      if (categoryName) {
        playerStats.pointsByCategory[categoryName] = (playerStats.pointsByCategory[categoryName] || 0) + delta;
      }
    } else {
      playerStats.negativeChanges += 1;
      playerStats.currentStreak = 0;
      playerStats.currentLossStreak += 1;
      playerStats.longestLossStreak = Math.max(playerStats.longestLossStreak, playerStats.currentLossStreak);
    }
  };

  activeLog.forEach((entry) => {
    if (entry.type === "QUESTION_DONE") {
      // openAnswer: host oceniały +/-1/+/-5, a punkty zapisały się
      // w scores wpisu zamiast osobnych POINTS_CHANGE.
      if (entry.scores && typeof entry.scores === "object") {
        Object.entries(entry.scores).forEach(([name, delta]) => {
          applyPointsDelta(name, Number(delta) || 0, entry.categoryName);
        });
      }
      const buzzers = Array.isArray(entry.buzzers) && entry.buzzers.length > 0
        ? entry.buzzers
        : (entry.firstBuzzer ? [entry.firstBuzzer] : []);
      if (buzzers.length > 0 && buzzers[0].player) {
        const firstStats = ensureStats(buzzers[0].player);
        firstStats.firstBuzzers += 1;
      }
      // BŁYSKAWICA: liczymy tylko buzz zakończony poprawną odpowiedzią.
      // Wpisy sprzed tej zmiany nie mają correctBuzzes - dla nich
      // zachowujemy stare liczenie po wszystkich buzzerach.
      const hasCorrectBuzzData = Array.isArray(entry.correctBuzzes);
      const correctBuzzNames = hasCorrectBuzzData
        ? new Set(entry.correctBuzzes.map((b) => String(b?.player || "").toLowerCase()))
        : null;
      buzzers.forEach((buzzer) => {
        if (!buzzer?.player) return;
        const buzzerStats = ensureStats(buzzer.player);
        buzzerStats.buzzCount += 1;
        const countsForSpeed = !hasCorrectBuzzData
          || correctBuzzNames.has(String(buzzer.player).toLowerCase());
        const responseMs = Number(buzzer.responseMs);
        if (countsForSpeed && Number.isFinite(responseMs) && (buzzerStats.fastestResponseMs === null || responseMs < buzzerStats.fastestResponseMs)) {
          buzzerStats.fastestResponseMs = responseMs;
        }
      });
    }

    // Akcje koła fortuny nie tworzą wpisów POINTS_CHANGE - punkty
    // wygranej są doliczane przez recordWheelRoundAction. Liczymy
    // dodatni wynik punktowy z migawki jako wygraną w kole (RYZYKANT).
    if (entry.type === "WHEEL_ROUND_ACTION") {
      const beforePlayers = entry.before?.gameSettings?.players || [];
      const afterPlayers = entry.after?.gameSettings?.players || [];
      const wheelCategoryName = entry.after?.selectedCategoryName || entry.before?.selectedCategoryName;
      if (wheelCategoryName && riskCategoryNames.has(wheelCategoryName)) {
        afterPlayers.forEach((player, index) => {
          const delta = (Number(player?.points) || 0) - (Number(beforePlayers[index]?.points) || 0);
          if (delta > 0 && player?.name) ensureStats(player.name).riskWins += 1;
        });
      }
    }

    if (entry.type !== "POINTS_CHANGE") return;
    const playerIndex = Number(entry.playerIndex);
    const playerName = entry.after?.gameSettings?.players?.[playerIndex]?.name
      || entry.before?.gameSettings?.players?.[playerIndex]?.name;
    applyPointsDelta(playerName, Number(entry.change) || 0, entry.categoryName);
  });

  return [...statsByName.values()];
};

// Przy remisach punkty bonusu dzielą się na liczbę współdzielących
// i zaokrągla do połówek w górę.
const shareBonusPoints = (points, count) => {
  const share = (Number(points) || 0) / Math.max(1, count);
  return Math.ceil(share * 2) / 2;
};

export const buildEndBonuses = (playerStats = [], players = [], bonusesCfg = {}) => {
  const b = bonusesCfg || {};
  const bonuses = [];
  const withStats = (playerStats || []).filter((stats) => stats.longestStreak > 0 || stats.firstBuzzers > 0 || stats.pointsGained > 0 || stats.longestLossStreak > 0 || stats.riskWins > 0);
  if (withStats.length === 0) return bonuses;

  const mvp = [...withStats].sort((a, b) =>
    (b.longestStreak - a.longestStreak) || (b.pointsGained - a.pointsGained) || (b.positiveChanges - a.positiveChanges)
  )[0];
  if (mvp && mvp.longestStreak > 0) {
    bonuses.push({ key: "mvp", title: "MISTRZ WIECZORU", description: `Najdłuższa passa: ${mvp.longestStreak} trafień z rzędu`, points: b.mvp ?? 3, playerNames: [mvp.name] });
  }

  const speedsters = withStats.filter((stats) => stats.fastestResponseMs !== null);
  if (speedsters.length > 0) {
    const fastest = [...speedsters].sort((a, b) => a.fastestResponseMs - b.fastestResponseMs)[0];
    bonuses.push({ key: "speed", title: "BŁYSKAWICA", description: `Najszybsza poprawna odpowiedź: ${Math.round(fastest.fastestResponseMs / 100) / 10}s`, points: b.lightning ?? 2, playerNames: [fastest.name] });
  }

  const buzzerKings = withStats.filter((stats) => stats.firstBuzzers > 0);
  if (buzzerKings.length > 0) {
    const topBuzzers = [...buzzerKings].sort((a, b) => b.firstBuzzers - a.firstBuzzers);
    const bestCount = topBuzzers[0].firstBuzzers;
    const winners = topBuzzers.filter((stats) => stats.firstBuzzers === bestCount).map((stats) => stats.name);
    if (bestCount > 0) {
      bonuses.push({ key: "buzzer", title: "REKIN", description: `${bestCount} pierwszych zgłoszeń`, points: shareBonusPoints(b.shark ?? 2, winners.length), playerNames: winners });
    }
  }

  const riskTakers = withStats.filter((stats) => stats.riskWins > 0);
  if (riskTakers.length > 0) {
    const best = [...riskTakers].sort((a, b) => b.riskWins - a.riskWins)[0];
    const tied = riskTakers.filter((stats) => stats.riskWins === best.riskWins).map((stats) => stats.name);
    bonuses.push({ key: "risk", title: "RYZYKANT", description: `${best.riskWins} wygranych w licytacjach, kołach i pojedynkach`, points: shareBonusPoints(b.risk ?? 2, tied.length), playerNames: tied });
  }

  // SERIA POMYŁEK: wygrywa gracz z najdłuższą serią pudłospustów —
  // także gdy nikt nie dobija do 4 (wtedy i tak ktoś dostaje punkt).
  // Przy remisie punkty dzielą się między współdzielących.
  const lossCandidates = withStats.filter((stats) => stats.longestLossStreak > 0);
  if (lossCandidates.length > 0) {
    const bestLoss = Math.max(...lossCandidates.map((stats) => stats.longestLossStreak));
    const lossWinners = lossCandidates
      .filter((stats) => stats.longestLossStreak === bestLoss)
      .map((stats) => stats.name);
    bonuses.push({
      key: "lossstreak",
      title: "SERIA POMYŁEK",
      description: `${bestLoss} pudłospustów z rzędu — sportowa zaliczka`,
      points: shareBonusPoints(b.failstreak ?? 1, lossWinners.length),
      playerNames: lossWinners,
    });
  }

  // KOLARZ: 1. i 2. miejsce w sumie punktów rundy z kół fortuny.
  // Przy remisie na miejscu punkty bonusu dzielą się między współdzielących.
  const wheelRacers = (players || []).filter((player) => (Number(player.wheelPoints) || 0) > 0);
  if (wheelRacers.length > 0) {
    const wheelSorted = [...wheelRacers].sort((a, b) =>
      (Number(b.wheelPoints) || 0) - (Number(a.wheelPoints) || 0)
    );
    const distinctScores = [...new Set(wheelSorted.map((player) => Number(player.wheelPoints) || 0))];
    const cyclistPlaces = [
      { score: distinctScores[0], points: b.cyclistFirst ?? 3, place: "1. miejsce" },
      { score: distinctScores[1], points: b.cyclistSecond ?? 1, place: "2. miejsce" },
    ].filter((entry) => entry.score !== undefined);
    cyclistPlaces.forEach((entry) => {
      const names = wheelSorted
        .filter((player) => (Number(player.wheelPoints) || 0) === entry.score)
        .map((player) => player.name);
      bonuses.push({
        key: `wheel-${entry.place}`,
        title: "KOLARZ",
        description: `${entry.place} w kole fortuny (${entry.score} pkt)`,
        points: shareBonusPoints(entry.points, names.length),
        playerNames: names,
      });
    });
  }

  return bonuses;
};

export const buildScoreReportRows = (players, scoreTimeline) => {
  const rankingRows = [...(players || [])]
    .sort((first, second) => (Number(second.points) || 0) - (Number(first.points) || 0))
    .map((player, index) => ({
      Typ: "RANKING KOŃCOWY",
      Czas: "",
      Miejsce: index + 1,
      Gracz: player.name,
      Punkty: player.points,
      Zmiana: "",
      Akcja: "",
    }));
  const historyRows = (scoreTimeline?.changes || []).flatMap((change) => change.players.map((player) => ({
    Typ: "HISTORIA PUNKTÓW",
    Czas: change.timestamp,
    Miejsce: "",
    Gracz: player.name,
    Punkty: player.after,
    Zmiana: player.delta,
    Akcja: change.description,
  })));

  return [...rankingRows, ...historyRows];
};