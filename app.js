(function () {
  const bank = (window.QUESTION_BANK || []).map((item, index) => ({
    ...item,
    key: `${String(item.id).trim()}-${index}`,
    displayId: String(item.id).trim().padStart(2, "0"),
    originalIndex: index + 1
  }));

  const stateKey = "director-practice-state-v1";
  const state = loadState();
  let current = bank[0];
  let recorder = null;
  let chunks = [];
  let recognition = null;
  let deferredInstall = null;

  const $ = id => document.getElementById(id);
  const els = {
    installBtn: $("installBtn"),
    questionNo: $("questionNo"),
    sourceTag: $("sourceTag"),
    questionText: $("questionText"),
    randomBtn: $("randomBtn"),
    weakBtn: $("weakBtn"),
    tensWheel: $("tensWheel"),
    onesWheel: $("onesWheel"),
    goQuestionBtn: $("goQuestionBtn"),
    totalCount: $("totalCount"),
    weakCount: $("weakCount"),
    recordBtn: $("recordBtn"),
    playBtn: $("playBtn"),
    scoreBtn: $("scoreBtn"),
    answerAudio: $("answerAudio"),
    transcript: $("transcript"),
    speechHint: $("speechHint"),
    feedbackPanel: $("feedbackPanel"),
    scoreValue: $("scoreValue"),
    suggestions: $("suggestions"),
    outlineTab: $("outlineTab"),
    answerTab: $("answerTab"),
    weakTab: $("weakTab"),
    outlineView: $("outlineView"),
    answerView: $("answerView"),
    weakView: $("weakView")
  };

  init();

  function init() {
    fillWheels();
    bindEvents();
    setupSpeech();
    updateStats();
    setQuestion(bank.find(q => q.displayId === "01") || bank[0]);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      deferredInstall = event;
      els.installBtn.hidden = false;
    });
  }

  function bindEvents() {
    els.installBtn.addEventListener("click", async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      els.installBtn.hidden = true;
    });

    els.randomBtn.addEventListener("click", () => setQuestion(weightedRandom(bank)));
    els.weakBtn.addEventListener("click", () => {
      const weak = getWeakQuestions();
      setQuestion(weightedRandom(weak.length ? weak : bank));
    });
    els.goQuestionBtn.addEventListener("click", selectByWheel);
    els.recordBtn.addEventListener("click", toggleRecording);
    els.playBtn.addEventListener("click", () => els.answerAudio.play());
    els.scoreBtn.addEventListener("click", scoreCurrentAnswer);
    els.outlineTab.addEventListener("click", () => showTab("outline"));
    els.answerTab.addEventListener("click", () => showTab("answer"));
    els.weakTab.addEventListener("click", () => showTab("weak"));
  }

  function fillWheels() {
    for (let i = 0; i <= 9; i++) {
      const a = document.createElement("option");
      const b = document.createElement("option");
      a.value = b.value = String(i);
      a.textContent = b.textContent = String(i);
      els.tensWheel.appendChild(a);
      els.onesWheel.appendChild(b);
    }
  }

  function setQuestion(question) {
    current = question;
    const answer = getAnswer(question);
    els.questionNo.textContent = `題號 ${question.displayId}`;
    els.sourceTag.textContent = question.answer ? "原始擬答" : "AI建議擬答";
    els.questionText.textContent = question.question;
    els.tensWheel.value = question.displayId.slice(-2, -1);
    els.onesWheel.value = question.displayId.slice(-1);
    els.transcript.value = "";
    els.feedbackPanel.hidden = true;
    els.answerAudio.hidden = true;
    els.playBtn.disabled = true;
    renderOutline(question, answer);
    renderAnswer(question, answer);
    renderWeakList();
    showTab("outline");
  }

  function selectByWheel() {
    const target = `${els.tensWheel.value}${els.onesWheel.value}`;
    const found = bank.find(q => q.displayId.slice(-2) === target);
    if (found) {
      setQuestion(found);
    } else {
      els.questionText.textContent = `題號 ${target} 目前沒有資料，請改選其他題號。`;
    }
  }

  async function toggleRecording() {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      stopSpeech();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => chunks.push(event.data);
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: "audio/webm" });
        els.answerAudio.src = URL.createObjectURL(blob);
        els.answerAudio.hidden = false;
        els.playBtn.disabled = false;
        stream.getTracks().forEach(track => track.stop());
        els.recordBtn.textContent = "● 開始錄音";
      };
      recorder.start();
      els.recordBtn.textContent = "■ 停止錄音";
      startSpeech();
    } catch (error) {
      els.speechHint.textContent = "無法啟用麥克風。手機瀏覽器通常需要 HTTPS 或 localhost，請確認已允許麥克風權限。";
    }
  }

  function setupSpeech() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      els.speechHint.textContent = "此瀏覽器沒有語音轉文字功能；錄音仍可播放，評分時可手動輸入回答文字。";
      return;
    }

    recognition = new SpeechRecognition();
    recognition.lang = "zh-TW";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = event => {
      let text = "";
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript;
      }
      els.transcript.value = text.trim();
    };
    recognition.onerror = () => {
      els.speechHint.textContent = "語音辨識暫時不可用；你仍可播放錄音後手動輸入文字再評分。";
    };
    els.speechHint.textContent = "錄音時會同步嘗試語音轉文字；iPhone/Android 支援度依瀏覽器而不同。";
  }

  function startSpeech() {
    if (!recognition) return;
    try { recognition.start(); } catch (_) {}
  }

  function stopSpeech() {
    if (!recognition) return;
    try { recognition.stop(); } catch (_) {}
  }

  function scoreCurrentAnswer() {
    const answer = getAnswer(current);
    const result = evaluate(els.transcript.value, answer, current.question);
    els.scoreValue.textContent = result.score;
    els.suggestions.innerHTML = result.suggestions.map(item => `<li>${escapeHtml(item)}</li>`).join("");
    els.feedbackPanel.hidden = false;

    const record = state.history[current.key] || { attempts: 0, weak: 0, best: 0 };
    record.attempts += 1;
    record.best = Math.max(record.best, result.score);
    if (result.score < 70) record.weak += 1;
    if (result.score >= 82 && record.weak > 0) record.weak -= 1;
    state.history[current.key] = record;
    saveState();
    updateStats();
    renderWeakList();
  }

  function evaluate(transcript, answer, question) {
    const spoken = normalize(transcript);
    const answerTokens = keywords(answer + question);
    const spokenTokens = new Set(keywords(spoken));
    const hit = answerTokens.filter(token => spokenTokens.has(token));
    const coverage = answerTokens.length ? hit.length / answerTokens.length : 0;
    const lengthScore = Math.min(1, spoken.length / 180);
    const hasStructure = /第一|第二|第三|首先|其次|最後|一、|二、|三、/.test(transcript);
    const hasOpening = /各位|大家好|早安|媒體|家長|老師|同學/.test(transcript);
    const hasClosing = /謝謝|感謝|祝福|平安|順利/.test(transcript);
    const roleHit = roleWords(question).some(word => spoken.includes(word));
    const score = Math.round(
      coverage * 46 +
      lengthScore * 18 +
      (hasStructure ? 14 : 0) +
      (hasOpening ? 8 : 0) +
      (hasClosing ? 8 : 0) +
      (roleHit ? 6 : 0)
    );

    const suggestions = [];
    if (!transcript.trim()) suggestions.push("目前沒有文字稿；請使用語音辨識或手動輸入回答內容，再進行比對。");
    if (coverage < .45) suggestions.push("關鍵內容偏少，請補上題目中的對象、事件、處理作為與後續承諾。");
    if (!hasStructure) suggestions.push("建議用倒金字塔：先說結論，再用第一、第二、第三列出重點。");
    if (!hasOpening) suggestions.push("開場可先明確稱呼聽眾與表達立場，讓回答更像正式致詞或媒體說明。");
    if (!hasClosing) suggestions.push("結尾請收束成感謝、祝福、承諾或呼籲，避免突然中斷。");
    if (spoken.length < 160) suggestions.push("回答略短，正式口試可再增加一到兩個具體作為。");
    if (score >= 82) suggestions.push("整體完整度佳；下一輪可練習語速、停頓與眼神感。");
    return { score: Math.max(0, Math.min(100, score)), suggestions };
  }

  function renderOutline(question, answer) {
    const outline = buildOutline(question, answer);
    els.outlineView.innerHTML = `<ol class="outline-list">${outline.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ol>`;
  }

  function renderAnswer(question, answer) {
    const label = question.answer ? "原始擬答" : "AI建議擬答";
    els.answerView.innerHTML = `<p class="hint">${label}，可依個人學校名稱、職稱與活動情境微調。</p><div class="answer-block">${escapeHtml(answer)}</div>`;
  }

  function buildOutline(question, answer) {
    const sentences = answer.split(/[。！？；]/).map(s => s.trim()).filter(Boolean);
    const audience = inferAudience(question.question);
    const actionWords = sentences.filter(s => /第一|第二|第三|首先|同時|此外|最後|啟動|提供|加強|感謝|祝福|通報|輔導|檢視|合作/.test(s));
    const keyActions = actionWords.slice(0, 4);
    const outline = [
      `先破題：向${audience}問候，直接點出本題核心立場。`,
      `結論先行：用一句話說明學校會以「學生最佳利益、安全、關懷、依法行政」處理。`
    ];
    keyActions.forEach((item, index) => {
      outline.push(`第${index + 1}點：${cleanMarkdown(item).slice(0, 72)}。`);
    });
    outline.push("收束：感謝各方支持，重申承諾，留下穩定、負責、可合作的印象。");
    return outline;
  }

  function getAnswer(question) {
    return question.answer && question.answer.trim()
      ? cleanMarkdown(question.answer)
      : generateAnswer(question.question);
  }

  function generateAnswer(question) {
    const audience = inferAudience(question);
    const role = roleWords(question)[0] || "主任";
    const isMedia = question.includes("媒體") || question.includes("新聞發言人");
    if (isMedia) {
      return `各位媒體朋友、關心學校的家長與社會大眾，大家好。我是學校${role}。針對本案，學校的立場很清楚：學生安全與權益優先，依法啟動程序，並以公開、負責、保密的原則妥善處理。

第一，立即處置與通報。事件發生或接獲反映後，學校會第一時間確認學生身心狀況，必要時送醫或提供保護措施，並依規定完成校安及相關法定通報。

第二，啟動調查與輔導。學校會釐清事實、保全資料、訪談相關人員，並同步提供當事學生、班級與教師必要的心理支持、學習協助及安全安置。

第三，檢討預防與持續溝通。後續將檢視校園安全、行政流程與教育宣導，建立改善措施，並在尊重未成年學生隱私與程序正義的前提下，持續向家長及主管機關說明。

最後，學校會以學生最佳利益為核心，勇於承擔應負責任，也懇請各界避免揣測與轉傳個資，讓孩子能在安全、穩定的環境中復原與學習。謝謝大家。`;
    }

    return `各位${audience}，大家好。我是學校${role}。今天很高興代表學校，針對「${question.replace(/^您是[^，]+，?/, "").replace(/請|於|向/g, "").slice(0, 36)}」和大家分享。

首先，這件事最重要的意義，是讓我們共同看見孩子的需要，並把學校教育、家庭支持與社區資源連結起來。學校會以學生學習、安全與健康成長為核心，穩定推動相關工作。

第二，學校會有具體作法。包含事前充分規劃、過程中清楚分工、活動或宣導時重視學生參與，並透過教師、家長與行政團隊合作，讓每一項措施真正落實在孩子身上。

第三，期待大家一起支持。教育不是單一處室能完成的工作，需要親師生共同理解、彼此提醒，也需要每一位夥伴在自己的位置上盡一份心力。

最後，感謝各位的參與與協助。相信在大家共同努力下，我們一定能營造更安全、友善、有效能的學習環境，陪伴孩子健康、自信地成長。謝謝大家。`;
  }

  function renderWeakList() {
    const weak = getWeakQuestions();
    if (!weak.length) {
      els.weakView.innerHTML = `<p class="hint">目前還沒有弱題。低於 70 分的題目會自動記錄，之後「加強弱題」會優先抽到。</p>`;
      return;
    }
    els.weakView.innerHTML = weak.map(q => {
      const record = state.history[q.key];
      return `<div class="weak-item"><div><p>題號 ${escapeHtml(q.displayId)}：${escapeHtml(q.question)}</p><small>練習 ${record.attempts} 次，弱題紀錄 ${record.weak} 次，最佳 ${record.best} 分</small></div><button type="button" data-key="${escapeHtml(q.key)}">練這題</button></div>`;
    }).join("");
    els.weakView.querySelectorAll("button[data-key]").forEach(button => {
      button.addEventListener("click", () => {
        const q = bank.find(item => item.key === button.dataset.key);
        if (q) setQuestion(q);
      });
    });
  }

  function showTab(name) {
    const map = {
      outline: [els.outlineTab, els.outlineView],
      answer: [els.answerTab, els.answerView],
      weak: [els.weakTab, els.weakView]
    };
    Object.entries(map).forEach(([key, pair]) => {
      pair[0].classList.toggle("active", key === name);
      pair[1].hidden = key !== name;
    });
  }

  function updateStats() {
    els.totalCount.textContent = `${bank.length} 題`;
    els.weakCount.textContent = `${getWeakQuestions().length} 弱題`;
  }

  function getWeakQuestions() {
    return bank.filter(q => (state.history[q.key]?.weak || 0) > 0);
  }

  function weightedRandom(items) {
    const weighted = [];
    items.forEach(item => {
      const weak = state.history[item.key]?.weak || 0;
      const times = Math.max(1, 1 + weak * 3);
      for (let i = 0; i < times; i++) weighted.push(item);
    });
    return weighted[Math.floor(Math.random() * weighted.length)] || bank[0];
  }

  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(stateKey)) || { history: {} };
    } catch (_) {
      return { history: {} };
    }
  }

  function saveState() {
    localStorage.setItem(stateKey, JSON.stringify(state));
  }

  function inferAudience(question) {
    if (question.includes("媒體")) return "媒體朋友";
    if (question.includes("家長")) return "家長代表與家長們";
    if (question.includes("教師") || question.includes("老師")) return "老師們";
    if (question.includes("師生")) return "老師、同學們";
    if (question.includes("志工")) return "志工夥伴們";
    if (question.includes("學生")) return "同學們";
    if (question.includes("校友")) return "校友先進";
    return "貴賓、老師、家長與同學";
  }

  function roleWords(question) {
    const roles = ["教務主任", "學務主任", "輔導主任", "總務主任", "新聞發言人", "主任"];
    return roles.filter(role => question.includes(role));
  }

  function keywords(text) {
    const source = normalize(text);
    const matches = source.match(/[\u4e00-\u9fa5]{2,6}|[a-zA-Z0-9]{2,}/g) || [];
    const stop = new Set(["各位", "大家", "學校", "學生", "孩子", "我們", "今天", "主任", "代表", "謝謝", "最後", "首先", "第二", "第三"]);
    return [...new Set(matches.filter(word => !stop.has(word) && word.length >= 2))].slice(0, 34);
  }

  function normalize(text) {
    return cleanMarkdown(text).replace(/\s+/g, "");
  }

  function cleanMarkdown(text) {
    return String(text || "")
      .replace(/\*\*/g, "")
      .replace(/\\&/g, "&")
      .replace(/\\\./g, ".")
      .replace(/[\u200b\u000b]/g, "")
      .trim();
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
})();
