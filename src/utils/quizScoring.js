// Domyślna punktacja quizu - wartości zgodne z oficjalnymi zasadami gry.
// Quiz może nadpisać dowolne pola przez `quiz.scoring` (merdż głęboki).
export const DEFAULT_QUIZ_SCORING = {
  // Kategorie standardowe: standard, illustrated, album
  // (oraz forehead/buzzer mają własne reguły poniżej).
  standard: {
    correct: 1,        // dobra odpowiedź
    selfCorrect: 2,    // dobra, gdy wyznaczający wyznaczył samego siebie
    wrong: 0,          // zła odpowiedź
    selfWrong: -1,     // zła, gdy wyznaczający wyznaczył samego siebie
  },
  // Pytanie z buzzerem "pierwszy, ten lepszy" - nikt nie jest wyznaczany.
  buzzer: {
    correct: 1,
    wrong: -1,
  },
  // Licytacja.
  auction: {
    correct: 2,
    wrong: -2,
    passivePenalty: -1, // kara za pasywność (decyzja hosta)
  },
  // Czółko: punkty zależą od liczby zadanych pytań "prawda/fałsz".
  forehead: {
    // Punkty za poprawne odgadnięcie wg liczby pytań (progi rosnące).
    ladder: [
      { upTo: 6, points: 3 },
      { upTo: 7, points: 2 },
      { upTo: 8, points: 1 },
      { upTo: 9, points: 0 },
      { upTo: 10, points: -1 },
    ],
    exhaustedAfter: 10,   // po ilu pytaniach brak odpowiedzi = porażka
    exhaustedPoints: -2,  // punkty przy braku dobrej odpowiedzi po limicie
    wrongPoints: 0,       // zła odpowiedź przed limitem pytań
    chooserMinPoints: 0,  // min. pkt, żeby zostać wyznaczającym
  },
  // Recytacja / kołowa: punkty wg miejsc (indeks = miejsce - 1,
  // ostatnia wartość dla 5. miejsca i niżej).
  circle: {
    places: [2, 1, 0, -1, -2],
  },
  // Brzytwa: koszt kolejnych użyć jako ułamek standardowej stawki.
  brzytwa: {
    firstFree: true,
    costDivisor: 2, // 2 = połowa standardowej stawki za dobrą odpowiedź
  },
  // Koło fortuny.
  wheel: {
    vowelCost: 5,    // domyślny koszt samogłoski (kategoria może nadpisać)
    guessBonus: 10,  // premia za odgadnięcie hasła w rundzie
  },
  // Wiem lepiej: wartości "dodatkowe" poza punktacją pytania.
  wiemLepiej: {
    challengerCorrect: 2,          // wyzywający odpowiedział dobrze
    challengerWrong: -2,           // wyzywający odpowiedział źle
    challengerPenalty: -2,         // wyzywający, gdy odpowiadający trafił
    answererAdmit: 0,              // odpowiadający przyznał, że nie wie
    answererWrongExtra: -1,        // dodatkowa kara za pudło wyzywanego
  },
  // Bonusy końcowe gry.
  bonuses: {
    cyclistFirst: 3,   // Kolarz - 1. miejsce
    cyclistSecond: 1,  // Kolarz - 2. miejsce
    lightning: 2,      // Błyskawica
    mvp: 3,            // Mistrz wieczoru
    shark: 2,          // Rekin
    risk: 2,           // Ryzykant
    failstreak: 1,     // Seria pomyłek
  },
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const mergeScoring = (base, override) => {
  if (!isPlainObject(override)) return base;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = mergeScoring(out[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
};

// Zwraca efektywną punktację quizu (domyślna + nadpisania z quiz.scoring).
export const getQuizScoring = (quiz) => mergeScoring(DEFAULT_QUIZ_SCORING, quiz?.scoring);

// Punkty za poprawną odpowiedź w czółku wg liczby zadanych pytań.
export const foreheadPointsFor = (questionsCount, forehead = DEFAULT_QUIZ_SCORING.forehead) => {
  const ladder = Array.isArray(forehead?.ladder) ? forehead.ladder : [];
  const count = Math.max(0, Number(questionsCount) || 0);
  const step = ladder.find((entry) => count <= Number(entry.upTo));
  if (step) return Number(step.points) || 0;
  return Number(forehead?.exhaustedPoints ?? -2) || 0;
};

// Punkty za kolejne miejsca w rundzie kołowej.
export const circlePlacePoints = (place, circle = DEFAULT_QUIZ_SCORING.circle) => {
  const places = Array.isArray(circle?.places) && circle.places.length > 0
    ? circle.places
    : DEFAULT_QUIZ_SCORING.circle.places;
  const idx = Math.max(0, (Number(place) || 1) - 1);
  return Number(places[Math.min(idx, places.length - 1)]) || 0;
};
