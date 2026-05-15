(() => {
  const API_BASE = "https://apvd.trycloudflare.com";
  const API = {
    models: `${API_BASE}/models`,
    train: `${API_BASE}/train`,
    generate: `${API_BASE}/generate`,
    gallery: `${API_BASE}/gallery`,
    share: `${API_BASE}/share`,
  };

  const presets = window.APVD_PRESETS || {};

  const els = {
    devicePill: document.querySelector("#devicePill"),
    trainForm: document.querySelector("#trainForm"),
    datasetInput: document.querySelector("#datasetInput"),
    datasetName: document.querySelector("#datasetName"),
    dropzone: document.querySelector("#dropzone"),
    trainBtn: document.querySelector("#trainBtn"),
    trainState: document.querySelector("#trainState"),
    trainProgress: document.querySelector("#trainProgress"),
    trainMessage: document.querySelector("#trainMessage"),
    generateForm: document.querySelector("#generateForm"),
    generateBtn: document.querySelector("#generateBtn"),
    generateMessage: document.querySelector("#generateMessage"),
    modelSelect: document.querySelector("#modelSelect"),
    refreshModels: document.querySelector("#refreshModels"),
    activeModelName: document.querySelector("#activeModelName"),
    lastSeed: document.querySelector("#lastSeed"),
    personality: document.querySelector("#personality"),
    intensity: document.querySelector("#intensity"),
    intensityValue: document.querySelector("#intensityValue"),
    iterations: document.querySelector("#iterations"),
    useDiffusion: document.querySelector("#useDiffusion"),
    diffusionSteps: document.querySelector("#diffusionSteps"),
    diffusionStrength: document.querySelector("#diffusionStrength"),
    strengthValue: document.querySelector("#strengthValue"),
    outputGrid: document.querySelector("#outputGrid"),
    shareBtn: document.querySelector("#shareBtn"),
    shareTitle: document.querySelector("#shareTitle"),
    prompt: document.querySelector("#prompt"),
    galleryGrid: document.querySelector("#galleryGrid"),
    refreshGallery: document.querySelector("#refreshGallery"),
    canvas: document.querySelector("#latentCanvas"),
  };

  let models = [];
  let selectedOutput = null;
  let lastSettings = {};
  let trainProgressTimer = null;

  function setText(node, text) {
    if (node) node.textContent = text;
  }

  function setMessage(node, text, isError = false) {
    if (!node) return;
    node.textContent = text;
    node.style.color = isError ? "var(--red)" : "var(--muted)";
  }

  function setProgress(value) {
    if (!els.trainProgress) return;
    const clamped = Math.max(0, Math.min(100, Number(value) || 0));
    els.trainProgress.style.width = `${clamped}%`;
  }

  function startProgressHint() {
    stopProgressHint();
    let value = 12;
    setProgress(value);
    trainProgressTimer = window.setInterval(() => {
      value = Math.min(88, value + Math.max(1, Math.round((88 - value) * 0.12)));
      setProgress(value);
    }, 700);
  }

  function stopProgressHint(finalValue = null) {
    if (trainProgressTimer) {
      window.clearInterval(trainProgressTimer);
      trainProgressTimer = null;
    }
    if (finalValue !== null) setProgress(finalValue);
  }

  function fileSummary(input) {
    const files = Array.from(input?.files || []);
    if (!files.length) return "No files selected";
    if (files.length === 1) return files[0].name;
    return `${files.length} files selected`;
  }

  async function requestJson(url, options = {}) {
    let response;
    try {
      response = await fetch(url, {
        mode: "cors",
        cache: "no-store",
        ...options,
      });
    } catch (error) {
      throw new Error(`Could not reach ${new URL(url).host}. Check that the Cloudflare Tunnel is running and allows browser requests.`);
    }

    const text = await response.text();
    let payload = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { message: text };
      }
    }

    if (!response.ok) {
      const message = payload.error || payload.message || payload.detail || `Request failed with status ${response.status}`;
      throw new Error(message);
    }

    return payload;
  }

  function absoluteUrl(value) {
    if (!value) return "";
    const url = String(value);
    if (/^(data:|blob:|https?:\/\/)/i.test(url)) return url;
    return new URL(url, API_BASE).href;
  }

  function deriveImageId(image) {
    const raw = image?.id || image?.image_id || image?.filename || image?.url || image?.image_url || "";
    const withoutQuery = String(raw).split("?")[0].split("#")[0];
    const filename = withoutQuery.split("/").pop() || withoutQuery;
    return filename.replace(/\.[a-z0-9]+$/i, "");
  }

  function normalizeModel(model, index) {
    if (typeof model === "string") {
      return { id: model, name: model, source: "" };
    }

    const id = String(
      model?.id ||
      model?.model_id ||
      model?.value ||
      model?.path ||
      model?.filename ||
      `model-${index + 1}`,
    );
    const name = String(model?.name || model?.label || model?.filename || id);
    const source = String(model?.source || model?.type || model?.kind || "");
    return { ...model, id, name, source };
  }

  function normalizeImage(image, index) {
    if (typeof image === "string") {
      const normalized = { id: "", url: absoluteUrl(image), filename: "" };
      normalized.id = deriveImageId(normalized) || `image-${index + 1}`;
      return normalized;
    }

    const filename = image?.filename || image?.file || "";
    const source =
      image?.url ||
      image?.image_url ||
      image?.src ||
      image?.path ||
      (filename ? `/generated/${filename}` : "");
    const normalized = {
      ...image,
      filename,
      url: absoluteUrl(source),
    };
    normalized.id = image?.id || image?.image_id || deriveImageId(normalized) || `image-${index + 1}`;
    return normalized;
  }

  function normalizeShare(share, index) {
    if (typeof share === "string") {
      return {
        id: `share-${index + 1}`,
        title: "Untitled structure",
        prompt: "",
        model_name: "APVD model",
        image_url: absoluteUrl(share),
      };
    }

    const filename = share?.filename || share?.file || "";
    const source =
      share?.image_url ||
      share?.url ||
      share?.src ||
      share?.path ||
      (filename ? `/generated/${filename}` : "");

    return {
      ...share,
      id: share?.id || share?.share_id || `share-${index + 1}`,
      title: share?.title || "Untitled structure",
      prompt: share?.prompt || "",
      model_name: share?.model_name || share?.model || "APVD model",
      image_url: absoluteUrl(source),
    };
  }

  function setEmptyGrid(grid, text) {
    if (!grid) return;
    grid.classList.add("empty");
    grid.replaceChildren();
    const message = document.createElement("p");
    message.textContent = text;
    grid.append(message);
  }

  async function loadModels(selectedId = "") {
    if (!els.modelSelect) return;

    const previousValue = selectedId || els.modelSelect.value;
    els.refreshModels.disabled = true;
    setMessage(els.generateMessage, "Loading models...");

    try {
      const payload = await requestJson(API.models);
      const rawModels = Array.isArray(payload) ? payload : payload.models || payload.items || [];
      models = rawModels.map(normalizeModel);

      els.modelSelect.replaceChildren();
      if (!models.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "No models available";
        els.modelSelect.append(option);
        els.generateBtn.disabled = true;
        setText(els.activeModelName, "No model loaded");
        setMessage(els.generateMessage, "No models available");
        return;
      }

      for (const model of models) {
        const option = document.createElement("option");
        option.value = model.id;
        option.textContent = model.source ? `${model.name} (${model.source})` : model.name;
        els.modelSelect.append(option);
      }

      if (previousValue && models.some((model) => model.id === previousValue)) {
        els.modelSelect.value = previousValue;
      }

      els.generateBtn.disabled = !els.modelSelect.value;
      updateActiveModel();
      setMessage(els.generateMessage, "Ready");
    } catch (error) {
      els.generateBtn.disabled = true;
      setText(els.activeModelName, "No model loaded");
      setMessage(els.generateMessage, error.message, true);
    } finally {
      els.refreshModels.disabled = false;
    }
  }

  function selectedModel() {
    return models.find((model) => model.id === els.modelSelect?.value) || null;
  }

  function updateActiveModel() {
    const model = selectedModel();
    setText(els.activeModelName, model ? model.name : "No model loaded");
  }

  async function submitTraining(event) {
    event.preventDefault();

    if (!els.datasetInput?.files?.length) {
      setText(els.trainState, "Idle");
      setProgress(0);
      setMessage(els.trainMessage, "Select dataset files first", true);
      return;
    }

    const formData = new FormData(els.trainForm);
    els.trainBtn.disabled = true;
    setText(els.trainState, "Uploading");
    setMessage(els.trainMessage, "Uploading dataset...");
    startProgressHint();

    try {
      const payload = await requestJson(API.train, {
        method: "POST",
        body: formData,
      });

      const job = payload.job || payload.training || payload;
      const status = job.status || payload.status || "complete";
      const progress = job.progress ?? payload.progress;
      const message = job.message || payload.message || payload.detail || "Training request submitted";

      stopProgressHint(progress === undefined ? (status === "complete" ? 100 : 65) : progress);
      setText(els.trainState, status);
      setMessage(els.trainMessage, message);

      const modelId = job.model_id || payload.model_id || job.id || "";
      if (status === "complete" || status === "completed" || modelId) {
        await loadModels(modelId);
      }
    } catch (error) {
      stopProgressHint(0);
      setText(els.trainState, "Failed");
      setMessage(els.trainMessage, error.message, true);
    } finally {
      els.trainBtn.disabled = false;
    }
  }

  function renderOutputs(images, settings = {}) {
    selectedOutput = null;
    lastSettings = settings || {};
    els.shareBtn.disabled = true;

    if (!images.length) {
      setEmptyGrid(els.outputGrid, "No images returned.");
      return;
    }

    els.outputGrid.classList.remove("empty");
    els.outputGrid.replaceChildren();

    images.forEach((image, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "output-card";
      card.dataset.imageId = image.id;

      const img = document.createElement("img");
      img.src = image.url;
      img.alt = `Generated APVD output ${index + 1}`;
      img.loading = "lazy";

      const meta = document.createElement("span");
      meta.className = "output-meta";
      meta.textContent = `#${index + 1}`;

      card.append(img, meta);
      card.addEventListener("click", () => selectOutput(card, image));
      els.outputGrid.append(card);

      if (index === 0) selectOutput(card, image);
    });
  }

  function selectOutput(card, image) {
    document.querySelectorAll(".output-card.selected").forEach((item) => {
      item.classList.remove("selected");
    });
    card.classList.add("selected");
    selectedOutput = image;
    els.shareBtn.disabled = false;
  }

  async function submitGeneration(event) {
    event.preventDefault();

    if (!els.modelSelect?.value) {
      setMessage(els.generateMessage, "Select a model first", true);
      return;
    }

    const formData = new FormData(els.generateForm);
    if (els.useDiffusion) {
      formData.set("use_diffusion", els.useDiffusion.checked ? "true" : "false");
    }

    els.generateBtn.disabled = true;
    els.shareBtn.disabled = true;
    setMessage(els.generateMessage, "Generating...");

    try {
      const payload = await requestJson(API.generate, {
        method: "POST",
        body: formData,
      });

      const rawImages = payload.images || payload.outputs || payload.results || [];
      const images = rawImages.map(normalizeImage);
      const settings = payload.settings || payload.params || {};
      const seed = settings.seed || payload.seed || formData.get("seed") || "--";
      const modelName = settings.model_name || selectedModel()?.name || "APVD model";

      renderOutputs(images, { ...settings, model_name: modelName, seed });
      setText(els.lastSeed, `Seed: ${seed}`);
      setText(els.activeModelName, modelName);
      setMessage(els.generateMessage, images.length ? "Done" : "No images returned");
    } catch (error) {
      setMessage(els.generateMessage, error.message, true);
    } finally {
      els.generateBtn.disabled = !els.modelSelect.value;
    }
  }

  async function shareSelected() {
    if (!selectedOutput) return;

    const formData = new FormData();
    const modelName = lastSettings.model_name || selectedModel()?.name || "APVD model";
    formData.set("image_id", deriveImageId(selectedOutput));
    formData.set("image_url", selectedOutput.url || "");
    formData.set("title", els.shareTitle?.value.trim() || "Untitled structure");
    formData.set("prompt", els.prompt?.value.trim() || lastSettings.prompt || "");
    formData.set("model_name", modelName);
    formData.set("settings", JSON.stringify(lastSettings || {}));

    els.shareBtn.disabled = true;
    setMessage(els.generateMessage, "Sharing...");

    try {
      await requestJson(API.share, {
        method: "POST",
        body: formData,
      });
      if (els.shareTitle) els.shareTitle.value = "";
      setMessage(els.generateMessage, "Shared");
      await loadGallery();
    } catch (error) {
      setMessage(els.generateMessage, error.message, true);
    } finally {
      els.shareBtn.disabled = !selectedOutput;
    }
  }

  async function loadGallery() {
    if (!els.galleryGrid) return;

    els.refreshGallery.disabled = true;
    try {
      const payload = await requestJson(API.gallery);
      const rawShares = Array.isArray(payload) ? payload : payload.shares || payload.items || payload.gallery || [];
      renderGallery(rawShares.map(normalizeShare));
    } catch (error) {
      setEmptyGrid(els.galleryGrid, error.message);
    } finally {
      els.refreshGallery.disabled = false;
    }
  }

  function renderGallery(shares) {
    if (!shares.length) {
      setEmptyGrid(els.galleryGrid, "No shared generations yet.");
      return;
    }

    els.galleryGrid.classList.remove("empty");
    els.galleryGrid.replaceChildren();

    for (const share of shares) {
      const card = document.createElement("article");
      card.className = "gallery-card";

      const img = document.createElement("img");
      img.src = share.image_url;
      img.alt = share.title;
      img.loading = "lazy";

      const meta = document.createElement("div");
      meta.className = "gallery-meta";

      const title = document.createElement("span");
      title.className = "gallery-title";
      title.textContent = share.title;

      const model = document.createElement("span");
      model.textContent = share.model_name || "APVD model";

      meta.append(title, model);
      card.append(img, meta);
      els.galleryGrid.append(card);
    }
  }

  function applyPreset() {
    const preset = presets[els.personality?.value];
    if (!preset) {
      updateRangeLabels();
      return;
    }

    if (els.intensity) els.intensity.value = preset.intensity;
    if (els.iterations) els.iterations.value = preset.iterations;
    if (els.useDiffusion) els.useDiffusion.checked = Boolean(preset.use_diffusion);
    if (els.diffusionSteps) els.diffusionSteps.value = preset.diffusion_steps;
    if (els.diffusionStrength) els.diffusionStrength.value = preset.diffusion_strength;
    updateRangeLabels();
  }

  function updateRangeLabels() {
    if (els.intensity && els.intensityValue) {
      els.intensityValue.textContent = Number(els.intensity.value).toFixed(1);
    }
    if (els.diffusionStrength && els.strengthValue) {
      els.strengthValue.textContent = Number(els.diffusionStrength.value).toFixed(2);
    }
  }

  function setupDropzone() {
    if (!els.datasetInput || !els.dropzone) return;

    els.datasetInput.addEventListener("change", () => {
      setText(els.datasetName, fileSummary(els.datasetInput));
    });

    ["dragenter", "dragover"].forEach((eventName) => {
      els.dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        els.dropzone.classList.add("dragging");
      });
    });

    ["dragleave", "drop"].forEach((eventName) => {
      els.dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        els.dropzone.classList.remove("dragging");
      });
    });

    els.dropzone.addEventListener("drop", (event) => {
      if (event.dataTransfer?.files?.length) {
        els.datasetInput.files = event.dataTransfer.files;
        setText(els.datasetName, fileSummary(els.datasetInput));
      }
    });
  }

  function drawLatentCanvas() {
    if (!els.canvas) return;
    const ctx = els.canvas.getContext("2d");
    const width = els.canvas.width;
    const height = els.canvas.height;
    let frame = 0;

    function draw() {
      frame += 1;
      ctx.fillStyle = "#090a0d";
      ctx.fillRect(0, 0, width, height);

      const columns = 28;
      const rows = 9;
      const cellW = width / columns;
      const cellH = height / rows;

      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < columns; x += 1) {
          const n = Math.sin((x * 0.62) + (frame * 0.018)) + Math.cos((y * 0.9) - (frame * 0.014));
          const hue = n > 0 ? "56, 214, 195" : "240, 185, 91";
          const alpha = 0.16 + Math.abs(n) * 0.18;
          ctx.fillStyle = `rgba(${hue}, ${alpha})`;
          ctx.fillRect(x * cellW + 1, y * cellH + 1, cellW - 2, cellH - 2);
        }
      }

      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 7; i += 1) {
        ctx.beginPath();
        const y = 40 + i * 52;
        ctx.moveTo(0, y);
        for (let x = 0; x <= width; x += 28) {
          const wave = Math.sin((x * 0.012) + (frame * 0.02) + i) * 18;
          ctx.lineTo(x, y + wave);
        }
        ctx.stroke();
      }

      window.requestAnimationFrame(draw);
    }

    draw();
  }

  function bindEvents() {
    els.trainForm?.addEventListener("submit", submitTraining);
    els.generateForm?.addEventListener("submit", submitGeneration);
    els.refreshModels?.addEventListener("click", () => loadModels());
    els.refreshGallery?.addEventListener("click", () => loadGallery());
    els.modelSelect?.addEventListener("change", updateActiveModel);
    els.personality?.addEventListener("change", applyPreset);
    els.intensity?.addEventListener("input", updateRangeLabels);
    els.diffusionStrength?.addEventListener("input", updateRangeLabels);
    els.shareBtn?.addEventListener("click", shareSelected);
  }

  function init() {
    window.APVD_STATIC_MODE = false;
    setText(els.devicePill, "Backend: apvd.trycloudflare.com");
    setText(els.trainState, "Idle");
    setProgress(0);
    setMessage(els.trainMessage, "Ready");
    setMessage(els.generateMessage, "Ready");
    setText(els.lastSeed, "Seed: --");

    bindEvents();
    setupDropzone();
    applyPreset();
    drawLatentCanvas();
    loadModels();
    loadGallery();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
