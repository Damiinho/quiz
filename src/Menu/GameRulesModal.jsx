import PropTypes from "prop-types";
import { Modal, Box, Typography, Paper, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { getQuizScoring } from "../utils/quizScoring";

const fmt = (n) => (Number(n) > 0 ? `+${n}` : `${n}`);

const buildSections = (sc) => [
  {
    title: "Zasady ogólne",
    items: [
      "Wyznaczający jest ustanawiany przez poprawną odpowiedź na pytanie — nie ma go przed pierwszą kategorią.",
      "Wyznaczający wybiera kategorię i odpowiadającego (może wyznaczyć samego siebie — wtedy obowiązuje podwyższona/obniżona punktacja).",
      "Kto odpowie poprawnie, zostaje wyznaczającym na kolejne pytanie.",
      "Po pudle gracz jest blokowany jako odpowiadający, dopóki ktoś nie odpowie poprawnie.",
      "Mistrz gry może w każdej chwili cofnąć ostatnią akcję (log gry).",
    ],
  },
  {
    title: "Pytania standardowe (też grafika, album)",
    items: [
      `Dobra odpowiedź: ${fmt(sc.standard.correct)} pkt`,
      `Dobra odpowiedź, gdy wyznaczający wyznaczył samego siebie: ${fmt(sc.standard.selfCorrect)} pkt`,
      `Zła odpowiedź: ${fmt(sc.standard.wrong)} pkt`,
      `Zła odpowiedź, gdy wyznaczający wyznaczył samego siebie: ${fmt(sc.standard.selfWrong)} pkt`,
      "Odpowiedź otwarta: mistrz gry ocenia odpowiedzi ręcznie.",
    ],
  },
  {
    title: "Pytanie z buzzerem",
    items: [
      "Odpowiada ten, kto pierwszy wciśnie ZGŁOŚ SIĘ — nikt nie jest wyznaczany, kolejka buzerów jest publiczna.",
      `Dobra odpowiedź: ${fmt(sc.buzzer.correct)} pkt · Zła odpowiedź: ${fmt(sc.buzzer.wrong)} pkt`,
    ],
  },
  {
    title: "Licytacja",
    items: [
      "W licytacji biorą udział wszyscy gracze — oferty składa się na żywo i zawsze przewyższają obecną.",
      "Wygrany licytacji zostaje odpowiadającym i zobowiązuje się wymienić co najmniej tyle elementów kategorii, ile wylicytował.",
      `Dobra odpowiedź: ${fmt(sc.auction.correct)} pkt · Zła odpowiedź: ${fmt(sc.auction.wrong)} pkt`,
      `Kara za pasywność: ${fmt(sc.auction.passivePenalty)} pkt — może ją nałożyć mistrz gry graczowi bez aktywnej oferty.`,
    ],
  },
  {
    title: "Czółko",
    items: [
      "Odpowiadający odgaduje ukryte hasło, zadając pytania typu prawda/fałsz. Pozostali gracze i mistrz gry odpowiadają na nie; pytanie bez jednoznacznej odpowiedzi można uznać za niebyłe.",
      `Punkty za poprawne odgadnięcie wg liczby pytań: ${sc.forehead.ladder.map((s) => `do ${s.upTo} — ${fmt(s.points)}`).join(", ")}.`,
      `Brak dobrej odpowiedzi po ${sc.forehead.exhaustedAfter} pytaniach: ${fmt(sc.forehead.exhaustedPoints)} pkt. Zła odpowiedź przed limitem: ${fmt(sc.forehead.wrongPoints)} pkt.`,
      `Wyznaczającym zostaje gracz, jeśli za rundę uzyska co najmniej ${sc.forehead.chooserMinPoints} pkt.`,
    ],
  },
  {
    title: "Recytacja / kołowa",
    items: [
      "Gracze po kolei (w kolejności na liście, jak siedzą) recytują po jednym słowie utworu lub wymieniają słowa ze zbioru wskazanego w pytaniu.",
      "Grę rozpoczyna gracz wskazany przez wyznaczającego — przy braku wyznaczającego wybiera mistrz gry lub losowanie.",
      "Kto nie potrafi odpowiedzieć — odpada; mistrz gry może cofnąć odpadnięcie.",
      `Miejsca wg kolejności odpadania: ${sc.circle.places.map((p, i) => `${i + 1}. — ${fmt(p)}`).join(", ")}.`,
    ],
  },
  {
    title: "Pojedynek",
    items: [
      "Wyznaczający wybiera dwóch zawodników (może siebie). Gdy brak wyznaczającego — wybiera mistrz gry lub losowanie.",
      "Mistrz gry ocenia wynik: wygrany dostaje maksymalne punkty kategorii, pokonany traci je samo; remis daje oba miejsca remisowe punkty obu.",
      "Zwycięzca zostaje kolejnym wyznaczającym.",
    ],
  },
  {
    title: "Wiem lepiej",
    items: [
      `Dostępne raz na grę (limit: ${sc.wiemLepiej ? "konfigurowalny" : "1"}), nie w pytaniach z buzzerem i kategoriach niestandardowych — tylko jeden gracz na pytanie.`,
      `Wyzywający: dobra odpowiedź ${fmt(sc.wiemLepiej.challengerCorrect)} pkt, zła ${fmt(sc.wiemLepiej.challengerWrong)} pkt; gdy wyzywany odpowie dobrze — wyzywający ${fmt(sc.wiemLepiej.challengerPenalty)} pkt.`,
      `Odpowiadający (poza punktacją pytania): przyznanie że nie wie ${fmt(sc.wiemLepiej.answererAdmit)} pkt, zła odpowiedź dodatkowo ${fmt(sc.wiemLepiej.answererWrongExtra)} pkt.`,
      "Odpowiadający może zrezygnować i oddać turę wyzywającemu.",
    ],
  },
  {
    title: "Brzytwa",
    items: [
      "Wymazuje jedną błędną odpowiedź z puli — raz na pytanie, tylko dla odpowiadającego.",
      sc.brzytwa.firstFree !== false
        ? "Pierwsze użycie w grze za darmo, kolejne kosztują połowę standardowej stawki za dobrą odpowiedź."
        : "Każde użycie kosztuje połowę standardowej stawki za dobrą odpowiedź.",
    ],
  },
  {
    title: "Koło fortuny",
    items: [
      `Gracze na zmianę zgadują hasło: spółgłoska z pola koła (wartość pola × liczba wystąpień), samogłoska za ${sc.wheel.vowelCost} pkt rundy, bankrut zeruje punkty rundy, darmowa samogłoska z koła.`,
      "Rundę wygrywa ten, kto pierwszy odgadnie hasło — punkty rundy dzieli się między graczy, a wygrany dostaje premię.",
      "Wygrany zostaje kolejnym wyznaczającym.",
    ],
  },
  {
    title: "Obstawianie",
    items: [
      "Po wybraniu odpowiadającego pozostali gracze typują, czy odpowie dobrze (TAK/NIE) — typy składa się w trakcie pytania.",
      "Po ocenie odpowiedzi mistrz gry przydziela punkty typom: trafiony typ +1 pkt, chybiony −1 pkt, brak typu 0 pkt.",
      "Obstawiający nie może postawić na samego siebie jako odpowiadającego.",
    ],
  },
  {
    title: "Bonusy końcowe",
    items: [
      `Kolarz: 1. miejsce w punktach rundy kół fortuny — ${fmt(sc.bonuses.cyclistFirst)} pkt, 2. miejsce — ${fmt(sc.bonuses.cyclistSecond)} pkt.`,
      `Błyskawica: najszybsza poprawna odpowiedź — ${fmt(sc.bonuses.lightning)} pkt.`,
      `Mistrz wieczoru: najdłuższa passa — ${fmt(sc.bonuses.mvp)} pkt.`,
      `Rekin: najwięcej pierwszych buzów — ${fmt(sc.bonuses.shark)} pkt (przy remisie dzielone).`,
      `Ryzykant: najwięcej wygranych w licytacjach, kołach i pojedynkach — ${fmt(sc.bonuses.risk)} pkt (przy remisie dzielone).`,
      `Seria pomyłek: najdłuższa seria pudłospustów — ${fmt(sc.bonuses.failstreak)} pkt (przy remisie dzielone).`,
    ],
  },
];

const GameRulesModal = ({ open, onClose, scoring }) => {
  const sc = scoring || getQuizScoring(null);
  return (
    <Modal open={open} onClose={onClose} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}>
      <Paper sx={{ width: "100%", maxWidth: "640px", maxHeight: "85vh", overflowY: "auto", background: "#0f172a", border: "1px solid rgba(46,204,113,0.3)", borderRadius: "20px", p: 3 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
          <Typography variant="h5" fontWeight="900">ZASADY GRY</Typography>
          <IconButton onClick={onClose} sx={{ color: "#fff" }}><CloseIcon /></IconButton>
        </Box>
        {buildSections(sc).map((section) => (
          <Box key={section.title} sx={{ mb: 2.5 }}>
            <Typography sx={{ fontWeight: 900, fontSize: "0.8rem", letterSpacing: "1px", color: "#4ade80", textTransform: "uppercase", mb: 0.8 }}>
              {section.title}
            </Typography>
            {section.items.map((item, i) => (
              <Typography key={i} variant="body2" sx={{ color: "rgba(255,255,255,0.75)", mb: 0.5, pl: 1.5, borderLeft: "2px solid rgba(255,255,255,0.12)" }}>
                {item}
              </Typography>
            ))}
          </Box>
        ))}
        <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.4)", display: "block", mt: 2, textAlign: "center" }}>
          Punktacja może być zmieniona w ustawieniach punktacji konkretnego quizu.
        </Typography>
      </Paper>
    </Modal>
  );
};

GameRulesModal.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  scoring: PropTypes.object,
};

GameRulesModal.defaultProps = { scoring: null };

export default GameRulesModal;
