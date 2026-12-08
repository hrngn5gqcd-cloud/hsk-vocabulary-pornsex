const STATUS_KEY = "hsk1.statuses";
const PREF_KEY = "hsk1.prefs";
const CATEGORIES = ["noun", "verb", "adjective", "adverb", "function"];
const CATEGORY_LABEL = {
  noun: "İsim",
  verb: "Fiil",
  adjective: "Sıfat",
  adverb: "Zarf",
  function: "İşlev sözcüğü",
};
const GROUP_LABEL = {
  noun: "İsimler",
  verb: "Fiiller",
  adjective: "Sıfatlar",
  adverb: "Zarflar",
  function: "İşlev sözcükleri",
};
const STATUS_LABEL = {
  new: "Yeni",
  learning: "Öğreniliyor",
  mastered: "Öğrenildi",
};

const state = {
  words: [],
  byId: new Map(),
  statuses: {},
  prefs: { showPinyin: true, hideMastered: false, category: "all" },
  query: "",
  selectedId: null,
  writers: [],
  animToken: 0,
  study: null,
  lastFocus: null,
};

const $ = (id) => document.getElementById(id);

function loadStorage() {
  try {
    const statuses = JSON.parse(localStorage.getItem(STATUS_KEY) || "{}");
    if (statuses && typeof statuses === "object" && !Array.isArray(statuses)) {
      state.statuses = statuses;
    }
  } catch {
    state.statuses = {};
  }
  try {
    const prefs = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    if (prefs && typeof prefs === "object") {
      state.prefs = {
        showPinyin: prefs.showPinyin !== false,
        hideMastered: Boolean(prefs.hideMastered),
        category: ["all", ...CATEGORIES].includes(prefs.category) ? prefs.category : "all",
      };
    }
  } catch {
    /* keep defaults */
  }
}

function saveStatuses() {
  localStorage.setItem(STATUS_KEY, JSON.stringify(state.statuses));
}

function savePrefs() {
  localStorage.setItem(PREF_KEY, JSON.stringify(state.prefs));
}

function statusOf(id) {
  const value = state.statuses[String(id)];
  return value === "learning" || value === "mastered" ? value : "new";
}

function setStatus(id, status) {
  if (status === "new") delete state.statuses[String(id)];
  else state.statuses[String(id)] = status;
  saveStatuses();
  renderProgress();
  paintTile(id);
  if (state.selectedId === id) renderInspector();
}

function tokenColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function fold(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’\s/.-]/g, "")
    .toLowerCase();
}

function foldPinyin(value) {
  return fold(value).replace(/v/g, "u");
}

function showBanner(message) {
  const banner = $("banner");
  if (!message) {
    banner.hidden = true;
    banner.textContent = "";
    return;
  }
  banner.hidden = false;
  banner.textContent = message;
}

function validWord(word) {
  return (
    word &&
    Number.isInteger(word.id) &&
    typeof word.hanzi === "string" &&
    word.hanzi &&
    typeof word.pinyin === "string" &&
    word.pinyin &&
    typeof word.meaning === "string" &&
    word.meaning &&
    CATEGORIES.includes(word.category) &&
    typeof word.example_zh === "string" &&
    word.example_zh &&
    typeof word.example_pinyin === "string" &&
    word.example_pinyin &&
    typeof word.example_tr === "string" &&
    word.example_tr
  );
}

function applyPrefsToControls() {
  document.body.classList.toggle("hide-pinyin", !state.prefs.showPinyin);
  const pinyin = $("toggle-pinyin");
  pinyin.setAttribute("aria-pressed", String(state.prefs.showPinyin));
  pinyin.classList.toggle("is-on", state.prefs.showPinyin);
  pinyin.textContent = state.prefs.showPinyin ? "Pinyin gizle" : "Pinyin göster";
  const mastered = $("toggle-mastered");
  mastered.setAttribute("aria-pressed", String(state.prefs.hideMastered));
  mastered.classList.toggle("is-on", state.prefs.hideMastered);
  document.querySelectorAll("#filters .chip").forEach((chip) => {
    const on = chip.dataset.category === state.prefs.category;
    chip.classList.toggle("is-on", on);
    chip.setAttribute("aria-checked", String(on));
  });
}

function counts() {
  const tally = { new: 0, learning: 0, mastered: 0 };
  state.words.forEach((word) => {
    tally[statusOf(word.id)] += 1;
  });
  return tally;
}

function formatPercent(part, total) {
  if (!total || !part) return "0";
  const exact = (part / total) * 100;
  if (exact >= 100) return "100";
  if (part < total && exact > 99) return "99";
  if (exact < 1) return exact.toFixed(1);
  return String(Math.round(exact));
}

function renderProgress() {
  const total = state.words.length;
  const tally = counts();
  const pct = formatPercent(tally.mastered, total);
  $("progress-label").textContent = `${tally.mastered} / ${total} öğrenildi (${pct}%)`;
  $("learning-count").textContent = `${tally.learning} öğreniliyor`;
  $("new-count").textContent = `${tally.new} yeni`;
  $("bar").setAttribute("aria-valuenow", String(pct));
  $("bar-fill").style.transform = `scaleX(${pct / 100})`;
}

function visibleWords() {
  const query = state.query.trim();
  const folded = fold(query);
  const foldedPy = foldPinyin(query);
  return state.words.filter((word) => {
    if (state.prefs.category !== "all" && word.category !== state.prefs.category) return false;
    if (state.prefs.hideMastered && statusOf(word.id) === "mastered") return false;
    if (!query) return true;
    if (word.hanzi.includes(query)) return true;
    if (fold(word.meaning).includes(folded)) return true;
    if (foldPinyin(word.pinyin).includes(foldedPy)) return true;
    return false;
  });
}

function renderMap() {
  const host = $("harita");
  const words = visibleWords();
  host.replaceChildren();
  if (!state.words.length) {
    host.append(emptyBlock(
      "Henüz sözcük yok",
      "words.json içinde kayıt yok. HSK 1 listesini bu dosyaya ekleyince harita, kartlar ve çizim sırası aynı yerde açılır."
    ));
    return;
  }
  if (!words.length) {
    const hiding = state.prefs.hideMastered && state.query === "" && state.words.some((word) => statusOf(word.id) === "mastered");
    host.append(emptyBlock(
      "Görünecek karo yok",
      hiding
        ? "Öğrenilen karolar gizli. Düğmeyi kapatınca yeşil karolar haritaya döner."
        : "Bu arama veya süzgeç hiçbir sözcükle eşleşmedi."
    ));
    return;
  }
  CATEGORIES.forEach((category) => {
    const groupWords = words.filter((word) => word.category === category);
    if (!groupWords.length) return;
    const section = document.createElement("section");
    section.className = "group";
    const heading = document.createElement("h2");
    heading.textContent = GROUP_LABEL[category];
    const count = document.createElement("span");
    count.textContent = String(groupWords.length);
    heading.append(count);
    const grid = document.createElement("div");
    grid.className = "grid";
    groupWords.forEach((word) => grid.append(tileButton(word)));
    section.append(heading, grid);
    host.append(section);
  });
}

function emptyBlock(title, copy) {
  const block = document.createElement("div");
  block.className = "empty-map";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const text = document.createElement("p");
  text.textContent = copy;
  block.append(heading, text);
  return block;
}

function tileButton(word) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `tile is-${statusOf(word.id)}`;
  button.dataset.id = String(word.id);
  if (state.selectedId === word.id) button.classList.add("is-selected");
  button.setAttribute("aria-pressed", String(state.selectedId === word.id));
  const hanzi = document.createElement("span");
  hanzi.className = "tile-hanzi";
  hanzi.lang = "zh-CN";
  hanzi.textContent = word.hanzi;
  const py = document.createElement("span");
  py.className = "tile-py";
  py.textContent = word.pinyin;
  const meaning = document.createElement("span");
  meaning.className = "tile-tr";
  meaning.textContent = word.meaning;
  button.append(hanzi, py, meaning);
  button.setAttribute("aria-label", `${word.hanzi}, ${word.pinyin}, ${word.meaning}`);
  return button;
}

function paintTile(id) {
  const button = document.querySelector(`.tile[data-id="${id}"]`);
  if (!button) return;
  button.classList.remove("is-new", "is-learning", "is-mastered");
  button.classList.add(`is-${statusOf(id)}`);
  if (state.prefs.hideMastered && statusOf(id) === "mastered") renderMap();
}

function openInspector(id) {
  state.selectedId = id;
  document.querySelectorAll(".tile").forEach((tile) => {
    const on = Number(tile.dataset.id) === id;
    tile.classList.toggle("is-selected", on);
    tile.setAttribute("aria-pressed", String(on));
  });
  $("inspector").classList.add("is-open");
  syncScrim();
  renderInspector();
  if (window.matchMedia("(max-width: 63.99rem)").matches) {
    $("close-inspector").focus();
  }
}

function closeInspector() {
  state.selectedId = null;
  $("inspector").classList.remove("is-open");
  syncScrim();
  document.querySelectorAll(".tile.is-selected").forEach((tile) => {
    tile.classList.remove("is-selected");
    tile.setAttribute("aria-pressed", "false");
  });
  disposeWriters();
}

function renderInspector() {
  const word = state.byId.get(state.selectedId);
  const empty = $("inspector-empty");
  const body = $("inspector-body");
  if (!word) {
    empty.hidden = false;
    body.hidden = true;
    disposeWriters();
    return;
  }
  empty.hidden = true;
  body.hidden = false;
  $("detail-status").textContent = `Durum: ${STATUS_LABEL[statusOf(word.id)]}`;
  $("detail-hanzi").textContent = word.hanzi;
  $("detail-pinyin").textContent = word.pinyin;
  $("detail-meaning").textContent = word.meaning;
  $("detail-category").textContent = CATEGORY_LABEL[word.category];
  $("detail-zh").textContent = word.example_zh;
  $("detail-example-py").textContent = word.example_pinyin;
  $("detail-tr").textContent = word.example_tr;
  mountWriters(word);
  updateVoiceNote();
}

function disposeWriters() {
  state.animToken += 1;
  state.writers.forEach((writer) => {
    try {
      writer.cancelQuiz();
    } catch {
      /* writer may already be gone */
    }
  });
  state.writers = [];
  const row = $("stroke-row");
  if (row) row.replaceChildren();
}

function mountWriters(word) {
  disposeWriters();
  const note = $("stroke-note");
  const chars = Array.from(word.hanzi).filter((char) => /\p{Script=Han}/u.test(char));
  if (!chars.length) {
    note.textContent = "Bu kayıtta çizilecek karakter yok.";
    return;
  }
  if (typeof HanziWriter === "undefined") {
    note.textContent = "Çizim sırası yüklenemedi. Sayfayı bir sunucudan açıp bağlantınızı kontrol edin.";
    return;
  }
  note.textContent = "Çizgileri sırayla izleyin veya kendi elinizle deneyin. Karakter verisi ilk seferde indirilir.";
  const row = $("stroke-row");
  chars.forEach((char) => {
    const box = document.createElement("div");
    box.className = "stroke-box";
    box.dataset.char = char;
    row.append(box);
    try {
      const writer = HanziWriter.create(box, char, {
        width: 148,
        height: 148,
        padding: 8,
        showOutline: true,
        showCharacter: true,
        strokeAnimationSpeed: 1,
        delayBetweenStrokes: 180,
        strokeColor: tokenColor("--ink"),
        radicalColor: tokenColor("--learning"),
        outlineColor: tokenColor("--line"),
        drawingColor: tokenColor("--mastered"),
        highlightColor: tokenColor("--learning"),
        onLoadCharDataError() {
          box.textContent = char;
          note.textContent = `${char} için çizim verisi bulunamadı.`;
        },
      });
      state.writers.push(writer);
    } catch {
      box.textContent = char;
      note.textContent = "Çizim alanı açılamadı.";
    }
  });
}

async function animateStrokes() {
  const token = ++state.animToken;
  const writers = state.writers.slice();
  for (const writer of writers) {
    if (token !== state.animToken) return;
    try {
      writer.cancelQuiz();
      await writer.animateCharacter();
    } catch {
      $("stroke-note").textContent = "Animasyon bu karakter için oynatılamadı.";
      return;
    }
  }
}

function quizStrokes() {
  if (!state.writers.length) return;
  $("stroke-note").textContent = "Çizgileri doğru sırayla çizin. Yanlışta karakter ipucu verir.";
  state.writers.forEach((writer) => {
    try {
      writer.quiz({
        showHintAfterMisses: 2,
        onComplete() {
          $("stroke-note").textContent = "Bu karakter tamam.";
        },
      });
    } catch {
      $("stroke-note").textContent = "Yazma alıştırması başlatılamadı.";
    }
  });
}

function zhVoice() {
  if (!window.speechSynthesis) return null;
  const voices = speechSynthesis.getVoices();
  return (
    voices.find((voice) => /zh[-_]CN/i.test(voice.lang)) ||
    voices.find((voice) => /^zh/i.test(voice.lang)) ||
    null
  );
}

function updateVoiceNote() {
  const note = $("voice-note");
  if (!window.speechSynthesis) {
    note.hidden = false;
    note.textContent = "Bu tarayıcı sesli okumayı desteklemiyor.";
    return;
  }
  const voice = zhVoice();
  if (!voice && speechSynthesis.getVoices().length) {
    note.hidden = false;
    note.textContent = "Bu cihazda zh-CN sesi yok. Okuma yine de denenecek; telaffuz eksik kalabilir.";
    return;
  }
  note.hidden = true;
  note.textContent = "";
}

function speak(text) {
  if (!window.speechSynthesis) {
    updateVoiceNote();
    showBanner("Sesli okuma bu tarayıcıda yok.");
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-CN";
  const voice = zhVoice();
  if (voice) utterance.voice = voice;
  else updateVoiceNote();
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}

function currentWord() {
  return state.byId.get(state.selectedId) || null;
}

function studyWord() {
  if (!state.study || !state.study.queue.length) return null;
  return state.byId.get(state.study.queue[state.study.cursor]) || null;
}

function shuffle(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startStudy() {
  if (!state.words.length) {
    showBanner("Çalışma için words.json içinde sözcük olmalı.");
    return;
  }
  const pool = visibleWords().filter((word) => statusOf(word.id) !== "mastered");
  if (!pool.length) {
    showBanner("Bu görünümde çalışılacak sözcük kalmadı. Süzgeci genişletin veya öğrenilenleri gizlemeyi kapatın.");
    return;
  }
  showBanner("");
  state.study = {
    queue: shuffle(pool.map((word) => word.id)),
    cursor: 0,
    flipped: false,
    hint: false,
  };
  state.lastFocus = document.activeElement;
  $("study").hidden = false;
  $("study-done").hidden = true;
  $("card").hidden = false;
  $("grades").hidden = false;
  $("study-keys").hidden = false;
  document.body.classList.add("is-locked");
  renderCard();
  $("card").focus();
}

function closeStudy() {
  state.study = null;
  $("study").hidden = true;
  document.body.classList.remove("is-locked");
  renderMap();
  renderProgress();
  if (state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
}

function renderCard() {
  const session = state.study;
  if (!session) return;
  if (!session.queue.length) {
    $("card").hidden = true;
    $("grades").hidden = true;
    $("study-keys").hidden = true;
    $("study-done").hidden = false;
    $("study-count").textContent = "0 kaldı";
    $("study-finish").focus();
    return;
  }
  const word = studyWord();
  if (!word) return;
  $("card").hidden = false;
  $("grades").hidden = false;
  $("study-keys").hidden = false;
  $("study-done").hidden = true;
  $("study-count").textContent = `${session.cursor + 1} / ${session.queue.length}`;
  $("card").classList.toggle("is-flipped", session.flipped);
  $("card-hanzi").textContent = word.hanzi;
  $("card-hint").textContent = word.pinyin;
  $("card-hint").hidden = !session.hint;
  $("card-hint-toggle").setAttribute("aria-pressed", String(session.hint));
  $("card-hint-toggle").classList.toggle("is-on", session.hint);
  $("card-pinyin").textContent = word.pinyin;
  $("card-meaning").textContent = word.meaning;
  $("card-category").textContent = CATEGORY_LABEL[word.category];
  $("card-zh").textContent = word.example_zh;
  $("card-example-py").textContent = word.example_pinyin;
  $("card-tr").textContent = word.example_tr;
  syncCardFaces();
}

function syncCardFaces() {
  const flipped = Boolean(state.study && state.study.flipped);
  const front = document.querySelector(".card-front");
  const back = document.querySelector(".card-back");
  if (!front || !back) return;
  front.inert = flipped;
  back.inert = !flipped;
  front.setAttribute("aria-hidden", String(flipped));
  back.setAttribute("aria-hidden", String(!flipped));
}

function flipCard() {
  if (!state.study || !state.study.queue.length) return;
  state.study.flipped = !state.study.flipped;
  $("card").classList.toggle("is-flipped", state.study.flipped);
  syncCardFaces();
}

function grade(kind) {
  const session = state.study;
  if (!session || !session.queue.length) return;
  const id = session.queue[session.cursor];
  session.queue.splice(session.cursor, 1);
  if (session.cursor >= session.queue.length) session.cursor = 0;
  if (kind === "easy") setStatus(id, "mastered");
  else if (kind === "good") {
    setStatus(id, "learning");
    session.queue.push(id);
  } else {
    setStatus(id, "learning");
    const at = Math.min(session.cursor + 3, session.queue.length);
    session.queue.splice(at, 0, id);
    if (at <= session.cursor) session.cursor += 1;
    if (session.cursor >= session.queue.length) session.cursor = 0;
  }
  session.flipped = false;
  renderCard();
  renderMap();
}

function syncScrim() {
  const mobile = window.matchMedia("(max-width: 63.99rem)").matches;
  const open = $("inspector").classList.contains("is-open");
  $("scrim").hidden = !(mobile && open);
}

function typingTarget(event) {
  const el = event.target;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

function onKeydown(event) {
  if (event.repeat || typingTarget(event)) return;
  const studyOpen = state.study && !$("study").hidden;
  if (event.key === "Escape") {
    if (studyOpen) {
      event.preventDefault();
      closeStudy();
    } else if ($("inspector").classList.contains("is-open") && window.matchMedia("(max-width: 63.99rem)").matches) {
      closeInspector();
    } else if (!$("data-panel").hidden) {
      closeMenu();
    }
    return;
  }
  if (!studyOpen) return;
  const onControl = event.target.closest && event.target.closest("button, a");
  if (event.key === " ") {
    if (onControl) return;
    event.preventDefault();
    flipCard();
    return;
  }
  if (event.key === "1") grade("hard");
  else if (event.key === "2") grade("good");
  else if (event.key === "3") grade("easy");
  else if (event.key === "r" || event.key === "R") {
    const word = studyWord();
    if (word) speak(word.hanzi);
  }
}

function closeMenu() {
  $("data-panel").hidden = true;
  $("data-toggle").setAttribute("aria-expanded", "false");
}

function toggleMenu() {
  const panel = $("data-panel");
  const open = panel.hidden;
  panel.hidden = !open;
  $("data-toggle").setAttribute("aria-expanded", String(open));
}

function exportProgress() {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    statuses: state.statuses,
    prefs: state.prefs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "hsk1-ilerleme.json";
  link.click();
  URL.revokeObjectURL(link.href);
  closeMenu();
}

function importProgress(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      const source = data && data.statuses && typeof data.statuses === "object" ? data.statuses : data;
      if (!source || typeof source !== "object" || Array.isArray(source)) {
        throw new Error("format");
      }
      const next = {};
      Object.entries(source).forEach(([id, status]) => {
        if (status === "learning" || status === "mastered" || status === "new") {
          if (status !== "new") next[String(id)] = status;
        }
      });
      if (!window.confirm("Mevcut ilerleme bu dosyayla değiştirilsin mi?")) return;
      state.statuses = next;
      saveStatuses();
      if (data.prefs && typeof data.prefs === "object") {
        state.prefs = {
          showPinyin: data.prefs.showPinyin !== false,
          hideMastered: Boolean(data.prefs.hideMastered),
          category: ["all", ...CATEGORIES].includes(data.prefs.category) ? data.prefs.category : "all",
        };
        savePrefs();
        applyPrefsToControls();
      }
      renderMap();
      renderProgress();
      renderInspector();
      showBanner("İlerleme içe aktarıldı.");
    } catch {
      showBanner("Bu dosya okunamadı. Dışa aktarılmış bir ilerleme JSON’u seçin.");
    }
  };
  reader.readAsText(file);
}

function resetProgress() {
  if (!window.confirm("Tüm ilerleme silinsin mi? Sözcükler durur, yalnız yeni, öğreniliyor ve öğrenildi işaretleri silinir.")) return;
  state.statuses = {};
  saveStatuses();
  renderMap();
  renderProgress();
  renderInspector();
  closeMenu();
  showBanner("İlerleme sıfırlandı.");
}

function bind() {
  $("search").addEventListener("input", (event) => {
    state.query = event.target.value;
    renderMap();
  });
  $("filters").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-category]");
    if (!chip) return;
    state.prefs.category = chip.dataset.category;
    savePrefs();
    applyPrefsToControls();
    renderMap();
  });
  $("toggle-pinyin").addEventListener("click", () => {
    state.prefs.showPinyin = !state.prefs.showPinyin;
    savePrefs();
    applyPrefsToControls();
  });
  $("toggle-mastered").addEventListener("click", () => {
    state.prefs.hideMastered = !state.prefs.hideMastered;
    savePrefs();
    applyPrefsToControls();
    renderMap();
  });
  $("start-study").addEventListener("click", startStudy);
  $("harita").addEventListener("click", (event) => {
    const tile = event.target.closest(".tile");
    if (!tile) return;
    openInspector(Number(tile.dataset.id));
  });
  $("close-inspector").addEventListener("click", closeInspector);
  $("scrim").addEventListener("click", closeInspector);
  $("speak-word").addEventListener("click", () => {
    const word = currentWord();
    if (word) speak(word.hanzi);
  });
  $("speak-example").addEventListener("click", () => {
    const word = currentWord();
    if (word) speak(word.example_zh);
  });
  $("animate-strokes").addEventListener("click", animateStrokes);
  $("quiz-strokes").addEventListener("click", quizStrokes);
  $("reset-strokes").addEventListener("click", () => {
    if (state.selectedId) mountWriters(state.byId.get(state.selectedId));
  });
  $("card").addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    flipCard();
  });
  $("card-speak").addEventListener("click", (event) => {
    event.stopPropagation();
    const word = studyWord();
    if (word) speak(word.hanzi);
  });
  $("card-speak-example").addEventListener("click", (event) => {
    event.stopPropagation();
    const word = studyWord();
    if (word) speak(word.example_zh);
  });
  $("card-hint-toggle").addEventListener("click", (event) => {
    event.stopPropagation();
    if (!state.study) return;
    state.study.hint = !state.study.hint;
    renderCard();
  });
  $("grade-hard").addEventListener("click", () => grade("hard"));
  $("grade-good").addEventListener("click", () => grade("good"));
  $("grade-easy").addEventListener("click", () => grade("easy"));
  $("close-study").addEventListener("click", closeStudy);
  $("study-finish").addEventListener("click", closeStudy);
  $("data-toggle").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMenu();
  });
  $("export-progress").addEventListener("click", exportProgress);
  $("import-progress").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (file) importProgress(file);
    closeMenu();
  });
  $("reset-progress").addEventListener("click", resetProgress);
  document.addEventListener("click", (event) => {
    if (!$("data-panel").hidden && !event.target.closest(".menu")) closeMenu();
  });
  document.addEventListener("keydown", onKeydown);
  if (window.speechSynthesis) {
    speechSynthesis.addEventListener("voiceschanged", updateVoiceNote);
  }
  window.matchMedia("(max-width: 63.99rem)").addEventListener("change", syncScrim);
}

async function boot() {
  loadStorage();
  applyPrefsToControls();
  bind();
  if (location.protocol === "file:") {
    $("skeleton").remove();
    showBanner("words.json, file:// ile tarayıcı güvenliği yüzünden okunamıyor. Bu klasörde python3 -m http.server 8765 çalıştırıp http://localhost:8765 adresini açın.");
    $("harita").append(emptyBlock(
      "Liste açılamadı",
      "Dosyayı doğrudan açmak fetch isteğini keser. Kısa bir yerel sunucu words.json dosyasını uygulamaya verir."
    ));
    renderProgress();
    return;
  }
  try {
    const response = await fetch("./words.json", { cache: "no-store" });
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("array");
    const dropped = data.filter((word) => !validWord(word));
    state.words = data.filter(validWord);
    state.byId = new Map(state.words.map((word) => [word.id, word]));
    if (dropped.length) {
      showBanner(`${dropped.length} kayıt atlandı. Her sözcükte id, hanzi, pinyin, meaning, category, example_zh, example_pinyin ve example_tr dolu olmalı.`);
    }
  } catch {
    $("skeleton").remove();
    showBanner("words.json okunamadı. Dosyanın index.html ile aynı klasörde ve geçerli bir JSON dizisi olduğundan emin olun.");
    $("harita").append(emptyBlock(
      "Liste yüklenemedi",
      "Sunucuyu bu klasörden çalıştırın ki fetch('./words.json') isteği tamamlanabilsin."
    ));
    renderProgress();
    return;
  }
  $("skeleton").remove();
  renderProgress();
  renderMap();
  updateVoiceNote();
}

boot();
