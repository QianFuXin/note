const STORAGE_KEY = "atelier-editor-draft";
const AUTOSAVE_MS = 15000;
const DEFAULT_TITLE = "未命名文档";
const WELCOME_DELTA = {
    ops: [
        { insert: "欢迎来到 Atelier Editor", attributes: { header: 2 } },
        { insert: "\n它是一版围绕可读性、结构和体验重新整理过的 Quill 编辑器。\n\n" },
        { insert: "这次重构做了什么？\n", attributes: { header: 3 } },
        { insert: "界面层", attributes: { bold: true } },
        { insert: "：重新设计信息层级，分出侧边状态区和主编辑区。\n" },
        { insert: "功能层", attributes: { bold: true } },
        { insert: "：支持草稿保存、JSON/HTML 导入导出、快捷键和统计信息。\n" },
        { insert: "逻辑层", attributes: { bold: true } },
        { insert: "：把状态、渲染、存储和文件处理拆成独立函数。\n\n开始写作吧。\n" }
    ]
};

const state = {
    exportType: "json",
    autosaveTimer: null,
    countdownTimer: null,
    lastSavedAt: null,
    hasUnsavedChanges: false,
    countdown: Math.floor(AUTOSAVE_MS / 1000)
};

const elements = {
    documentTitle: document.getElementById("documentTitle"),
    saveStatus: document.getElementById("saveStatus"),
    lastSavedText: document.getElementById("lastSavedText"),
    currentFormatText: document.getElementById("currentFormatText"),
    wordCount: document.getElementById("wordCount"),
    readingTime: document.getElementById("readingTime"),
    paragraphCount: document.getElementById("paragraphCount"),
    charCount: document.getElementById("charCount"),
    autosaveCountdown: document.getElementById("autosaveCountdown"),
    footerNote: document.getElementById("footerNote"),
    fileInput: document.getElementById("fileInput"),
    exportModal: document.getElementById("exportModal"),
    exportDescription: document.getElementById("exportDescription"),
    exportFileName: document.getElementById("exportFileName"),
    toast: document.getElementById("toast"),
    saveDraftButton: document.getElementById("saveDraftButton"),
    quickSaveButton: document.getElementById("quickSaveButton"),
    exportJsonButton: document.getElementById("exportJsonButton"),
    exportHtmlButton: document.getElementById("exportHtmlButton"),
    openJsonExportButton: document.getElementById("openJsonExportButton"),
    openHtmlExportButton: document.getElementById("openHtmlExportButton"),
    importButton: document.getElementById("importButton"),
    loadFileButton: document.getElementById("loadFileButton"),
    clearButton: document.getElementById("clearButton"),
    cancelExportButton: document.getElementById("cancelExportButton"),
    confirmExportButton: document.getElementById("confirmExportButton")
};

const quill = new Quill("#editor", {
    theme: "snow",
    placeholder: "从这里开始输入你的内容...",
    modules: {
        toolbar: [
            [{ header: [1, 2, 3, false] }],
            ["bold", "italic", "underline", "strike"],
            [{ color: [] }, { background: [] }],
            [{ list: "ordered" }, { list: "bullet" }],
            [{ align: [] }],
            ["blockquote", "code-block"],
            ["link", "image"],
            ["clean"]
        ]
    }
});

function initializeApp() {
    bindEvents();
    restoreDraftOrSeed();
    renderMetrics();
    renderSaveState();
    startAutosaveLoop();
}

function bindEvents() {
    quill.on("text-change", handleEditorChange);
    elements.documentTitle.addEventListener("input", handleEditorChange);
    elements.saveDraftButton.addEventListener("click", () => saveDraft(true));
    elements.quickSaveButton.addEventListener("click", () => saveDraft(true));
    elements.exportJsonButton.addEventListener("click", () => openExportModal("json"));
    elements.exportHtmlButton.addEventListener("click", () => openExportModal("html"));
    elements.openJsonExportButton.addEventListener("click", () => openExportModal("json"));
    elements.openHtmlExportButton.addEventListener("click", () => openExportModal("html"));
    elements.importButton.addEventListener("click", () => elements.fileInput.click());
    elements.loadFileButton.addEventListener("click", () => elements.fileInput.click());
    elements.clearButton.addEventListener("click", clearDraft);
    elements.fileInput.addEventListener("change", importFile);
    elements.cancelExportButton.addEventListener("click", closeExportModal);
    elements.confirmExportButton.addEventListener("click", confirmExport);
    elements.exportModal.addEventListener("click", (event) => {
        if (event.target === elements.exportModal) {
            closeExportModal();
        }
    });
    elements.exportFileName.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            confirmExport();
        }
    });
    document.addEventListener("keydown", (event) => {
        const isSaveShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s";
        if (isSaveShortcut) {
            event.preventDefault();
            saveDraft(true);
        }
    });
    window.addEventListener("beforeunload", () => {
        if (state.hasUnsavedChanges) {
            saveDraft(false);
        }
    });
}

function restoreDraftOrSeed() {
    const restored = restoreDraft();
    if (!restored) {
        quill.setContents(WELCOME_DELTA);
        markDirty();
    }
}

function restoreDraft() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
            return false;
        }

        const draft = JSON.parse(raw);
        if (!draft || !draft.delta) {
            return false;
        }

        quill.setContents(draft.delta);
        elements.documentTitle.value = draft.title || DEFAULT_TITLE;
        state.lastSavedAt = draft.timestamp || null;
        state.hasUnsavedChanges = false;
        renderSaveState();
        renderMetrics();
        updateFormatText("草稿恢复");
        showToast("已恢复上次草稿", "success");
        return true;
    } catch (error) {
        console.error("恢复草稿失败", error);
        showToast("草稿恢复失败，已加载默认内容", "error");
        return false;
    }
}

function handleEditorChange() {
    markDirty();
    renderMetrics();
    resetAutosaveLoop();
}

function markDirty() {
    state.hasUnsavedChanges = true;
    renderSaveState("编辑中，等待自动保存");
}

function renderSaveState(overrideText) {
    const hasChanges = state.hasUnsavedChanges;
    elements.saveStatus.textContent = overrideText || (hasChanges ? "存在未保存更改" : "已保存到本地草稿");
    elements.saveStatus.classList.toggle("is-dirty", hasChanges);
    elements.lastSavedText.textContent = state.lastSavedAt ? formatTimestamp(state.lastSavedAt) : "尚未保存";
}

function renderMetrics() {
    const plainText = quill.getText().replace(/\n/g, " ").trim();
    const charTotal = plainText.length;
    const words = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
    const paragraphs = quill.getText().split("\n").filter((line) => line.trim().length > 0).length;
    const readMinutes = Math.max(0, Math.ceil(charTotal / 300));

    elements.wordCount.textContent = String(words);
    elements.readingTime.textContent = String(readMinutes);
    elements.paragraphCount.textContent = `段落 ${paragraphs}`;
    elements.charCount.textContent = `字符 ${charTotal}`;
}

function startAutosaveLoop() {
    resetAutosaveLoop();
    state.countdownTimer = window.setInterval(() => {
        state.countdown = state.countdown <= 1 ? Math.floor(AUTOSAVE_MS / 1000) : state.countdown - 1;
        renderCountdown();
    }, 1000);
    renderCountdown();
}

function resetAutosaveLoop() {
    if (state.autosaveTimer) {
        window.clearTimeout(state.autosaveTimer);
    }
    state.countdown = Math.floor(AUTOSAVE_MS / 1000);
    renderCountdown();
    state.autosaveTimer = window.setTimeout(() => {
        saveDraft(false);
    }, AUTOSAVE_MS);
}

function renderCountdown() {
    elements.autosaveCountdown.textContent = `下次自动保存 ${state.countdown}s`;
}

function buildDraftPayload() {
    return {
        title: sanitizeFileName(elements.documentTitle.value.trim()) || DEFAULT_TITLE,
        delta: quill.getContents(),
        html: quill.root.innerHTML,
        timestamp: new Date().toISOString()
    };
}

function saveDraft(showFeedback) {
    if (!state.hasUnsavedChanges && !showFeedback) {
        return;
    }

    try {
        const payload = buildDraftPayload();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        state.lastSavedAt = payload.timestamp;
        state.hasUnsavedChanges = false;
        updateFormatText("本地草稿");
        renderSaveState(showFeedback ? "草稿已保存" : undefined);
        elements.footerNote.textContent = "草稿已同步到当前浏览器的本地存储。";
        if (showFeedback) {
            showToast("草稿保存成功", "success");
        }
    } catch (error) {
        console.error("保存草稿失败", error);
        renderSaveState("保存失败，请检查浏览器存储权限");
        elements.saveStatus.classList.add("is-dirty");
        showToast("保存草稿失败", "error");
    }
}

function clearDraft() {
    const shouldClear = window.confirm("确定要清空当前内容并删除本地草稿吗？此操作不可撤销。");
    if (!shouldClear) {
        return;
    }

    localStorage.removeItem(STORAGE_KEY);
    elements.documentTitle.value = DEFAULT_TITLE;
    quill.setText("");
    state.lastSavedAt = null;
    state.hasUnsavedChanges = false;
    updateFormatText("空白文档");
    renderMetrics();
    renderSaveState("已清空草稿");
    showToast("草稿已清空", "success");
    resetAutosaveLoop();
}

function importFile(event) {
    const [file] = event.target.files;
    if (!file) {
        return;
    }

    const reader = new FileReader();
    reader.onload = (loadEvent) => {
        try {
            const content = String(loadEvent.target.result || "");
            const fileName = file.name.replace(/\.[^.]+$/, "") || DEFAULT_TITLE;
            elements.documentTitle.value = fileName;

            if (file.name.toLowerCase().endsWith(".json")) {
                importJson(content);
            } else {
                importHtml(content);
            }

            state.hasUnsavedChanges = true;
            updateFormatText(file.name.toLowerCase().endsWith(".json") ? "JSON 导入" : "HTML 导入");
            renderMetrics();
            renderSaveState("文件已导入，等待保存");
            showToast("文档导入成功", "success");
            resetAutosaveLoop();
        } catch (error) {
            console.error("导入失败", error);
            showToast("导入失败，文件格式不正确", "error");
        } finally {
            event.target.value = "";
        }
    };
    reader.readAsText(file);
}

function importJson(content) {
    const parsed = JSON.parse(content);
    if (!parsed.delta) {
        throw new Error("Invalid delta");
    }
    quill.setContents(parsed.delta);
    if (parsed.title) {
        elements.documentTitle.value = parsed.title;
    }
}

function importHtml(content) {
    const delta = quill.clipboard.convert({ html: content });
    quill.setContents(delta);
}

function openExportModal(type) {
    state.exportType = type;
    const defaultName = createDefaultFileName();
    elements.exportDescription.textContent = type === "json"
        ? "导出完整编辑数据，方便后续再次导入。"
        : "导出为可直接打开的静态 HTML 页面。";
    elements.exportFileName.value = defaultName;
    elements.exportModal.classList.add("show");
    elements.exportModal.setAttribute("aria-hidden", "false");
    elements.exportFileName.focus();
    elements.exportFileName.select();
}

function closeExportModal() {
    elements.exportModal.classList.remove("show");
    elements.exportModal.setAttribute("aria-hidden", "true");
}

function confirmExport() {
    const fileName = sanitizeFileName(elements.exportFileName.value.trim()) || createDefaultFileName();
    closeExportModal();
    if (state.exportType === "json") {
        downloadJson(fileName);
        return;
    }
    downloadHtml(fileName);
}

function downloadJson(fileName) {
    const payload = buildDraftPayload();
    downloadFile(`${fileName}.json`, JSON.stringify(payload, null, 2), "application/json");
    updateFormatText("JSON 导出");
    showToast("JSON 导出成功", "success");
}

function downloadHtml(fileName) {
    const html = createStandaloneHtml(fileName);
    downloadFile(`${fileName}.html`, html, "text/html");
    updateFormatText("HTML 导出");
    showToast("HTML 导出成功", "success");
}

function createStandaloneHtml(fileName) {
    const safeTitle = escapeHtml(fileName);
    const contentHtml = quill.root.innerHTML;
    return [
        "<!DOCTYPE html>",
        "<html lang=\"zh-CN\">",
        "<head>",
        "    <meta charset=\"UTF-8\">",
        "    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">",
        `    <title>${safeTitle}</title>`,
        "    <style>",
        "        body {",
        "            max-width: 860px;",
        "            margin: 0 auto;",
        "            padding: 40px 20px 80px;",
        "            color: #221d18;",
        "            line-height: 1.8;",
        "            font-family: \"Segoe UI\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif;",
        "            background: linear-gradient(180deg, #fffaf3, #f6ede1);",
        "        }",
        "        article {",
        "            padding: 32px;",
        "            border-radius: 24px;",
        "            background: rgba(255,255,255,0.8);",
        "            border: 1px solid rgba(69,53,38,0.12);",
        "            box-shadow: 0 20px 60px rgba(68,44,24,0.08);",
        "        }",
        "        h1, h2, h3 { font-family: Georgia, \"Times New Roman\", \"Songti SC\", serif; }",
        "        pre {",
        "            padding: 16px;",
        "            overflow-x: auto;",
        "            border-radius: 16px;",
        "            background: #f2ece3;",
        "        }",
        "        code {",
        "            padding: 2px 6px;",
        "            border-radius: 6px;",
        "            background: #f2ece3;",
        "        }",
        "        blockquote {",
        "            margin: 0;",
        "            padding-left: 18px;",
        "            border-left: 4px solid #b65a34;",
        "            color: #6b5f54;",
        "        }",
        "        img { max-width: 100%; height: auto; }",
        "    </style>",
        "</head>",
        "<body>",
        "    <article>",
        `        <h1>${safeTitle}</h1>`,
        `        ${contentHtml}`,
        "    </article>",
        "</body>",
        "</html>"
    ].join("\n");
}

function downloadFile(fileName, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
}

function updateFormatText(text) {
    elements.currentFormatText.textContent = text;
}

function createDefaultFileName() {
    const base = sanitizeFileName(elements.documentTitle.value.trim()) || "document";
    const now = new Date();
    const date = now.toISOString().slice(0, 10).replace(/-/g, "");
    const time = now.toTimeString().slice(0, 5).replace(":", "");
    return `${base}_${date}_${time}`;
}

function sanitizeFileName(value) {
    return value.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

function formatTimestamp(timestamp) {
    const date = new Date(timestamp);
    return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    }).format(date);
}

function escapeHtml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

let toastTimer = null;
function showToast(message, type) {
    window.clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.className = `toast ${type} show`;
    toastTimer = window.setTimeout(() => {
        elements.toast.className = "toast";
    }, 2600);
}

initializeApp();
