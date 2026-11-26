import CampaignIcon from "@mui/icons-material/Campaign";
import PhotoSizeSelectActualIcon from "@mui/icons-material/PhotoSizeSelectActual";
import PhotoLibraryIcon from "@mui/icons-material/PhotoLibrary";
import GavelIcon from "@mui/icons-material/Gavel";
import PeopleIcon from "@mui/icons-material/People";
import BoltIcon from "@mui/icons-material/Bolt";
import DonutLargeIcon from "@mui/icons-material/DonutLarge";
import AutorenewIcon from "@mui/icons-material/Autorenew";
import DriveFileRenameOutlineIcon from "@mui/icons-material/DriveFileRenameOutline";
import FaceIcon from "@mui/icons-material/Face";
import AudiotrackIcon from "@mui/icons-material/Audiotrack";

// Ikony typu kategorii - główna ikona według typu, a następnie ikony
// dodatkowe: Audiotrack gdy kategoria ma ścieżkę dźwiękową i Bolt gdy
// jej pytania używają buzzera (tryb quizu albo flaga kategorii/pytania).
// Działa zarówno na pełnych obiektach kategorii (host/edytor, z listą
// pytań), jak i na skróconych metadanych synchronizowanych do graczy
// (hasVariants/hasSound/usesBuzzer).
export const getCategoryTypeIcons = (category, quizBuzzerMode) => {
  const type = category?.type || "standard";
  const allQuestions = Array.isArray(category?.list) ? category.list.filter((q) => q) : [];
  const unused = allQuestions.filter((q) => !q.done);
  const pool = unused.length > 0 ? unused : allQuestions;

  const hasVariants = category?.hasVariants === true
    || pool.some((q) => Array.isArray(q?.answers) && q.answers.length > 0);
  const hasSound = category?.hasSound === true
    || Boolean(category?.sound)
    || pool.some((q) => typeof q?.sound === "string" && q.sound.trim().length > 0);
  const usesBuzzer = quizBuzzerMode === true
    || category?.usesBuzzer === true
    || (category?.buzzerMode != null && category.buzzerMode !== "none")
    || pool.some((q) => q?.buzzerMode && q.buzzerMode !== "none");

  let mainIcon;
  switch (type) {
    case "illustrated": mainIcon = PhotoSizeSelectActualIcon; break;
    case "album": mainIcon = PhotoLibraryIcon; break;
    case "auction": mainIcon = GavelIcon; break;
    case "duel": mainIcon = PeopleIcon; break;
    case "wheel": mainIcon = DonutLargeIcon; break;
    case "circle": mainIcon = AutorenewIcon; break;
    case "openAnswer": mainIcon = DriveFileRenameOutlineIcon; break;
    case "forehead": mainIcon = FaceIcon; break;
    default:
      // Standard z wariantami A-D nie dostaje ikony typu; standard bez
      // wariantów - Campaign.
      mainIcon = hasVariants ? null : CampaignIcon;
  }

  const icons = mainIcon ? [mainIcon] : [];
  if (hasSound) icons.push(AudiotrackIcon);
  if (usesBuzzer) icons.push(BoltIcon);
  return icons;
};
