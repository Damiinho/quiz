import { useContext, useMemo, useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import PropTypes from "prop-types";
import { IconButton, Modal, Box, Typography } from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import SaveIcon from "@mui/icons-material/Save";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import VisibilityIcon from "@mui/icons-material/Visibility";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import FileUploadIcon from "@mui/icons-material/FileUpload";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import FormatColorResetIcon from "@mui/icons-material/FormatColorReset";
import { AppContext } from "../contexts/AppContext";
import { downloadJson, loadQuizDraft, makeSerializableQuiz, readQuizFile, removeQuizDraft, saveQuizDraft } from "../utils/quizStorage";
import Question from "./Game/Question";
import { createId, createFreshCategoryIdentity, ensureCategoryIdentity } from "../utils/quizIdentity";
import { validateQuiz } from "../utils/quizValidation";

const resolveAssetPath = (value) => {
  const v = String(value || "").trim();
  if (!v) return "";
  if (v.startsWith("http") || v.startsWith("data:") || v.startsWith("/")) return v;
  return `/${v}`;
};

// Podgląd obrazka w edytorze - działa dla ścieżek lokalnych i linków URL.
const ImageUrlPreview = ({ value }) => {
  const src = resolveAssetPath(value);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (!src) return null;
  return (
    <div style={{ marginTop: 8 }}>
      {broken ? (
        <Typography sx={{ fontSize: "0.8rem", color: "#f87171", fontWeight: 700 }}>
          Obrazek niedostępny pod tym adresem.
        </Typography>
      ) : (
        <img
          src={src}
          alt="Podgląd obrazka"
          onError={() => setBroken(true)}
          style={{ maxWidth: "100%", maxHeight: "160px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.2)", objectFit: "contain", background: "#000" }}
        />
      )}
    </div>
  );
};
ImageUrlPreview.propTypes = { value: PropTypes.string };

const categoryTypes = [
  { value: "standard", label: "Standard" },
  { value: "illustrated", label: "Obrazek" },
  { value: "forehead", label: "Czółko" },
  { value: "auction", label: "Licytacja" },
  { value: "duel", label: "Pojedynek" },
  { value: "album", label: "Album" },
  { value: "openAnswer", label: "Napisz odpowiedź" },
  { value: "wheel", label: "Koło fortuny" },
  { value: "circle", label: "Kołowa" },
];

const emptyQuestionForm = {
  question: "",
  context: "",
  answerMode: "choices",
  answers: ["", "", "", ""],
  correctAnswerIndex: 0,
  correctAnswer: "",
  correctAnswerImage: "",
  inputMethod: "typing",
  image: "",
  sound: "",
  images: "",
  timerSeconds: 30,
  hiddenQuestion: "",
  betting: false,
  wheelSegments: [
    { kind: "points", value: "1", weight: 20 },
    { kind: "points", value: "2", weight: 20 },
    { kind: "points", value: "5", weight: 15 },
    { kind: "points", value: "10", weight: 10 },
    { kind: "points", value: "0", weight: 20 },
    { kind: "bankrupt", value: "bankrupt", weight: 5 },
    { kind: "freeVowel", value: "freeVowel", weight: 10 },
  ],
  vowelCost: 2,
  wheelHint: "",
  wheelCategory: "",
};

const getFilledAnswers = (answers = []) => answers.filter(answer => answer.trim());

const getWheelSegmentKind = (value) => {
  const normalized = String(value ?? "").trim();
  if (normalized === "bankrupt") return "bankrupt";
  if (normalized === "freeVowel") return "freeVowel";
  return "points";
};

const getWheelSegmentForm = (segments = []) => segments.map((segment) => {
  const value = segment && typeof segment === "object" ? segment.value : segment;
  const weight = segment && typeof segment === "object" ? segment.weight : 1;
  const kind = segment && typeof segment === "object" && segment.kind ? segment.kind : getWheelSegmentKind(value);
  return { kind, value: String(value ?? ""), weight: Number(weight) || 1 };
});

const moveArrayItem = (items, fromIndex, toIndex) => {
  if (!Array.isArray(items) || fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }

  const updatedItems = [...items];
  const [movedItem] = updatedItems.splice(fromIndex, 1);
  updatedItems.splice(toIndex, 0, movedItem);
  return updatedItems;
};

const cloneQuestion = (question) => {
  if (!question) return null;
  return JSON.parse(JSON.stringify(question));
};

const stringToHslColor = (str, s = 70, l = 60) => {
  let hash = 0;
  if (!str) return "hsl(0, 0%, 50%)";
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  return `hsl(${h}, ${s}%, ${l}%)`;
};

const QuizEditor = ({ initialQuiz, editingIndex, title }) => {
  const navigate = useNavigate();
  const { addCustomQuiz, updateCustomQuiz, setEditingQuiz, quizList } = useContext(AppContext);
  const draftSourceId = initialQuiz?.id || "new";
  const [recoveredDraft] = useState(() => loadQuizDraft(draftSourceId));
  const [draftStatus, setDraftStatus] = useState(recoveredDraft ? "recovered" : "idle");
  const [activeStep, setActiveStep] = useState(recoveredDraft?.activeStep || 0);
  const [quizId] = useState(() => recoveredDraft?.quizId || initialQuiz?.id || createId("quiz"));
  const [quizName, setQuizName] = useState(recoveredDraft?.quizName || initialQuiz?.name || "Nowy quiz");
  const [quizDescription, setQuizDescription] = useState(recoveredDraft?.quizDescription || initialQuiz?.description || "");
  const [validationIssues, setValidationIssues] = useState([]);
  const [randomizeQuestions, setRandomizeQuestions] = useState(recoveredDraft?.randomizeQuestions ?? initialQuiz?.randomizeQuestions ?? false);
  const [pointsPerQuestion, setPointsPerQuestion] = useState(recoveredDraft?.pointsPerQuestion ?? initialQuiz?.pointsPerQuestion ?? 10);
  const [brzytwaEnabled, setBrzytwaEnabled] = useState(recoveredDraft?.brzytwaEnabled ?? initialQuiz?.brzytwaEnabled ?? true);
  const [answererMode, setAnswererMode] = useState(recoveredDraft?.answererMode ?? initialQuiz?.answererMode ?? "pick");
  const [categories, setCategories] = useState(
    () => (recoveredDraft?.categories || initialQuiz?.categories || []).map((category, index) => ensureCategoryIdentity({ type: "standard", ...category }, index, initialQuiz?.id || quizId))
  );
  const [categoryForm, setCategoryForm] = useState(() => recoveredDraft?.categoryForm || ({
    name: "",
    type: "standard",
    accent: "",
    buzzerMode: "none",
  }));
  const [editingCategoryIndex, setEditingCategoryIndex] = useState(recoveredDraft?.editingCategoryIndex ?? null);
  const [selectedCategoryIndex, setSelectedCategoryIndex] = useState(recoveredDraft?.selectedCategoryIndex || 0);
  const [questionForm, setQuestionForm] = useState(recoveredDraft?.questionForm || emptyQuestionForm);
  const [editingQuestionIndex, setEditingQuestionIndex] = useState(recoveredDraft?.editingQuestionIndex ?? null);
  const [quizImage, setQuizImage] = useState(recoveredDraft?.quizImage ?? initialQuiz?.image ?? null);
  const [selectedLibraryCategory, setSelectedLibraryCategory] = useState("");
  const [isLivePreviewOpen, setIsLivePreviewOpen] = useState(false);
  
  const fileInputRef = useRef(null);
  const categoryImportInputRef = useRef(null);
  const questionFormRef = useRef(null);
  const steps = ["1. Informacje", "2. Kategorie", "3. Pytania", "4. Podgląd"];

  const selectedCategory = categories[selectedCategoryIndex];
  const selectedType = selectedCategory?.type || "standard";
  const libraryCategories = useMemo(() =>
    quizList.flatMap((quiz) =>
      (quiz.categories || []).map((category, index) => ({
        ...category,
        quizName: quiz.name,
        sourceCategoryIndex: index,
        sourceKey: `${quiz.id || quiz.name}::${category.id || category.name}`,
      }))
    ),
    [quizList]
  );

  const handleDeleteCategory = (index) => {
    setCategories(prev => {
        const newList = prev.filter((_, idx) => idx !== index);
        if (selectedCategoryIndex >= newList.length) {
            setSelectedCategoryIndex(Math.max(0, newList.length - 1));
        }
        return newList;
    });
  };

  const handleMoveCategory = (index, direction) => {
    if (index < 0 || index >= categories.length) return;

    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= categories.length) return;

    setCategories(prev => moveArrayItem(prev, index, targetIndex));
    setSelectedCategoryIndex((current) => {
      if (current === index) return targetIndex;
      if (current === targetIndex) return index;
      return current;
    });
  };

  const handleMoveQuestion = (questionIndex, direction) => {
    if (!selectedCategory || questionIndex < 0 || questionIndex >= (selectedCategory.list || []).length) return;

    const targetIndex = questionIndex + direction;
    if (targetIndex < 0 || targetIndex >= (selectedCategory.list || []).length) return;

    setCategories(prev => prev.map((category, categoryIndex) => {
      if (categoryIndex !== selectedCategoryIndex) return category;
      const moved = moveArrayItem(category.list || [], questionIndex, targetIndex)
        .map((q, i) => ({ ...q, no: i + 1 }));
      return { ...category, list: moved };
    }));
  };

  const handleDuplicateQuestion = (questionIndex) => {
    if (!selectedCategory || questionIndex < 0 || questionIndex >= (selectedCategory.list || []).length) return;

    const sourceQuestion = selectedCategory.list[questionIndex];
    const duplicatedQuestion = cloneQuestion(sourceQuestion);
    const lastNo = selectedCategory.list.reduce((max, question) => Math.max(max, Number(question.no) || 0), 0);

    if (duplicatedQuestion) {
      duplicatedQuestion.id = createId("question");
      duplicatedQuestion.no = lastNo + 1;
      duplicatedQuestion.question = duplicatedQuestion.question || "";
    }

    setCategories(prev => prev.map((category, categoryIndex) => {
      if (categoryIndex !== selectedCategoryIndex) return category;
      const nextList = [...(category.list || [])];
      nextList.splice(questionIndex + 1, 0, duplicatedQuestion);
      return { ...category, list: nextList };
    }));
  };

  const handleExportCategory = () => {
    if (!selectedCategory) return;
    downloadJson({ ...selectedCategory, list: selectedCategory.list || [] }, `${selectedCategory.name}.json`);
  };

  const handleImportCategory = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const data = await readQuizFile(file);
      const importedCategory = Array.isArray(data?.categories) ? data.categories[0] : data;

      if (!importedCategory || !Array.isArray(importedCategory.list) || !importedCategory.name) {
        throw new Error("Nieprawidłowy plik kategorii.");
      }

      const normalizedCategory = createFreshCategoryIdentity({
        ...importedCategory,
        type: importedCategory.type || "standard",
        list: (importedCategory.list || []).map((question, index) => ({ ...question, no: question.no ?? index + 1 }))
      });

      setCategories(prev => {
        const nextCategories = [...prev];
        const insertIndex = Math.max(0, (selectedCategoryIndex ?? nextCategories.length - 1) + 1);
        nextCategories.splice(insertIndex, 0, normalizedCategory);
        return nextCategories;
      });
      setSelectedCategoryIndex((prev) => (prev == null ? 0 : prev + 1));
      alert(`Zaimportowano kategorię: ${normalizedCategory.name}`);
    } catch (error) {
      alert(error.message || "Błąd importu kategorii.");
    } finally {
      event.target.value = "";
    }
  };

  const handleImportCategoryFromLibrary = () => {
    if (!selectedLibraryCategory) return;

    const categoryToImport = libraryCategories.find((category) => category.sourceKey === selectedLibraryCategory);
    if (!categoryToImport) return;

    const normalizedCategory = createFreshCategoryIdentity({
      ...categoryToImport,
      name: categoryToImport.name,
      type: categoryToImport.type || "standard",
      list: (categoryToImport.list || []).map((question, index) => ({ ...question, no: question.no ?? index + 1 }))
    });

    setCategories(prev => {
      const nextCategories = [...prev];
      const insertIndex = Math.max(0, (selectedCategoryIndex ?? nextCategories.length - 1) + 1);
      nextCategories.splice(insertIndex, 0, normalizedCategory);
      return nextCategories;
    });
    setSelectedCategoryIndex((prev) => (prev == null ? 0 : prev + 1));
    setSelectedLibraryCategory("");
    alert(`Wczytano kategorię: ${normalizedCategory.name}`);
  };

  const previewQuestion = useMemo(() => {
    const q = { ...questionForm, no: 99, done: false };
    if (selectedType === "album") {
      const riddleImgs = typeof questionForm.images === 'string' 
        ? questionForm.images.split('\n').map(s => s.trim()).filter(Boolean) 
        : [];
      const ansImg = questionForm.correctAnswerImage?.trim();
      q.images = ansImg ? [...riddleImgs, ansImg] : riddleImgs;
      q.correctAnswerImage = ansImg || (riddleImgs.length > 1 ? riddleImgs[riddleImgs.length - 1] : "");
    }
    if (questionForm.answerMode === "choices" && (selectedType === "standard" || selectedType === "illustrated")) {
      const filledAnswers = getFilledAnswers(questionForm.answers);
      q.answers = filledAnswers;
      q.correctAnswer = [questionForm.answers[questionForm.correctAnswerIndex] || filledAnswers[0] || ""];
    } else {
      delete q.answers;
      q.correctAnswer = [questionForm.correctAnswer];
    }
    return q;
  }, [questionForm, selectedType]);

  const draftQuiz = useMemo(() => ({
    ...makeSerializableQuiz({ id: quizId, name: quizName.trim(), description: quizDescription.trim(), categories }),
    image: quizImage,
    randomizeQuestions,
    pointsPerQuestion: Number(pointsPerQuestion) || 10,
    brzytwaEnabled,
    answererMode
  }), [categories, quizId, quizName, quizDescription, quizImage, randomizeQuestions, pointsPerQuestion, brzytwaEnabled, answererMode]);

  useEffect(() => {
    setDraftStatus(recoveredDraft ? "recovered" : "saving");
    const timeoutId = window.setTimeout(() => {
      const saved = saveQuizDraft(draftSourceId, {
        quizId,
        quizName,
        quizDescription,
        randomizeQuestions,
        pointsPerQuestion,
        brzytwaEnabled,
        answererMode,
        categories,
        categoryForm,
        editingCategoryIndex,
        selectedCategoryIndex,
        questionForm,
        editingQuestionIndex,
        quizImage,
        activeStep,
      });
      setDraftStatus(saved ? "saved" : "error");
    }, 600);

    return () => window.clearTimeout(timeoutId);
  }, [
    activeStep,
    categories,
    categoryForm,
    draftSourceId,
    editingCategoryIndex,
    editingQuestionIndex,
    questionForm,
    quizDescription,
    quizId,
    quizImage,
    quizName,
    pointsPerQuestion,
    brzytwaEnabled,
    answererMode,
    randomizeQuestions,
    recoveredDraft,
    selectedCategoryIndex,
  ]);

  const handleSaveCategory = () => {
    if (!categoryForm.name.trim()) return;
    const newCategory = {
      type: "standard",
      ...categoryForm,
      id: editingCategoryIndex !== null ? categories[editingCategoryIndex]?.id : createId("category"),
      list: editingCategoryIndex !== null ? (categories[editingCategoryIndex]?.list || []) : []
    };
    if (newCategory.points === "" || newCategory.points === null || newCategory.points === undefined) {
      delete newCategory.points;
    } else {
      newCategory.points = Math.max(1, Number(newCategory.points) || 0);
    }
    // Buzzer dotyczy tylko typów z wyborem odpowiadającego - dla reszty
    // (licytacja, koło, openAnswer) pole jest usuwane z kategorii.
    if (["wheel", "auction", "openAnswer"].includes(newCategory.type)) {
      delete newCategory.buzzerMode;
    } else {
      newCategory.buzzerMode = newCategory.buzzerMode || "none";
    }

    if (editingCategoryIndex !== null) {
      setCategories(prev => prev.map((c, i) => i === editingCategoryIndex ? newCategory : c));
      setEditingCategoryIndex(null);
    } else {
      setCategories(prev => [...prev, newCategory]);
    }
    setCategoryForm({ name: "", type: "standard", accent: "", buzzerMode: "none" });
  };

  const handleSaveQuestion = () => {
    if (selectedCategoryIndex === null || !selectedCategory) return;
    
    const existingList = selectedCategory.list || [];
    const questionNo = editingQuestionIndex !== null 
      ? (existingList[editingQuestionIndex]?.no ?? (editingQuestionIndex + 1)) 
      : existingList.length + 1;

    const newQuestion = { 
        ...questionForm, 
      id: editingQuestionIndex !== null ? existingList[editingQuestionIndex]?.id || createId("question") : createId("question"),
        no: questionNo
    };

    // Buzzer jest właściwością kategorii - pytania go nie niosą.
    delete newQuestion.buzzerMode;
    if (questionForm.context?.trim()) {
      newQuestion.context = questionForm.context.trim();
    } else {
      delete newQuestion.context;
    }

    if (selectedType === "album") {
      const riddleImgs = typeof questionForm.images === 'string' 
        ? questionForm.images.split('\n').map(s => s.trim()).filter(Boolean) 
        : [];
      const ansImg = questionForm.correctAnswerImage?.trim();
      newQuestion.images = ansImg ? [...riddleImgs, ansImg] : riddleImgs;
      newQuestion.correctAnswerImage = ansImg || (riddleImgs.length > 1 ? riddleImgs[riddleImgs.length - 1] : "");
    }

    if (selectedType === "forehead") {
        newQuestion.question = "";
    }
    if (!['auction', 'openAnswer', 'wheel'].includes(selectedType)) {
        delete newQuestion.timerSeconds;
    }
    if (selectedType === "wheel") {
      newQuestion.wheelValues = questionForm.wheelSegments
        .map(({ kind, value, weight }) => {
          const segmentKind = ["bankrupt", "freeVowel"].includes(kind) ? kind : getWheelSegmentKind(value);
          const trimmedValue = String(value ?? "").trim();
          const normalizedValue = segmentKind === "points"
            ? (trimmedValue === "" ? NaN : Number(trimmedValue))
            : segmentKind;
          return { value: normalizedValue, weight: Math.max(0, Number(weight) || 0) };
        })
        .filter(({ value, weight }) => ((Number.isInteger(value) && value >= 0) || ["bankrupt", "freeVowel"].includes(value)) && weight > 0);
      newQuestion.vowelCost = Math.max(1, Number(questionForm.vowelCost) || 1);
      newQuestion.timerSeconds = Math.max(1, Number(questionForm.timerSeconds) || 30);
      newQuestion.wheelHint = questionForm.wheelHint?.trim() || "";
      newQuestion.wheelCategory = questionForm.wheelCategory?.trim() || "";
    } else {
      delete newQuestion.wheelValues;
      delete newQuestion.vowelCost;
      delete newQuestion.wheelValuesText;
      delete newQuestion.wheelHint;
      delete newQuestion.wheelCategory;
    }
    if (selectedType !== "openAnswer" && selectedType !== "album") {
        delete newQuestion.correctAnswerImage;
    }
    if (selectedType !== "openAnswer") {
        delete newQuestion.inputMethod;
        delete newQuestion.hiddenQuestion;
    } else if (questionForm.hiddenQuestion?.trim()) {
        newQuestion.hiddenQuestion = questionForm.hiddenQuestion.trim();
    } else {
        delete newQuestion.hiddenQuestion;
    }

    if (questionForm.answerMode === "choices" && (selectedType === "standard" || selectedType === "illustrated")) {
        const filledAnswers = getFilledAnswers(questionForm.answers);
        newQuestion.answers = filledAnswers.length > 0 ? filledAnswers : ["", ""];
        newQuestion.correctAnswer = [questionForm.answers[questionForm.correctAnswerIndex] || filledAnswers[0] || ""];
    } else if (selectedType === "wheel") {
      newQuestion.question = "";
      newQuestion.correctAnswer = [questionForm.correctAnswer || ""];
      delete newQuestion.answers;
    } else {
        newQuestion.correctAnswer = [questionForm.correctAnswer || ""];
        delete newQuestion.answers;
    }
    
    const newList = editingQuestionIndex !== null 
        ? existingList.map((q, i) => i === editingQuestionIndex ? newQuestion : q)
        : [...existingList, newQuestion];

    setCategories(prev => prev.map((c, i) => i === selectedCategoryIndex ? { ...c, list: newList } : c));
    setQuestionForm(emptyQuestionForm);
    setEditingQuestionIndex(null);
  };

  const handleStartEditQuestion = (q, index) => {
    let imagesText = "";
    let answerImg = q.correctAnswerImage || "";

    if (selectedType === "album") {
      if (Array.isArray(q.images)) {
        if (q.correctAnswerImage) {
          imagesText = q.images.filter(img => img !== q.correctAnswerImage).join('\n');
          answerImg = q.correctAnswerImage;
        } else if (q.images.length > 1) {
          imagesText = q.images.slice(0, -1).join('\n');
          answerImg = q.images[q.images.length - 1];
        } else {
          imagesText = q.images.join('\n');
          answerImg = "";
        }
      } else {
        imagesText = q.images || "";
      }
    }

    const cAnswer = Array.isArray(q.correctAnswer) ? (q.correctAnswer[0] ?? "") : (q.correctAnswer ?? "");
    let safeAnswers = ["", "", "", ""];
    let safeAnswerIndex = 0;
    const isChoicesMode = (selectedType === "standard" || selectedType === "illustrated") && Array.isArray(q.answers) && q.answers.length > 0;

    if (isChoicesMode) {
      safeAnswers = q.answers.length >= 2 ? [...q.answers] : [...q.answers, ""];
      const foundIdx = safeAnswers.findIndex(a => a === cAnswer);
      safeAnswerIndex = foundIdx >= 0 ? foundIdx : 0;
    }

    setQuestionForm({
      ...emptyQuestionForm,
      ...q,
      question: typeof q.question === "string" ? q.question : "",
      context: q.context || "",
      answers: safeAnswers,
      correctAnswer: cAnswer,
      correctAnswerIndex: safeAnswerIndex,
      correctAnswerImage: answerImg,
      images: imagesText,
      image: q.image || "",
      sound: q.sound || "",
      timerSeconds: q.timerSeconds || 30,
      wheelSegments: getWheelSegmentForm(q.wheelValues || emptyQuestionForm.wheelSegments),
      vowelCost: q.vowelCost || 2,
      wheelHint: q.wheelHint || "",
      wheelCategory: q.wheelCategory || "",
      inputMethod: q.inputMethod || "typing",
      hiddenQuestion: q.hiddenQuestion || "",
      betting: q.betting === true,
      answerMode: isChoicesMode ? "choices" : "open"
    });
    setEditingQuestionIndex(index);

    if (questionFormRef.current) {
      questionFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCancelEditQuestion = () => {
    setQuestionForm(emptyQuestionForm);
    setEditingQuestionIndex(null);
  };

  const handleFinish = (shouldDownload = false) => {
    const issues = validateQuiz(draftQuiz);
    if (issues.length > 0) {
      setValidationIssues(issues);
      setActiveStep(3);
      return;
    }
    setValidationIssues([]);
    removeQuizDraft(draftSourceId);
    if (editingIndex == null) {
      addCustomQuiz(draftQuiz);
    } else {
      updateCustomQuiz(editingIndex, draftQuiz);
    }
    if (shouldDownload) downloadJson(draftQuiz, `${quizName}.json`);
    setEditingQuiz(null);
    navigate("/kategorie");
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onloadend = () => setQuizImage(reader.result);
        reader.readAsDataURL(file);
    }
  };

  return (
    <div className="editor-view">
      <Modal open={isLivePreviewOpen} onClose={() => setIsLivePreviewOpen(false)}>
        <Box sx={{ position: 'absolute', top: 0, left: 0, width: '100vw', height: '100vh', background: '#0f172a', display: 'flex', flexDirection: 'column', p: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px' }}>
                <IconButton onClick={() => setIsLivePreviewOpen(false)} sx={{ color: '#fff', background: 'rgba(255,255,255,0.1)', '&:hover': { background: 'rgba(255,255,255,0.2)' } }}>
                    <CloseIcon />
                </IconButton>
            </div>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {selectedCategory ? (
                    <Question 
                        category={{ ...selectedCategory, list: [previewQuestion] }} 
                        handleGoBack={() => setIsLivePreviewOpen(false)} 
                    />
                ) : (
                    <Typography color="#fff">Najpierw dodaj kategorię!</Typography>
                )}
            </div>
        </Box>
      </Modal>

      <div className="editor-view__steps">
        {steps.map((step, index) => (
          <button
            type="button"
            key={index} 
            className={`editor-view__step ${activeStep === index ? 'editor-view__step--active' : ''}`}
            aria-current={activeStep === index ? "step" : undefined}
            onClick={() => setActiveStep(index)}
          >
            <span>{index + 1}</span> {step.split(". ")[1]}
          </button>
        ))}
        <span className={`editor-view__draft-status editor-view__draft-status--${draftStatus}`} role="status" aria-live="polite">
          {draftStatus === "recovered" && "Odzyskano szkic"}
          {draftStatus === "saving" && "Zapisywanie szkicu..."}
          {draftStatus === "saved" && "Szkic zapisany"}
          {draftStatus === "error" && "Nie udało się zapisać szkicu. Sprawdź wolne miejsce w przeglądarce."}
        </span>
      </div>

      <div className="editor-view__content">
        {activeStep === 0 && (
          <div className="editor-view__intro-grid">
            <div>
                <Typography variant="h5" fontWeight="800" sx={{ mb: 3 }}>{title}</Typography>
                <div className="editor-view__input-group">
                <label>Nazwa quizu</label>
                <input value={quizName} onChange={e => setQuizName(e.target.value)} placeholder="Wpisz nazwę quizu..." style={{ fontSize: "20px", fontWeight: "700" }} />
                </div>
                <div className="editor-view__input-group">
                <label>Opis (opcjonalnie)</label>
                <textarea rows={5} value={quizDescription} onChange={e => setQuizDescription(e.target.value)} placeholder="O czym jest ten quiz?" style={{ resize: 'none' }} />
                </div>
                <div style={{ marginTop: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "12px", background: "rgba(0,0,0,0.16)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "12px", padding: "14px 16px", color: "#fff", fontWeight: 700 }}>
                    <input
                      type="checkbox"
                      checked={randomizeQuestions}
                      onChange={e => setRandomizeQuestions(e.target.checked)}
                      style={{ width: "20px", height: "20px", accentColor: "#2ecc71" }}
                    />
                    Losowa kolejność pytań w kategoriach
                  </label>
                  <div className="editor-view__input-group" style={{ marginBottom: 0 }}>
                    <label>Punkty za pytanie (domyślnie dla wszystkich kategorii)</label>
                    <input type="number" min="1" value={pointsPerQuestion} onChange={e => setPointsPerQuestion(e.target.value)} />
                  </div>
                  <div className="editor-view__input-group" style={{ marginBottom: 0 }}>
                    <label>Sposób wyboru odpowiadającego</label>
                    <select value={answererMode} onChange={e => setAnswererMode(e.target.value)} style={{ maxWidth: "320px" }}>
                      <option value="buzzer">Buzzer — kolejka zgłoszeń</option>
                      <option value="pick">Mistrz gry wybiera przed pytaniem (auto-punktacja)</option>
                    </select>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: "12px", background: "rgba(0,0,0,0.16)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "12px", padding: "14px 16px", color: "#fff", fontWeight: 700 }}>
                    <input
                      type="checkbox"
                      checked={brzytwaEnabled}
                      onChange={e => setBrzytwaEnabled(e.target.checked)}
                      style={{ width: "20px", height: "20px", accentColor: "#a855f7" }}
                    />
                    Brzytwa — ratownik usuwający złą odpowiedź (1. za darmo, kolejne −połowa pkt)
                  </label>
                </div>
            </div>
            
            <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                <label style={{ fontSize: "13px", fontWeight: "600", color: "#94a3b8" }}>Grafika okładkowa</label>
                <div style={{ width: "100%", aspectRatio: "16/9", background: "rgba(0,0,0,0.2)", borderRadius: "20px", display: "flex", alignItems: "center", justifyContent: "center", border: "2px dashed rgba(255,255,255,0.1)", overflow: "hidden", position: "relative" }}>
                    {quizImage ? (
                        <>
                            <img src={quizImage} alt="Podgląd okładki quizu" loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                            <IconButton 
                                onClick={(e) => { e.stopPropagation(); setQuizImage(null); }} 
                                sx={{ position: "absolute", top: 10, right: 10, background: "rgba(239, 68, 68, 0.8)", color: "#fff", '&:hover': { background: "#ef4444" } }}
                            >
                                <CloseIcon />
                            </IconButton>
                        </>
                    ) : (
                        <div style={{ textAlign: "center", color: "rgba(255,255,255,0.2)" }}>
                            <VisibilityIcon sx={{ fontSize: 40, mb: 1 }} />
                            <div style={{ fontSize: "12px" }}>Brak grafiki</div>
                        </div>
                    )}
                </div>
                <input type="file" ref={fileInputRef} style={{ display: "none" }} onChange={handleImageUpload} accept="image/*" />
                <button className="editor-view__btn editor-view__btn--outline" style={{ width: "100%", justifyContent: "center" }} onClick={() => fileInputRef.current.click()}>
                    {quizImage ? 'ZMIEŃ ZDJĘCIE' : 'WYBIERZ ZDJĘCIE'}
                </button>
            </div>
          </div>
        )}

        {activeStep === 1 && (
          <div>
            <div className="editor-view__input-row" style={{ display: "flex", gap: "12px", marginBottom: "32px" }}>
               <input 
                style={{ flex: 1, background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px", padding: "16px", color: "#fff", fontSize: "16px" }}
                value={categoryForm.name} 
                onChange={e => setCategoryForm({...categoryForm, name: e.target.value})} 
                placeholder="Nazwa kategorii..." 
              />
              <select 
                style={{ background: "#1e293b", color: "#fff", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px", padding: "0 20px" }}
                value={categoryForm.type || "standard"} 
                onChange={e => {
                  const nextType = e.target.value;
                  setCategoryForm({
                    ...categoryForm,
                    type: nextType
                  });
                }}
              >
                {categoryTypes.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <label
                className={`editor-view__accent-picker ${categoryForm.accent ? "editor-view__accent-picker--selected" : ""}`}
                title="Wybierz kolor akcentu kategorii"
              >
                {categoryForm.accent ? (
                  <span className="editor-view__accent-swatch" style={{ backgroundColor: categoryForm.accent }} />
                ) : (
                  <span className="editor-view__accent-auto-label">KOLOR</span>
                )}
                <input
                  type="color"
                  aria-label="Kolor akcentu kategorii"
                  value={categoryForm.accent || "#000000"}
                  onChange={e => setCategoryForm({ ...categoryForm, accent: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="editor-view__btn editor-view__btn--outline editor-view__accent-auto"
                onClick={() => setCategoryForm({ ...categoryForm, accent: "" })}
                title="Losuj kolor automatycznie"
                aria-label="Przywróć automatyczny kolor kategorii"
              >
                <FormatColorResetIcon fontSize="small" />
              </button>
              <button className="editor-view__btn" style={{ padding: "0 40px" }} onClick={handleSaveCategory}>{editingCategoryIndex !== null ? 'ZAPISZ' : 'DODAJ'}</button>
            </div>

            {categoryForm.type === "illustrated" && (
            <label style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "32px", cursor: "pointer", color: "rgba(255,255,255,0.75)", fontWeight: 700, fontSize: "14px" }}>
              <input
                type="checkbox"
                checked={Boolean(categoryForm.revealImage)}
                onChange={e => setCategoryForm({ ...categoryForm, revealImage: e.target.checked })}
                style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: "#eab308" }}
              />
              Odsłanianie obrazka (obrazek w pytaniach odsłania się stopniowo przez ~12 s)
            </label>
            )}

            <div style={{ display: "flex", gap: "24px", flexWrap: "wrap", marginBottom: "32px" }}>
              <div className="editor-view__input-group" style={{ maxWidth: "220px" }}>
                <label>Punkty za pytanie w tej kategorii (puste = domyślne z quizu)</label>
                <input
                  type="number"
                  min="1"
                  value={categoryForm.points ?? ""}
                  onChange={e => setCategoryForm({ ...categoryForm, points: e.target.value === "" ? "" : Math.max(1, Number(e.target.value) || "") })}
                  placeholder="np. 20"
                />
              </div>
              {!['wheel', 'auction', 'openAnswer'].includes(categoryForm.type || 'standard') && (
                <div className="editor-view__input-group" style={{ maxWidth: "320px" }}>
                  <label>Zgłaszanie się (buzzer) — dla całej kategorii</label>
                  <select
                    value={categoryForm.buzzerMode || "none"}
                    onChange={e => setCategoryForm({ ...categoryForm, buzzerMode: e.target.value })}
                    style={{ width: "100%" }}
                  >
                    <option value="none">Brak — odpowiada wyznaczona osoba</option>
                    <option value="first">Kto pierwszy, ten lepszy (wygrywa buzzer)</option>
                    <option value="allowed">Dozwolony buzzer (bez dodatkowych zasad)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="players-view__list">
                {categories.map((cat, i) => (
                    <div key={i} className="players-view__item" role="button" tabIndex={0} onClick={() => setSelectedCategoryIndex(i)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedCategoryIndex(i); } }} style={{ border: selectedCategoryIndex === i ? '2px solid #2ecc71' : '1px solid rgba(255,255,255,0.05)', background: selectedCategoryIndex === i ? 'rgba(46, 204, 113, 0.05)' : 'rgba(0,0,0,0.15)' }}>
                        <div className="players-view__item-info">
                            <div className="players-view__item-avatar" style={{ background: stringToHslColor(cat.name) }}>{cat.name.charAt(0)}</div>
                            <div>
                                <div className="players-view__item-name">{cat.name}</div>
                                <div className="players-view__item-score">{cat.list?.length || 0} pytań • {(cat.type || "standard").toUpperCase()}</div>
                            </div>
                        </div>
                        <div className="players-view__item-actions">
                             <IconButton onClick={(e) => { e.stopPropagation(); handleMoveCategory(i, -1); }} size="small" sx={{ color: "rgba(255,255,255,0.7)" }} disabled={i === 0} title="Przenieś wyżej"><ArrowUpwardIcon fontSize="small" /></IconButton>
                             <IconButton onClick={(e) => { e.stopPropagation(); handleMoveCategory(i, 1); }} size="small" sx={{ color: "rgba(255,255,255,0.7)" }} disabled={i === categories.length - 1} title="Przenieś niżej"><ArrowDownwardIcon fontSize="small" /></IconButton>
                             <IconButton onClick={(e) => { e.stopPropagation(); setCategoryForm({ type: "standard", accent: "", ...cat }); setEditingCategoryIndex(i); }} size="small" sx={{ color: "rgba(255,255,255,0.3)" }} title="Edytuj kategorię"><EditIcon fontSize="small" /></IconButton>
                             <IconButton onClick={(e) => { e.stopPropagation(); handleDeleteCategory(i); }} size="small" sx={{ color: "#ef4444" }}><DeleteIcon fontSize="small" /></IconButton>
                        </div>
                    </div>
                ))}
            </div>
            <div style={{
              background: "rgba(15, 23, 42, 0.72)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: "18px",
              padding: "16px 18px",
              marginTop: "20px"
            }}>
              <div style={{ fontSize: "0.73rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "rgba(148, 163, 184, 0.9)", marginBottom: "12px" }}>
                Zarządzanie kategorią
              </div>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
                <button className="editor-view__btn editor-view__btn--outline" onClick={handleExportCategory} disabled={!selectedCategory}>
                  <FileDownloadIcon fontSize="small" /> EKSPORTUJ KATEGORIĘ
                </button>
                <button className="editor-view__btn editor-view__btn--outline" onClick={() => categoryImportInputRef.current?.click()}>
                  <FileUploadIcon fontSize="small" /> IMPORTUJ KATEGORIĘ
                </button>
                <input ref={categoryImportInputRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={handleImportCategory} />
              </div>
            </div>
            <div style={{
              background: "rgba(15, 23, 42, 0.72)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: "18px",
              padding: "16px 18px",
              marginTop: "18px"
            }}>
              <div style={{ fontSize: "0.73rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "rgba(148, 163, 184, 0.9)", marginBottom: "12px" }}>
                Wczytaj z bazy quizów
              </div>
              <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
                <select
                  value={selectedLibraryCategory}
                  onChange={(e) => setSelectedLibraryCategory(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: "260px",
                    background: "rgba(15, 23, 42, 0.9)",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: "12px",
                    padding: "12px 16px",
                  }}
                >
                  <option value="">Wybierz kategorię z istniejącej bazy...</option>
                  {libraryCategories.map((category) => (
                    <option key={category.sourceKey} value={category.sourceKey}>
                      {category.quizName} / {category.name}
                    </option>
                  ))}
                </select>
                <button className="editor-view__btn" onClick={handleImportCategoryFromLibrary} disabled={!selectedLibraryCategory}>
                  WCZYTAJ Z BAZY
                </button>
              </div>
            </div>
          </div>
        )}

        {activeStep === 2 && (
            <div className="editor-view__question-layout">
                <div>
                    <label style={{ fontSize: "13px", fontWeight: "600", color: "#94a3b8", display: "block", marginBottom: "12px" }}>Kategorie</label>
                    <div className="players-view__list">
                        {categories.map((cat, i) => (
                            <div key={i} className={`players-view__item ${selectedCategoryIndex === i ? 'players-view__item--active' : ''}`} role="button" tabIndex={0} onClick={() => { setSelectedCategoryIndex(i); setEditingQuestionIndex(null); setQuestionForm(emptyQuestionForm); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedCategoryIndex(i); setEditingQuestionIndex(null); setQuestionForm(emptyQuestionForm); } }} style={{ border: selectedCategoryIndex === i ? '2px solid #2ecc71' : '1px solid rgba(255,255,255,0.05)', padding: "14px", cursor: "pointer" }}>
                                <div className="players-view__item-name" style={{ fontSize: "14px" }}>{cat.name}</div>
                            </div>
                        ))}
                    </div>
                </div>
                <div>
                    {selectedCategoryIndex !== null && selectedCategory && (
                        <div ref={questionFormRef} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                            
                            {editingQuestionIndex !== null && (
                              <Box sx={{ 
                                background: "rgba(46, 204, 113, 0.15)", 
                                border: "1px solid #2ecc71", 
                                borderRadius: "14px", 
                                p: 2, 
                                display: "flex", 
                                justifyContent: "space-between", 
                                alignItems: "center",
                                animation: "fadeIn 0.2s ease"
                              }}>
                                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                                  <EditIcon sx={{ color: "#2ecc71", fontSize: "20px" }} />
                                  <Typography variant="body2" sx={{ fontWeight: 800, color: "#fff" }}>
                                    Edytujesz pytanie #{editingQuestionIndex + 1}
                                  </Typography>
                                </Box>
                                <button 
                                  onClick={handleCancelEditQuestion}
                                  style={{
                                    background: "rgba(255,255,255,0.1)",
                                    border: "none",
                                    color: "#fff",
                                    padding: "6px 16px",
                                    borderRadius: "8px",
                                    fontSize: "12px",
                                    fontWeight: 700,
                                    cursor: "pointer"
                                  }}
                                >
                                  ANULUJ EDYCJĘ
                                </button>
                              </Box>
                            )}

                            {selectedType !== "album" && selectedType !== "forehead" && selectedType !== "wheel" && (
                                <div className="editor-view__input-group">
                                    <label>Treść pytania</label>
                                    <textarea rows={3} value={questionForm.question} onChange={e => setQuestionForm({...questionForm, question: e.target.value})} placeholder="Wpisz treść pytania..." style={{ fontSize: "18px" }} />
                                </div>
                            )}

                            {selectedType === "wheel" && (
                                <>
                                  <div className="editor-view__input-group">
                                      <label>Poprawne hasło</label>
                                      <input
                                        value={questionForm.correctAnswer}
                                        onChange={e => setQuestionForm({ ...questionForm, correctAnswer: e.target.value })}
                                        placeholder="Wpisz hasło, które gracze mają odgadnąć..."
                                      />
                                  </div>
                                  <div className="editor-view__wheel-settings editor-view__wheel-settings--question">
                                    <div className="editor-view__wheel-segments">
                                      <div className="editor-view__wheel-segments-header">
                                        <strong>Segmenty koła</strong>
                                        <span>Waga jest względną szansą losowania.</span>
                                      </div>
                                      {questionForm.wheelSegments.map((segment, index) => {
                                        const kind = ["bankrupt", "freeVowel"].includes(segment.kind) ? segment.kind : getWheelSegmentKind(segment.value);
                                        const updateSegment = (patch) => setQuestionForm({
                                          ...questionForm,
                                          wheelSegments: questionForm.wheelSegments.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)
                                        });
                                        return (
                                          <div className="editor-view__wheel-segment" key={`${index}-${kind}-${segment.value}`}>
                                            <select
                                              aria-label={`Typ segmentu ${index + 1}`}
                                              value={kind}
                                              onChange={e => updateSegment({
                                                kind: e.target.value,
                                                value: e.target.value === "points"
                                                  ? (["bankrupt", "freeVowel"].includes(getWheelSegmentKind(segment.value)) ? "1" : segment.value)
                                                  : e.target.value
                                              })}
                                            >
                                              <option value="points">Punkty</option>
                                              <option value="bankrupt">Bankrut</option>
                                              <option value="freeVowel">Darmowa samogłoska</option>
                                            </select>
                                            {kind === "points" ? (
                                              <input
                                                type="number"
                                                min="0"
                                                aria-label={`Wartość segmentu ${index + 1}`}
                                                value={segment.value}
                                                onChange={e => updateSegment({ value: e.target.value })}
                                                placeholder="np. 100"
                                              />
                                            ) : (
                                              <div className={`editor-view__wheel-segment-special editor-view__wheel-segment-special--${kind}`}>
                                                {kind === "bankrupt" ? "BANKRUT" : "DARMOWA SAMOGŁOSKA"}
                                              </div>
                                            )}
                                            <label>
                                              <span>Waga</span>
                                              <input
                                                type="number"
                                                min="1"
                                                aria-label={`Waga segmentu ${index + 1}`}
                                                value={segment.weight}
                                                onChange={e => updateSegment({ weight: e.target.value })}
                                              />
                                            </label>
                                            <button
                                              type="button"
                                              className="editor-view__wheel-segment-remove"
                                              onClick={() => setQuestionForm({ ...questionForm, wheelSegments: questionForm.wheelSegments.filter((_, itemIndex) => itemIndex !== index) })}
                                              disabled={questionForm.wheelSegments.length <= 1}
                                              aria-label={`Usuń segment ${index + 1}`}
                                            >
                                              <DeleteIcon fontSize="small" />
                                            </button>
                                          </div>
                                        );
                                      })}
                                      <div className="editor-view__wheel-segment-add-row">
                                        <button
                                          type="button"
                                          className="editor-view__btn editor-view__btn--outline editor-view__wheel-segment-add"
                                          onClick={() => setQuestionForm({ ...questionForm, wheelSegments: [...questionForm.wheelSegments, { kind: "points", value: "1", weight: 10 }] })}
                                        >
                                          <AddIcon fontSize="small" /> DODAJ SEGMENT
                                        </button>
                                        <button
                                          type="button"
                                          className="editor-view__btn editor-view__btn--outline editor-view__wheel-segment-add"
                                          onClick={() => setQuestionForm({ ...questionForm, wheelSegments: [...questionForm.wheelSegments, { kind: "bankrupt", value: "bankrupt", weight: 10 }] })}
                                        >
                                          <AddIcon fontSize="small" /> BANKRUT
                                        </button>
                                        <button
                                          type="button"
                                          className="editor-view__btn editor-view__btn--outline editor-view__wheel-segment-add"
                                          onClick={() => setQuestionForm({ ...questionForm, wheelSegments: [...questionForm.wheelSegments, { kind: "freeVowel", value: "freeVowel", weight: 10 }] })}
                                        >
                                          <AddIcon fontSize="small" /> SAMOGŁOSKA
                                        </button>
                                      </div>
                                    </div>
                                    <label>
                                      Koszt samogłoski
                                      <input
                                        type="number"
                                        min="1"
                                        value={questionForm.vowelCost || 1}
                                        onChange={e => setQuestionForm({ ...questionForm, vowelCost: e.target.value })}
                                      />
                                    </label>
                                    <label className="editor-view__wheel-hint">
                                      Kategoria (widoczna na górze koła)
                                      <input
                                        value={questionForm.wheelCategory || ""}
                                        onChange={e => setQuestionForm({ ...questionForm, wheelCategory: e.target.value })}
                                        placeholder="np. Film, geografia, sport..."
                                      />
                                    </label>
                                    <label className="editor-view__wheel-hint">
                                      Podpowiedź (ukryta dla graczy)
                                      <input
                                        value={questionForm.wheelHint || ""}
                                        onChange={e => setQuestionForm({ ...questionForm, wheelHint: e.target.value })}
                                        placeholder="np. Film z 1994, stolica Francji..."
                                      />
                                    </label>
                                  </div>
                                </>
                            )}

                            {selectedType === "openAnswer" && (
                                <div className="editor-view__input-group">
                                    <label>Ukryta część pytania (opcjonalnie)</label>
                                    <textarea
                                        rows={3}
                                        value={questionForm.hiddenQuestion || ""}
                                        onChange={e => setQuestionForm({ ...questionForm, hiddenQuestion: e.target.value })}
                                        placeholder="Dodatkowa część pytania pojawiająca się po kliknięciu przycisku..."
                                    />
                                </div>
                            )}

                            <div className="editor-view__input-group">
                                <label>Kontekst / ciekawostka (opcjonalnie)</label>
                                <textarea
                                    rows={3}
                                    value={questionForm.context || ""}
                                    onChange={e => setQuestionForm({ ...questionForm, context: e.target.value })}
                                    placeholder="Dodatkowy kontekst lub ciekawostka dla prowadzącego..."
                                />
                            </div>

                            {(selectedType === "standard" || selectedType === "illustrated") && (
                                <div className="editor-view__input-group">
                                    <label>Tryb odpowiedzi</label>
                                    <select value={questionForm.answerMode} onChange={e => setQuestionForm({...questionForm, answerMode: e.target.value})} style={{ maxWidth: "300px" }}>
                                        <option value="choices">Wielokrotny wybór (A, B, C, D)</option>
                                        <option value="open">Pytanie otwarte</option>
                                    </select>
                                </div>
                            )}

                            {questionForm.answerMode === "choices" && (selectedType === "standard" || selectedType === "illustrated") && (
                                <div className="editor-view__input-group">
                                    <label>Odpowiedzi (zaznacz poprawną z lewej strony)</label>
                                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                                        {questionForm.answers.map((ans, i) => (
                                            <div key={i} style={{ display: "flex", gap: "15px", alignItems: "center" }}>
                                                <input 
                                                    type="radio" 
                                                    name="correct" 
                                                    checked={questionForm.correctAnswerIndex === i} 
                                                    onChange={() => setQuestionForm({...questionForm, correctAnswerIndex: i})} 
                                                    style={{ width: "22px", height: "22px", cursor: "pointer", accentColor: "#2ecc71" }}
                                                />
                                                <input 
                                                    style={{ flex: 1, padding: "14px 20px", background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "10px", color: "#fff", fontSize: "16px" }} 
                                                    value={ans} 
                                                    onChange={e => {
                                                        const newAns = [...questionForm.answers];
                                                        newAns[i] = e.target.value;
                                                        setQuestionForm({...questionForm, answers: newAns});
                                                    }} 
                                                    placeholder={`Wpisz treść odpowiedzi ${String.fromCharCode(65 + i)}...`} 
                                                />
                                                {questionForm.answers.length > 2 && (
                                                    <IconButton onClick={() => setQuestionForm({...questionForm, answers: questionForm.answers.filter((_, idx) => idx !== i)})} sx={{ color: "#ef4444" }}>
                                                        <DeleteIcon />
                                                    </IconButton>
                                                )}
                                            </div>
                                        ))}
                                        <button className="editor-view__btn editor-view__btn--outline" style={{ width: "fit-content", padding: "10px 20px", marginTop: "10px" }} onClick={() => setQuestionForm({...questionForm, answers: [...questionForm.answers, ""]})}>
                                            <AddIcon fontSize="small" /> DODAJ KOLEJNĄ OPCJĘ
                                        </button>
                                    </div>
                                </div>
                            )}

                            {(questionForm.answerMode === "open" || selectedType === "forehead" || selectedType === "auction" || selectedType === "duel" || selectedType === "openAnswer") && (
                                <div className="editor-view__input-group">
                                    <label>Poprawna odpowiedź (tekstowa)</label>
                                    <input value={questionForm.correctAnswer} onChange={e => setQuestionForm({...questionForm, correctAnswer: e.target.value})} placeholder="Wpisz treść poprawnej odpowiedzi..." />
                                </div>
                            )}

                            {selectedType === "openAnswer" && (
                                <>
                                    <div className="editor-view__input-group">
                                        <label>Sposób wprowadzania odpowiedzi przez uczestników</label>
                                        <select value={questionForm.inputMethod} onChange={e => setQuestionForm({...questionForm, inputMethod: e.target.value})} style={{ maxWidth: "300px" }}>
                                            <option value="typing">Klawiatura (pisanie)</option>
                                            <option value="drawing">Panel do rysowania</option>
                                        </select>
                                    </div>
                                    <div className="editor-view__input-group">
                                        <label>Poprawna odpowiedź (obrazkowa - opcjonalnie)</label>
                                        <input value={questionForm.correctAnswerImage} onChange={e => setQuestionForm({...questionForm, correctAnswerImage: e.target.value})} placeholder="images/... lub https://..." />
                                        <ImageUrlPreview value={questionForm.correctAnswerImage} />
                                    </div>
                                </>
                            )}

                            {(selectedType === "auction" || selectedType === "openAnswer" || selectedType === "wheel") && (
                                <div className="editor-view__input-group">
                                <label>{selectedType === "auction" ? "Czas licytacji (sekundy)" : selectedType === "wheel" ? "Czas rundy (sekundy)" : "Czas na odpowiedź (sekundy)"}</label>
                                    <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={questionForm.timerSeconds}
                                        onChange={e => setQuestionForm({...questionForm, timerSeconds: Math.max(1, Number(e.target.value) || 30)})}
                                    />
                                </div>
                            )}

                            {!["wheel", "auction", "openAnswer"].includes(selectedType) && (
                                <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", color: "rgba(255,255,255,0.75)", fontWeight: 700, fontSize: "14px" }}>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(questionForm.betting)}
                                        onChange={e => setQuestionForm({ ...questionForm, betting: e.target.checked })}
                                        style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: "#eab308" }}
                                    />
                                    Obstawianie przed pytaniem (gracze typują, kto odpowie i czy dobrze — po 1 pkt)
                                </label>
                            )}

                            {(selectedType === "illustrated" || selectedType === "forehead") && (
                                <div className="editor-view__input-group">
                                    <label>Ścieżka do obrazka lub link z internetu (np. images/pytanie1.jpg lub https://...)</label>
                                    <input value={questionForm.image} onChange={e => setQuestionForm({...questionForm, image: e.target.value})} placeholder="images/... lub https://..." />
                                    <ImageUrlPreview value={questionForm.image} />
                                </div>
                            )}

                            {selectedType === "album" && (
                                <>
                                  <div className="editor-view__input-group">
                                      <label>Zdjęcia zagadki (jedno w nowej linii)</label>
                                      <textarea rows={5} value={questionForm.images} onChange={e => setQuestionForm({...questionForm, images: e.target.value})} placeholder="images/find/1.jpg&#10;https://example.com/image1.png" />
                                  </div>
                                  <div className="editor-view__input-group">
                                      <label>Zdjęcie odpowiedzi / rozwiązanie (np. images/find/1a.jpg lub link)</label>
                                      <input value={questionForm.correctAnswerImage} onChange={e => setQuestionForm({...questionForm, correctAnswerImage: e.target.value})} placeholder="images/find/1a.jpg lub https://..." />
                                      <ImageUrlPreview value={questionForm.correctAnswerImage} />
                                  </div>
                                </>
                            )}

                            <div className="editor-view__input-group">
                                <label>Dźwięk (opcjonalnie - ścieżka do pliku lub link)</label>
                                <input value={questionForm.sound} onChange={e => setQuestionForm({...questionForm, sound: e.target.value})} placeholder="sounds/... lub https://..." />
                            </div>

                            <div style={{ display: "flex", gap: "12px", marginTop: "10px" }}>
                                <button className="editor-view__btn" onClick={handleSaveQuestion} style={{ flex: 1, height: "56px", fontSize: "16px" }}>
                                    {editingQuestionIndex !== null ? 'ZAKTUALIZUJ PYTANIE' : 'DODAJ DO KATEGORII'}
                                </button>
                                <button className="editor-view__btn editor-view__btn--outline" onClick={() => setIsLivePreviewOpen(true)} style={{ width: "200px" }}>
                                    <VisibilityIcon /> PODGLĄD LIVE
                                </button>
                            </div>

                            <div className="players-view__list" style={{ marginTop: "32px", maxHeight: "300px", overflowY: "auto", paddingRight: "10px" }}>
                                {selectedCategory.list?.map((q, i) => (
                                    <div 
                                      key={i} 
                                      className="players-view__item" 
                                      style={{ 
                                        background: editingQuestionIndex === i ? "rgba(46, 204, 113, 0.1)" : "rgba(255,255,255,0.02)",
                                        border: editingQuestionIndex === i ? "1px solid #2ecc71" : "1px solid rgba(255,255,255,0.05)"
                                      }}
                                    >
                                        <div className="players-view__item-name" style={{ fontSize: "14px", flex: 1 }}>
                                          {i+1}. {q.question || (selectedType === "album" ? `Album (${(q.images?.length || 0)} zdjęć)` : `Pytanie ${i+1}`)}
                                        </div>
                                        <div className="players-view__item-actions">
                                            <IconButton onClick={() => handleMoveQuestion(i, -1)} size="small" sx={{ color: "rgba(255,255,255,0.7)" }} disabled={i === 0} title="Przenieś pytanie wyżej">
                                              <ArrowUpwardIcon fontSize="small" />
                                            </IconButton>
                                            <IconButton onClick={() => handleMoveQuestion(i, 1)} size="small" sx={{ color: "rgba(255,255,255,0.7)" }} disabled={i === (selectedCategory.list || []).length - 1} title="Przenieś pytanie niżej">
                                              <ArrowDownwardIcon fontSize="small" />
                                            </IconButton>
                                            <IconButton onClick={() => handleDuplicateQuestion(i)} size="small" sx={{ color: "rgba(255,255,255,0.7)" }} title="Duplikuj pytanie">
                                              <ContentCopyIcon fontSize="small" />
                                            </IconButton>
                                            <IconButton onClick={() => handleStartEditQuestion(q, i)} size="small" sx={{ color: editingQuestionIndex === i ? "#2ecc71" : "rgba(255,255,255,0.4)" }} title="Edytuj pytanie">
                                              <EditIcon fontSize="small" />
                                            </IconButton>
                                            <IconButton onClick={() => {
                                                const newList = (selectedCategory.list || []).filter((_, idx) => idx !== i);
                                                setCategories(prev => prev.map((c, idx) => idx === selectedCategoryIndex ? { ...c, list: newList } : c));
                                                if (editingQuestionIndex === i) {
                                                  handleCancelEditQuestion();
                                                }
                                            }} size="small" sx={{ color: "#ef4444" }} title="Usuń pytanie">
                                              <DeleteIcon fontSize="small" />
                                            </IconButton>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )}

        {activeStep === 3 && (
            <div style={{ textAlign: "center" }}>
                <h3 style={{ marginBottom: "32px", fontSize: "24px" }}>Gotowe! Sprawdź podsumowanie: {quizName}</h3>
                {quizDescription.trim() && <p className="editor-view__description-preview">{quizDescription}</p>}
                {validationIssues.length > 0 && (
                  <div className="editor-view__validation" role="alert">
                    <strong>Popraw te kwestie przed zapisaniem quizu:</strong>
                    <ul>{validationIssues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul>
                  </div>
                )}
                <div className="quiz-grid">
                    {categories.map((cat, i) => (
                        <div key={i} className="quiz-card">
                            <div className="quiz-card__icon" style={{ background: stringToHslColor(cat.name) }}>{cat.name.charAt(0)}</div>
                            <h4 className="quiz-card__title">{cat.name}</h4>
                            <p className="quiz-card__info">{cat.list?.length || 0} pytań • {(cat.type || "standard").toUpperCase()}</p>
                        </div>
                    ))}
                </div>
            </div>
        )}
      </div>

      <div className="editor-view__footer">
        <button className="editor-view__btn editor-view__btn--secondary" onClick={() => navigate("/wybor")}>ANULUJ</button>
        <div style={{ display: "flex", gap: "12px" }}>
          {activeStep > 0 && <button className="editor-view__btn editor-view__btn--secondary" onClick={() => setActiveStep(activeStep - 1)}><ChevronLeftIcon /> WSTECZ</button>}
          {activeStep < 3 ? (
            <button className="editor-view__btn" style={{ padding: "0 40px" }} onClick={() => setActiveStep(activeStep + 1)}>DALEJ <ChevronRightIcon /></button>
          ) : (
            <>
                 <button className="editor-view__btn editor-view__btn--outline" onClick={() => handleFinish(true)}><SaveIcon /> POBIERZ JSON</button>
                 <button className="editor-view__btn" style={{ padding: "0 40px" }} onClick={() => handleFinish(false)}>ZAPISZ QUIZ</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

QuizEditor.propTypes = {
  initialQuiz: PropTypes.object,
  editingIndex: PropTypes.number,
  title: PropTypes.string,
};

export default QuizEditor;
