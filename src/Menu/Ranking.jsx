import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import PropTypes from "prop-types";
import { AppContext } from "../contexts/AppContext";
import { Modal, Paper, Typography, Box } from "@mui/material";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { downloadCsv } from "../utils/quizStorage";
import { buildScoreReportRows, getScoreTimeline, buildPlayerStats, buildEndBonuses } from "../utils/gameHistory";
import { getQuizScoring } from "../utils/quizScoring";

const CHART_COLORS = ["#2ecc71", "#60a5fa", "#f59e0b", "#f472b6", "#a78bfa", "#22d3ee", "#fb7185", "#a3e635"];

const ScoreHistoryChart = ({ timeline }) => {
  const allValues = timeline.series.flatMap((series) => series.values).filter(Number.isFinite);
  if (timeline.series.length === 0 || allValues.length === 0) return null;

  const width = 720;
  const height = 250;
  const plot = { left: 44, right: 704, top: 20, bottom: 188 };
  const minimum = Math.min(0, ...allValues);
  const maximum = Math.max(0, ...allValues);
  const span = Math.max(1, maximum - minimum);
  const x = (index) => plot.left + (timeline.labels.length <= 1
    ? (plot.right - plot.left) / 2
    : index * (plot.right - plot.left) / (timeline.labels.length - 1));
  const y = (value) => plot.bottom - ((value - minimum) / span) * (plot.bottom - plot.top);
  const horizontalGuides = [0, 1, 2, 3].map((step) => minimum + (span * step) / 3);

  return (
    <section className="ranking-score-history" aria-label="Historia punktów">
      <h3>Historia punktów</h3>
      <div className="ranking-score-history__chart-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Wykres zmian punktów graczy">
          {horizontalGuides.map((value, index) => (
            <g key={`guide-${index}`}>
              <line x1={plot.left} y1={y(value)} x2={plot.right} y2={y(value)} />
              <text x={plot.left - 8} y={y(value) + 4} textAnchor="end">{Math.round(value)}</text>
            </g>
          ))}
          {timeline.series.map((series, seriesIndex) => {
            const color = CHART_COLORS[seriesIndex % CHART_COLORS.length];
            const points = series.values
              .map((value, index) => Number.isFinite(value) ? `${x(index)},${y(value)}` : null)
              .filter(Boolean)
              .join(" ");
            return (
              <g key={series.name}>
                {series.values.filter(Number.isFinite).length > 1 && <polyline points={points} fill="none" stroke={color} />}
                {series.values.map((value, index) => Number.isFinite(value) && (
                  <circle key={`${series.name}-${index}`} cx={x(index)} cy={y(value)} r="4" fill={color} />
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="ranking-score-history__legend">
        {timeline.series.map((series, index) => (
          <span key={series.name}>
            <i style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
            {series.name}
          </span>
        ))}
      </div>
      {timeline.changes.length === 0 && <p className="ranking-score-history__empty">Brak zmian punktów w tej rozgrywce.</p>}
    </section>
  );
};

const BONUS_CATALOG = [
  { key: "mvp", title: "MISTRZ WIECZORU", hint: "wymaga najmocniejszej passa trafień" },
  { key: "speed", title: "BŁYSKAWICA", hint: "wymaga poprawnego buzera" },
  { key: "buzzer", title: "REKIN", hint: "wymaga pierwszego buzera" },
  { key: "risk", title: "RYZYKANT", hint: "wymaga zwycięstwa w ryzykownej kategorii" },
  { key: "lossstreak", title: "SERIA POMYŁEK", hint: "nagroda za najdłuższą serię pudłospustów" },
  { key: "wheel", title: "KOLARZ", hint: "wymaga punktów z kół fortuny" },
];

const EndBonusesBlock = ({ bonuses, applied, onApply, showApply = true }) => {
  const earnedByKey = new Map(bonuses.map((bonus) => [bonus.key, bonus]));
  const rows = [
    ...BONUS_CATALOG.map((def) => earnedByKey.get(def.key) || { ...def, missed: true }),
    ...bonuses.filter((bonus) => !BONUS_CATALOG.some((def) => def.key === bonus.key)),
  ];
  return (
    <div>
      <Typography variant="subtitle2" sx={{ fontWeight: '900', color: '#eab308', textTransform: 'uppercase', letterSpacing: '1px', mb: 1, textAlign: 'center' }}>
        Bonusy końcowe
      </Typography>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
        {rows.map((bonus) => (
          <div key={bonus.key} style={{
            padding: '10px 14px',
            borderRadius: '12px',
            background: bonus.missed ? 'rgba(255,255,255,0.015)' : 'rgba(255,255,255,0.03)',
            border: `1px solid ${bonus.missed ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.08)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            opacity: bonus.missed ? 0.55 : 1
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: '800', color: bonus.missed ? 'rgba(255,255,255,0.5)' : '#fff', fontSize: '14px' }}>
                {bonus.title} {bonus.missed ? <span style={{ color: 'rgba(255,255,255,0.4)' }}>— nie spełniony</span> : <span style={{ color: '#eab308' }}>+{bonus.points}</span>}
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>
                {bonus.missed ? bonus.hint : `${bonus.description} — ${bonus.playerNames.join(', ')}`}
              </div>
            </div>
          </div>
        ))}
      </div>
      {showApply && (
      <button
        onClick={onApply}
        disabled={applied || bonuses.length === 0}
        style={{
          width: '100%',
          padding: '12px',
          borderRadius: '12px',
          background: applied || bonuses.length === 0 ? 'rgba(255,255,255,0.05)' : '#eab308',
          border: 'none',
          color: applied || bonuses.length === 0 ? 'rgba(255,255,255,0.4)' : '#000',
          fontWeight: '800',
          cursor: applied || bonuses.length === 0 ? 'not-allowed' : 'pointer',
          textTransform: 'uppercase',
          letterSpacing: '1px'
        }}
      >
        {applied ? 'BONUSY DOLICZONE' : 'DOLICZ BONUSY DO WYNIKU'}
      </button>
      )}
    </div>
  );
};

EndBonusesBlock.propTypes = {
  bonuses: PropTypes.arrayOf(PropTypes.object).isRequired,
  applied: PropTypes.bool.isRequired,
  onApply: PropTypes.func.isRequired,
  showApply: PropTypes.bool,
};

ScoreHistoryChart.propTypes = {
  timeline: PropTypes.shape({
    labels: PropTypes.arrayOf(PropTypes.string).isRequired,
    series: PropTypes.arrayOf(PropTypes.shape({
      name: PropTypes.string.isRequired,
      values: PropTypes.array,
    })).isRequired,
    changes: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
};

const Ranking = ({ open, onClose }) => {
  const navigate = useNavigate();
  const { gameSettings, quizLog, undoPointer, resetSavedGame, applyEndBonuses } = useContext(AppContext);

  const sortedPlayers = [...(gameSettings.players || [])].sort((a, b) => b.points - a.points);
  const scoreTimeline = getScoreTimeline(quizLog, undoPointer, gameSettings.players || []);
  const playerStats = buildPlayerStats(quizLog, undoPointer, gameSettings.players || [], gameSettings.quiz);
  const statsByName = new Map(playerStats.map((stats) => [stats.name, stats]));
  const endBonuses = buildEndBonuses(playerStats, gameSettings.players || [], getQuizScoring(gameSettings.quiz).bonuses);
  const wheelHasActivity = (gameSettings.players || []).some((player) => (Number(player.wheelPoints) || 0) > 0 || (Number(player.wheelWins) || 0) > 0);
  const wheelStandings = wheelHasActivity
    ? [...(gameSettings.players || [])]
      .sort((a, b) =>
        (Number(b.wheelPoints) || 0) - (Number(a.wheelPoints) || 0)
        || (Number(b.wheelWins) || 0) - (Number(a.wheelWins) || 0)
        || a.name.localeCompare(b.name, "pl")
      )
    : [];
  const mvpStats = [...playerStats].sort((a, b) =>
    (b.longestStreak - a.longestStreak) || (b.pointsGained - a.pointsGained) || (b.positiveChanges - a.positiveChanges)
  )[0];
  const showMvp = mvpStats && mvpStats.longestStreak > 0;
  const bonusesApplied = Boolean(gameSettings.endBonusesApplied);
  const [summaryMode, setSummaryMode] = useState(false);

  const handleDownloadResults = () => {
    downloadCsv(
      buildScoreReportRows(sortedPlayers, scoreTimeline),
      `wyniki-${gameSettings.quiz?.name || "quiz"}.csv`
    );
  };

  const handleExit = () => {
    if (summaryMode) {
      if (window.confirm("Czy na pewno chcesz zakończyć grę? Wszystkie postępy zostaną usunięte.")) {
        resetSavedGame();
        navigate("/");
      }
      return;
    }
    setSummaryMode(true);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      slotProps={{
        backdrop: {
          style: { 
            backgroundColor: 'rgba(15, 23, 42, 0.5)', 
            backdropFilter: 'blur(8px)' 
          }
        }
      }}
    >
      <Paper className={`ranking-panel game-panel${summaryMode ? " ranking-panel--wide" : ""}`} sx={{ 
        width: summaryMode ? '960px' : '450px', 
        maxWidth: '94vw',
        maxHeight: '90vh',
        overflowY: 'auto',
        background: 'rgba(30, 41, 59, 0.95) !important', 
        borderRadius: '24px', 
        padding: '40px',
        border: '1px solid rgba(255,255,255,0.1)',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.8)',
        outline: 'none'
      }}>
        <Box sx={{ textAlign: 'center', marginBottom: '40px' }}>
          <EmojiEventsIcon sx={{ fontSize: '80px', color: '#eab308', marginBottom: '16px' }} />
          <Typography variant="h4" sx={{ fontWeight: '800', color: '#fff' }}>Ranking</Typography>
          <Typography sx={{ color: 'rgba(255,255,255,0.4)', fontWeight: '600' }}>{gameSettings.quiz?.name || 'Koniec gry'}</Typography>
        </Box>

        {summaryMode ? (
          <>
            <div style={{ fontSize: '11px', fontWeight: '900', letterSpacing: '2px', color: '#eab308', textTransform: 'uppercase', textAlign: 'center', marginBottom: '16px' }}>
              Podsumowanie gry
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: '12px', marginBottom: '24px' }}>
              {sortedPlayers.map((player, index) => {
                const stats = statsByName.get(player.name);
                const items = [];
                if (stats) {
                  items.push(["Punkty z pytań", stats.pointsGained > 0 ? `+${stats.pointsGained}` : stats.pointsGained]);
                  items.push(["Trafienia", stats.positiveChanges]);
                  items.push(["Pudła", stats.negativeChanges]);
                  items.push(["Najdłuższa passa", stats.longestStreak]);
                  items.push(["Seria pudłospustów", stats.longestLossStreak]);
                  items.push(["Buzer (pierwszych)", `${stats.buzzCount} (${stats.firstBuzzers})`]);
                  items.push(["Najszybszy poprawny buzz", stats.fastestResponseMs !== null ? `${(stats.fastestResponseMs / 1000).toFixed(1)}s` : "—"]);
                  items.push(["Ryzykowne zwycięstwa", stats.riskWins]);
                }
                const wheelPoints = Number(player.wheelPoints) || 0;
                const wheelWins = Number(player.wheelWins) || 0;
                items.push(["Punkty z kół", `${wheelPoints} pkt`]);
                items.push(["Wygrane koła", wheelWins]);
                return (
                  <div key={player.name} style={{
                    padding: '14px 18px',
                    borderRadius: '14px',
                    background: index === 0 ? 'rgba(234, 179, 8, 0.12)' : 'rgba(255,255,255,0.03)',
                    border: index === 0 ? '1px solid rgba(234, 179, 8, 0.3)' : '1px solid rgba(255,255,255,0.07)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: items.length ? '10px' : 0 }}>
                      <span style={{ fontWeight: '800', color: '#fff', fontSize: '16px' }}>
                        {index + 1}. {player.name}
                      </span>
                      <span style={{ fontWeight: '900', fontSize: '18px', color: index === 0 ? '#eab308' : '#2ecc71' }}>
                        {player.points} pkt
                      </span>
                    </div>
                    {items.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {items.map(([label, value]) => (
                          <span key={label} style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: 'rgba(255,255,255,0.06)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            fontSize: '11px',
                            fontWeight: '700',
                            color: 'rgba(255,255,255,0.75)'
                          }}>
                            {label}: <span style={{ color: '#fff' }}>{value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ marginBottom: '24px' }}>
              <EndBonusesBlock bonuses={endBonuses} applied={bonusesApplied} onApply={() => applyEndBonuses(endBonuses)} />
            </div>

            <button
              onClick={handleDownloadResults}
              disabled={sortedPlayers.length === 0}
              style={{ width: '100%', marginBottom: '12px', padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', fontWeight: '700', cursor: sortedPlayers.length ? 'pointer' : 'not-allowed', opacity: sortedPlayers.length ? 1 : 0.45, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}
            >
              <FileDownloadIcon fontSize="small" /> POBIERZ WYNIKI CSV
            </button>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => setSummaryMode(false)}
                style={{ flex: 1, padding: '16px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: 'none', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
              >
                WRÓĆ DO RANKINGU
              </button>
              <button
                onClick={handleExit}
                style={{ flex: 1, padding: '16px', borderRadius: '12px', background: '#ef4444', border: 'none', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
              >
                ZAKOŃCZ I WYCZYŚĆ
              </button>
            </div>
          </>
        ) : (
          <>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '40px' }}>
          {sortedPlayers.length === 0 ? (
            <Typography sx={{ color: 'rgba(255,255,255,0.4)', textAlign: 'center' }}>Brak graczy</Typography>
          ) : (
            sortedPlayers.map((player, index) => (
              <div 
                key={index}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '16px 20px',
                  background: index === 0 ? 'rgba(234, 179, 8, 0.15)' : 'rgba(255,255,255,0.02)',
                  borderRadius: '16px',
                  border: index === 0 ? '1px solid rgba(234, 179, 8, 0.3)' : '1px solid rgba(255,255,255,0.05)'
                }}
              >
                <div style={{ 
                  width: '32px', 
                  height: '32px', 
                  borderRadius: '50%', 
                  background: index === 0 ? '#eab308' : 'rgba(255,255,255,0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: '16px',
                  fontWeight: '800',
                  color: index === 0 ? '#000' : '#fff',
                  fontSize: '14px'
                }}>
                  {index + 1}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: '700', fontSize: '18px', color: '#fff' }}>{player.name}</div>
                  {(() => {
                    const stats = statsByName.get(player.name);
                    if (!stats || (stats.positiveChanges === 0 && stats.firstBuzzers === 0)) return null;
                    const parts = [];
                    if (stats.pointsGained > 0) parts.push(`+${stats.pointsGained} z pytań`);
                    if (stats.longestStreak > 1) parts.push(`passa ${stats.longestStreak}`);
                    if (stats.buzzCount > 0) parts.push(`buzzerów ${stats.buzzCount} (pierwszych ${stats.firstBuzzers})`);
                    if (stats.fastestResponseMs !== null) parts.push(`najszybszy poprawny ${(stats.fastestResponseMs / 1000).toFixed(1)}s`);
                    return parts.length ? (
                      <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)', fontWeight: 600, marginTop: '2px' }}>{parts.join(' • ')}</div>
                    ) : null;
                  })()}
                </div>
                <div style={{ fontWeight: '800', fontSize: '20px', color: index === 0 ? '#eab308' : '#2ecc71' }}>{player.points} pkt</div>
              </div>
            ))
          )}
        </div>

        {showMvp && (
          <div style={{
            marginBottom: '24px',
            padding: '14px 18px',
            borderRadius: '14px',
            background: 'linear-gradient(135deg, rgba(234,179,8,0.16), rgba(168,85,247,0.12))',
            border: '1px solid rgba(234,179,8,0.35)',
            textAlign: 'center'
          }}>
            <div style={{ fontSize: '11px', fontWeight: '900', letterSpacing: '2px', color: '#eab308', textTransform: 'uppercase' }}>Mistrz Wieczoru</div>
            <div style={{ fontWeight: '900', fontSize: '20px', color: '#fff' }}>{mvpStats.name}</div>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>
              Najdłuższa passa: {mvpStats.longestStreak} trafień z rzędu
            </div>
          </div>
        )}

        {wheelStandings.length > 0 && (
          <div style={{
            marginBottom: '24px',
            padding: '14px 18px',
            borderRadius: '14px',
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.3)'
          }}>
            <div style={{ fontSize: '11px', fontWeight: '900', letterSpacing: '2px', color: '#38bdf8', textTransform: 'uppercase', marginBottom: '8px' }}>
              Klasyfikacja koła fortuny
            </div>
            {wheelStandings.map((player, index) => (
              <div key={player.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', fontSize: '13px' }}>
                <span style={{ fontWeight: index === 0 ? '900' : '700', color: index === 0 ? '#fff' : 'rgba(255,255,255,0.75)' }}>
                  {index + 1}. {player.name}
                </span>
                <span style={{ color: 'rgba(255,255,255,0.55)', fontWeight: 600 }}>
                  {player.wheelPoints || 0} pkt z kół{(player.wheelWins || 0) > 0 ? ` • ${player.wheelWins} wygranych` : ''}
                </span>
              </div>
            ))}
          </div>
        )}

        <ScoreHistoryChart timeline={scoreTimeline} />

        <div style={{ marginTop: '24px', marginBottom: '8px' }}>
          <EndBonusesBlock bonuses={endBonuses} applied={bonusesApplied} onApply={() => applyEndBonuses(endBonuses)} showApply={false} />
        </div>

        <button
          onClick={handleDownloadResults}
          disabled={sortedPlayers.length === 0}
          style={{ width: '100%', marginBottom: '12px', padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', fontWeight: '700', cursor: sortedPlayers.length ? 'pointer' : 'not-allowed', opacity: sortedPlayers.length ? 1 : 0.45, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}
        >
          <FileDownloadIcon fontSize="small" /> POBIERZ WYNIKI CSV
        </button>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button 
            onClick={onClose}
            style={{ flex: 1, padding: '16px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: 'none', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
          >
            WRÓĆ DO GRY
          </button>
          <button 
            onClick={handleExit}
            style={{ flex: 1, padding: '16px', borderRadius: '12px', background: '#f97316', border: 'none', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
          >
            PODSUMOWANIE GRY
          </button>
        </div>
          </>
        )}
      </Paper>
    </Modal>
  );
};

Ranking.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default Ranking;
