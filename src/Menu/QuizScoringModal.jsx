import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Modal, Box, Typography, Paper, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { getQuizScoring } from "../utils/quizScoring";

const inputStyle = {
  width: "100%",
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: "10px",
  color: "#fff",
  padding: "8px 10px",
  fontWeight: 800,
  textAlign: "center",
};

const NumField = ({ label, value, onChange }) => (
  <label style={{ display: "flex", flexDirection: "column", gap: "4px", flex: "1 1 90px", minWidth: "90px" }}>
    <span style={{ fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.5px", color: "rgba(255,255,255,0.55)", textTransform: "uppercase" }}>{label}</span>
    <input
      type="number"
      step="0.5"
      value={value}
      onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      style={inputStyle}
    />
  </label>
);

NumField.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.number.isRequired,
  onChange: PropTypes.func.isRequired,
};

const Section = ({ title, children }) => (
  <Box sx={{ mt: 2.5 }}>
    <Typography sx={{ fontWeight: 900, fontSize: "0.72rem", letterSpacing: "1.5px", color: "#fbbf24", textTransform: "uppercase", mb: 1 }}>
      {title}
    </Typography>
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>{children}</Box>
  </Box>
);

Section.propTypes = { title: PropTypes.string.isRequired, children: PropTypes.node.isRequired };

const QuizScoringModal = ({ open, quiz, onClose, onSave }) => {
  const [scoring, setScoring] = useState(() => getQuizScoring(quiz));

  useEffect(() => {
    if (open) setScoring(getQuizScoring(quiz));
  }, [open, quiz]);

  const setPath = (path, value) => {
    setScoring((prev) => {
      const next = JSON.parse(JSON.stringify(prev));
      let node = next;
      for (let i = 0; i < path.length - 1; i++) node = node[path[i]];
      node[path[path.length - 1]] = value;
      return next;
    });
  };

  const f = (path) => ({
    value: path.reduce((node, key) => node?.[key], scoring) ?? 0,
    onChange: (v) => setPath(path, v),
  });

  const handleSave = () => {
    onSave({ ...quiz, scoring });
  };

  return (
    <Modal open={open} onClose={onClose} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}>
      <Paper sx={{ width: "100%", maxWidth: "860px", maxHeight: "88vh", overflowY: "auto", background: "#0f172a", border: "1px solid rgba(251,191,36,0.25)", borderRadius: "20px", p: 3 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
          <Box>
            <Typography variant="h5" fontWeight="900">USTAWIENIA PUNKTACJI</Typography>
            <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.5)" }}>{quiz?.name}</Typography>
          </Box>
          <IconButton onClick={onClose} sx={{ color: "#fff" }}><CloseIcon /></IconButton>
        </Box>
        <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.45)", display: "block", mb: 1 }}>
          Zmiany dotyczą punktów przyznawanych w tej grze. Zapisane wartości nadpisują domyślne zasady.
        </Typography>

        <Section title="Standardowe (też grafika, album)">
          <NumField label="Dobra odpowiedź" {...f(["standard", "correct"])} />
          <NumField label="Dobra — wyznacza siebie" {...f(["standard", "selfCorrect"])} />
          <NumField label="Zła odpowiedź" {...f(["standard", "wrong"])} />
          <NumField label="Zła — wyznacza siebie" {...f(["standard", "selfWrong"])} />
        </Section>

        <Section title="Pytanie z buzzerem">
          <NumField label="Dobra odpowiedź" {...f(["buzzer", "correct"])} />
          <NumField label="Zła odpowiedź" {...f(["buzzer", "wrong"])} />
        </Section>

        <Section title="Licytacja">
          <NumField label="Dobra odpowiedź" {...f(["auction", "correct"])} />
          <NumField label="Zła odpowiedź" {...f(["auction", "wrong"])} />
          <NumField label="Kara za pasywność" {...f(["auction", "passivePenalty"])} />
        </Section>

        <Section title="Czółko — punkty wg liczby pytań">
          {scoring.forehead.ladder.map((step, i) => (
            <NumField key={step.upTo} label={`Przy ${step.upTo} pytaniach lub mniej`} value={step.points} onChange={(v) => setPath(["forehead", "ladder", i, "points"], v)} />
          ))}
          <NumField label="Limit pytań" {...f(["forehead", "exhaustedAfter"])} />
          <NumField label="Brak odpowiedzi po limicie" {...f(["forehead", "exhaustedPoints"])} />
          <NumField label="Zła przed limitem" {...f(["forehead", "wrongPoints"])} />
          <NumField label="Min. pkt = zostaje wyznaczającym" {...f(["forehead", "chooserMinPoints"])} />
        </Section>

        <Section title="Kołowa / recytacja — punkty wg miejsc">
          {scoring.circle.places.map((pts, i) => (
            <NumField key={i} label={i === scoring.circle.places.length - 1 ? `${i + 1}. miejsce i niżej` : `${i + 1}. miejsce`} value={pts} onChange={(v) => setPath(["circle", "places", i], v)} />
          ))}
        </Section>

        <Section title="Brzytwa">
          <label style={{ display: "flex", alignItems: "center", gap: "8px", flex: "1 1 140px", fontSize: "0.72rem", fontWeight: 800, color: "rgba(255,255,255,0.7)" }}>
            <input type="checkbox" checked={scoring.brzytwa.firstFree !== false} onChange={(e) => setPath(["brzytwa", "firstFree"], e.target.checked)} />
            Pierwsze użycie za darmo
          </label>
          <NumField label="Dzielnik kosztu (2 = połowa stawki)" {...f(["brzytwa", "costDivisor"])} />
        </Section>

        <Section title="Koło fortuny">
          <NumField label="Koszt samogłoski" {...f(["wheel", "vowelCost"])} />
          <NumField label="Premia za odgadnięcie hasła" {...f(["wheel", "guessBonus"])} />
        </Section>

        <Section title="Wiem lepiej">
          <NumField label="Wyzywający — dobra" {...f(["wiemLepiej", "challengerCorrect"])} />
          <NumField label="Wyzywający — zła" {...f(["wiemLepiej", "challengerWrong"])} />
          <NumField label="Wyzywający — gdy odpowiadający trafił" {...f(["wiemLepiej", "challengerPenalty"])} />
          <NumField label="Odpowiadający — przyznał, że nie wie" {...f(["wiemLepiej", "answererAdmit"])} />
          <NumField label="Odpowiadający — dodatkowo za złą" {...f(["wiemLepiej", "answererWrongExtra"])} />
        </Section>

        <Section title="Bonusy końcowe gry">
          <NumField label="Kolarz — 1. miejsce" {...f(["bonuses", "cyclistFirst"])} />
          <NumField label="Kolarz — 2. miejsce" {...f(["bonuses", "cyclistSecond"])} />
          <NumField label="Błyskawica" {...f(["bonuses", "lightning"])} />
          <NumField label="Mistrz wieczoru" {...f(["bonuses", "mvp"])} />
          <NumField label="Rekin" {...f(["bonuses", "shark"])} />
          <NumField label="Ryzykant" {...f(["bonuses", "risk"])} />
          <NumField label="Seria pomyłek" {...f(["bonuses", "failstreak"])} />
        </Section>

        <Box sx={{ display: "flex", gap: 2, justifyContent: "flex-end", mt: 3 }}>
          <button onClick={onClose} className="editor-view__btn editor-view__btn--outline">ANULUJ</button>
          <button onClick={handleSave} className="editor-view__btn" style={{ background: "#fbbf24", color: "#000" }}>ZAPISZ PUNKTACJĘ</button>
        </Box>
      </Paper>
    </Modal>
  );
};

QuizScoringModal.propTypes = {
  open: PropTypes.bool.isRequired,
  quiz: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

QuizScoringModal.defaultProps = { quiz: null };

export default QuizScoringModal;
