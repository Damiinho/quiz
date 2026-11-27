import PropTypes from "prop-types";
import { Modal, Box, Typography, Paper, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";

const SECTIONS = [
  {
    title: "Zasady ogólne",
    items: [
      "Wyznaczający jest ustanawiany przez poprawną odpowiedź na pytanie — nie ma go przed pierwszą kategorią.",
      "Wyznaczający wybiera kategorię i odpowiadającego do kolejnego pytania (może wyznaczyć samego siebie).",
      "Punkty przydzielane są zgodnie z punktacją danego typu kategorii.",
    ],
  },
  {
    title: "Pytania standardowe (też grafika, album, odpowiedź otwarta)",
    items: [
      "Dobra odpowiedź: 1 pkt",
      "Dobra odpowiedź, gdy wyznaczający wyznaczył samego siebie: 2 pkt",
      "Zła odpowiedź: 0 pkt",
      "Zła odpowiedź, gdy wyznaczający wyznaczył samego siebie: −1 pkt",
      "W odpowiedzi otwartej host ocenia odpowiedzi ręcznie.",
    ],
  },
  {
    title: "Pytanie z buzzerem",
    items: [
      "Odpowiada ten, kto pierwszy wciśnie ZGŁOŚ SIĘ — nikt nie jest wyznaczany.",
      "Dobra odpowiedź: 1 pkt · Zła odpowiedź: −1 pkt",
    ],
  },
  {
    title: "Licytacja",
    items: [
      "W licytacji biorą udział wszyscy gracze — oferty składa się na żywo, zawsze wyższe niż obecna.",
      "Wygrany licytacji zostaje odpowiadającym i zobowiązuje się wymienić co najmniej tyle elementów kategorii, ile wylicytował.",
      "Dobra odpowiedź: 2 pkt · Zła odpowiedź: −2 pkt",
      "Kara za pasywność: −1 pkt (decyzja mistrza gry dla gracza bez aktywnej oferty).",
    ],
  },
  {
    title: "Czółko",
    items: [
      "Odpowiadający odgaduje ukryte hasło, zadając pytania typu prawda/fałsz. Pozostali gracze i mistrz gry odpowiadają na nie.",
      "Punkty zależą od liczby zadanych pytań: do 6 pytań — 3 pkt, 7 — 2 pkt, 8 — 1 pkt, 9 — 0 pkt, 10 — −1 pkt.",
      "Brak dobrej odpowiedzi po 10 pytaniach: −2 pkt.",
      "Wyznaczającym zostaje gracz, jeśli za rundę uzyska ≥ 0 pkt.",
    ],
  },
  {
    title: "Recytacja / kołowa",
    items: [
      "Gracze po kolei (jak siedzą) recytują po jednym słowie utworu lub wymieniają słowa ze zbioru wskazanego w pytaniu.",
      "Grę rozpoczyna gracz wskazany przez wyznaczającego (przy braku wyznaczającego — wybór lub losowanie u hosta).",
      "Kto nie potrafi odpowiedzieć — odpada. Miejsca wg kolejności odpadania: 1. — 2 pkt, 2. — 1 pkt, 3. — 0 pkt, 4. — −1 pkt, 5. i niżej — −2 pkt.",
    ],
  },
  {
    title: "Pojedynek",
    items: [
      "Wyznaczający wybiera dwóch zawodników (może siebie). Gdy brak wyznaczającego — wybiera mistrz gry lub losowanie.",
      "Mistrz gry ocenia wynik: wygrany dostaje +X pkt, pokonany −X pkt, remis daje obu maksymalne punkty kategorii.",
      "Zwycięzca zostaje kolejnym wyznaczającym.",
    ],
  },
  {
    title: "Wiem lepiej",
    items: [
      "Raz na grę, nie w pytaniach z buzzerem i kategoriach niestandardowych — tylko jeden gracz na pytanie.",
      "Wyzywający: dobra odpowiedź 2 pkt, zła −2 pkt; gdy wyzywany odpowie dobrze — wyzywający −2 pkt.",
      "Odpowiadający (poza punktacją pytania): dobra odpowiedź 0 pkt, przyznanie że nie wie 0 pkt, zła −1 pkt.",
      "Odpowiadający może zrezygnować i oddać turę wyzywającemu bez dodatkowej kary.",
    ],
  },
  {
    title: "Brzytwa",
    items: [
      "Wymazuje jedną błędną odpowiedź z puli — tylko w rundzie, raz na pytanie.",
      "Pierwsze użycie w grze za darmo, kolejne kosztują połowę standardowej stawki za dobrą odpowiedź.",
    ],
  },
  {
    title: "Koło fortuny",
    items: [
      "Gracze na zmianę zgadują hasło: spółgłoska z pola koła (punkty × liczba wystąpień), samogłoska za 5 pkt rundy, bankrut zeruje punkty rundy, darmowa samogłoska z koła.",
      "Rundę wygrywa ten, kto pierwszy odgadnie hasło — punkty rundy dzieli się między graczy, a wygrany dostaje premię.",
      "Wygrany zostaje kolejnym wyznaczającym.",
    ],
  },
  {
    title: "Bonusy końcowe",
    items: [
      "Kolarz: 1. miejsce w punktach rundy kół fortuny — 3 pkt, 2. miejsce — 1 pkt.",
      "Błyskawica: najszybsza poprawna odpowiedz — 2 pkt.",
      "Mistrz wieczoru: najdłuższa passa — 3 pkt.",
      "Rekin: najwięcej pierwszych buzów — 2 pkt (przy remisie dzielone).",
      "Ryzykant: najwięcej wygranych w licytacjach, kołach i pojedynkach — 2 pkt (przy remisie dzielone).",
      "Seria pomyłek: najdłuższa seria pudłospustów — 1 pkt (przy remisie dzielone).",
    ],
  },
];

const GameRulesModal = ({ open, onClose }) => (
  <Modal open={open} onClose={onClose} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}>
    <Paper sx={{ width: "100%", maxWidth: "640px", maxHeight: "85vh", overflowY: "auto", background: "#0f172a", border: "1px solid rgba(46,204,113,0.3)", borderRadius: "20px", p: 3 }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
        <Typography variant="h5" fontWeight="900">ZASADY GRY</Typography>
        <IconButton onClick={onClose} sx={{ color: "#fff" }}><CloseIcon /></IconButton>
      </Box>
      {SECTIONS.map((section) => (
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
        Punkty mogą być zmienione w ustawieniach punktacji konkretnego quizu.
      </Typography>
    </Paper>
  </Modal>
);

GameRulesModal.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default GameRulesModal;
