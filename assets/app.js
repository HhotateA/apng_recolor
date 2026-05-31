(() => {
  "use strict";

  const GIF_WORKER_URL = "https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js";
  const MIN_FRAME_DURATION_MS = 20;
  const DEFAULT_FRAME_DURATION_MS = 100;

  const elements = {
    fileInput: document.querySelector("#fileInput"),
    outputFormat: document.querySelector("#outputFormat"),
    tintColor: document.querySelector("#tintColor"),
    convertButton: document.querySelector("#convertButton"),
    downloadLink: document.querySelector("#downloadLink"),
    status: document.querySelector("#status"),
    originalPreview: document.querySelector("#originalPreview"),
    tintedPreview: document.querySelector("#tintedPreview"),
    redRange: document.querySelector("#redRange"),
    redValue: document.querySelector("#redValue"),
    greenRange: document.querySelector("#greenRange"),
    greenValue: document.querySelector("#greenValue"),
    blueRange: document.querySelector("#blueRange"),
    blueValue: document.querySelector("#blueValue")
  };

  const coefficientControls = [
    { range: elements.redRange, value: elements.redValue },
    { range: elements.greenRange, value: elements.greenValue },
    { range: elements.blueRange, value: elements.blueValue }
  ];

  let currentFile = null;
  let decodedFrames = [];
  let originalPreviewUrl = "";

  elements.fileInput.addEventListener("change", handleFileChange);
  elements.convertButton.addEventListener("click", handleConvert);
  elements.tintColor.addEventListener("input", () => {
    updateCoefficientsFromColorInput();
    renderTintedPreview();
  });

  coefficientControls.forEach(({ range, value }) => {
    range.addEventListener("input", () => {
      value.value = formatCoefficient(range.value);
      updateColorInputFromCoefficients();
      renderTintedPreview();
    });

    value.addEventListener("change", () => {
      const normalized = normalizeCoefficient(value.value);
      range.value = normalized;
      value.value = formatCoefficient(normalized);
      updateColorInputFromCoefficients();
      renderTintedPreview();
    });
  });

  updateColorInputFromCoefficients();

  async function handleFileChange() {
    resetDownload();

    currentFile = elements.fileInput.files?.[0] ?? null;
    decodedFrames = [];
    elements.convertButton.disabled = true;

    if (!currentFile) {
      setStatus("ファイルを選択してください。");
      return;
    }

    setOriginalPreview(currentFile);
    setStatus("読み込み中...");

    try {
      const bytes = new Uint8Array(await currentFile.arrayBuffer());
      decodedFrames = await decodeImageFile(currentFile, bytes);

      elements.convertButton.disabled = false;
      renderTintedPreview();
      setStatus(formatImageSummary(currentFile, decodedFrames));
    } catch (error) {
      console.error(error);
      setStatus(`読み込みに失敗しました。\n\n${getErrorMessage(error)}`);
    }
  }

  async function handleConvert() {
    if (!currentFile || decodedFrames.length === 0) {
      return;
    }

    resetDownload();
    elements.convertButton.disabled = true;
    setStatus("変換中...");

    try {
      const tintedFrames = tintFrames(decodedFrames, getCurrentCoefficients());
      const output = await encodeFrames(tintedFrames, elements.outputFormat.value);
      const url = URL.createObjectURL(output.blob);

      elements.downloadLink.href = url;
      elements.downloadLink.download = buildOutputFilename(currentFile.name, output.extension);
      elements.downloadLink.hidden = false;
      elements.downloadLink.textContent = `ダウンロード (${output.extension.toUpperCase()}, ${formatFileSize(output.blob.size)})`;

      setStatus(formatConversionSummary(output.mimeType, tintedFrames));
    } catch (error) {
      console.error(error);
      setStatus(getErrorMessage(error));
    } finally {
      elements.convertButton.disabled = false;
    }
  }

  async function decodeImageFile(file, bytes) {
    if (isPng(bytes)) {
      return decodePngOrApng(bytes);
    }

    if (isGif(bytes)) {
      return decodeGif(bytes);
    }

    if (isWebp(bytes)) {
      return decodeStaticImage(file);
    }

    return decodeStaticImage(file);
  }

  function decodePngOrApng(bytes) {
    ensureLibrary(window.UPNG, "UPNG.js");

    const image = window.UPNG.decode(bytes.buffer);
    const rgbaFrames = window.UPNG.toRGBA8(image);
    const delays = (image.frames ?? []).map((frame) => normalizeDuration(frame.delay));

    return rgbaFrames.map((buffer, index) => ({
      width: image.width,
      height: image.height,
      duration: delays[index] ?? DEFAULT_FRAME_DURATION_MS,
      imageData: new ImageData(new Uint8ClampedArray(buffer), image.width, image.height)
    }));
  }

  function decodeGif(bytes) {
    const gifuct = window.gifuct || window.GIFUCT;
    ensureLibrary(gifuct?.parseGIF && gifuct?.decompressFrames ? gifuct : null, "gifuct-js");

    const parsedGif = gifuct.parseGIF(bytes.buffer);
    const rawFrames = gifuct.decompressFrames(parsedGif, true);
    const width = parsedGif.lsd.width;
    const height = parsedGif.lsd.height;
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const frames = [];

    rawFrames.forEach((frame) => {
      const { left, top, width: patchWidth, height: patchHeight } = frame.dims;
      const previousImageData = frame.disposalType === 3
        ? context.getImageData(0, 0, width, height)
        : null;

      context.drawImage(createPatchCanvas(frame.patch, patchWidth, patchHeight), left, top);

      frames.push({
        width,
        height,
        duration: normalizeDuration(frame.delay),
        imageData: context.getImageData(0, 0, width, height)
      });

      if (frame.disposalType === 2) {
        context.clearRect(left, top, patchWidth, patchHeight);
      } else if (frame.disposalType === 3 && previousImageData) {
        context.putImageData(previousImageData, 0, 0);
      }
    });

    if (frames.length === 0) {
      throw new Error("GIFフレームを読み込めませんでした。");
    }

    return frames;
  }

  async function decodeStaticImage(file) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = "async";
    image.src = url;

    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error("画像を読み込めませんでした。"));
      });

      const canvas = createCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0);

      return [{
        width: canvas.width,
        height: canvas.height,
        duration: DEFAULT_FRAME_DURATION_MS,
        imageData: context.getImageData(0, 0, canvas.width, canvas.height)
      }];
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function encodeFrames(frames, format) {
    if (format === "apng") {
      return {
        blob: encodeApng(frames),
        extension: "png",
        mimeType: "image/png"
      };
    }

    if (format === "gif") {
      return {
        blob: await encodeGif(frames),
        extension: "gif",
        mimeType: "image/gif"
      };
    }

    if (format === "webp") {
      if (frames.length > 1) {
        throw new Error("複数フレームのWebP出力は非対応です。APNGまたはGIFを選択してください。");
      }

      return {
        blob: await encodeSingleFrameWebp(frames[0]),
        extension: "webp",
        mimeType: "image/webp"
      };
    }

    throw new Error(`未対応の出力形式です: ${format}`);
  }

  function encodeApng(frames) {
    ensureLibrary(window.UPNG, "UPNG.js");

    const { width, height } = frames[0];
    const buffers = frames.map((frame) => {
      ensureSameSize(frame, width, height);
      return new Uint8Array(frame.imageData.data).buffer;
    });

    return new Blob([
      window.UPNG.encode(buffers, width, height, 0, frames.map((frame) => frame.duration))
    ], { type: "image/png" });
  }

  function encodeGif(frames) {
    ensureLibrary(window.GIF, "gif.js");

    return new Promise((resolve, reject) => {
      const gif = new window.GIF({
        workers: Math.min(4, navigator.hardwareConcurrency || 2),
        workerScript: GIF_WORKER_URL,
        quality: 10,
        transparent: 0x000000
      });

      frames.forEach((frame) => {
        gif.addFrame(canvasFromFrame(frame), {
          delay: frame.duration,
          copy: true
        });
      });

      gif.on("finished", resolve);
      gif.on("abort", () => reject(new Error("GIFエンコードが中断されました。")));
      gif.render();
    });
  }

  function encodeSingleFrameWebp(frame) {
    return new Promise((resolve, reject) => {
      canvasFromFrame(frame).toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("WebP保存に失敗しました。"));
        }
      }, "image/webp", 1);
    });
  }

  function tintFrames(frames, coefficients) {
    const [red, green, blue] = coefficients;

    return frames.map((frame) => {
      const source = frame.imageData.data;
      const output = new Uint8ClampedArray(source.length);

      for (let index = 0; index < source.length; index += 4) {
        output[index] = clampByte(source[index] * red);
        output[index + 1] = clampByte(source[index + 1] * green);
        output[index + 2] = clampByte(source[index + 2] * blue);
        output[index + 3] = source[index + 3];
      }

      return {
        width: frame.width,
        height: frame.height,
        duration: frame.duration,
        imageData: new ImageData(output, frame.width, frame.height)
      };
    });
  }

  function renderTintedPreview() {
    if (decodedFrames.length === 0) {
      return;
    }

    const [previewFrame] = tintFrames([decodedFrames[0]], getCurrentCoefficients());
    const canvas = elements.tintedPreview;
    const context = canvas.getContext("2d");

    canvas.width = previewFrame.width;
    canvas.height = previewFrame.height;
    context.putImageData(previewFrame.imageData, 0, 0);
  }

  function createPatchCanvas(patch, width, height) {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    context.putImageData(new ImageData(new Uint8ClampedArray(patch), width, height), 0, 0);
    return canvas;
  }

  function canvasFromFrame(frame) {
    const canvas = createCanvas(frame.width, frame.height);
    const context = canvas.getContext("2d");
    context.putImageData(frame.imageData, 0, 0);
    return canvas;
  }

  function createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function getCurrentCoefficients() {
    return coefficientControls.map(({ range }) => Number(range.value));
  }

  function updateCoefficientsFromColorInput() {
    const hex = elements.tintColor.value;
    const coefficients = [
      Number.parseInt(hex.slice(1, 3), 16) / 255,
      Number.parseInt(hex.slice(3, 5), 16) / 255,
      Number.parseInt(hex.slice(5, 7), 16) / 255
    ];

    coefficientControls.forEach(({ range, value }, index) => {
      range.value = coefficients[index].toFixed(2);
      value.value = coefficients[index].toFixed(2);
    });
  }

  function updateColorInputFromCoefficients() {
    const hex = getCurrentCoefficients()
      .map((coefficient) => clampByte(coefficient * 255).toString(16).padStart(2, "0"))
      .join("");

    elements.tintColor.value = `#${hex}`;
  }

  function setOriginalPreview(file) {
    if (originalPreviewUrl) {
      URL.revokeObjectURL(originalPreviewUrl);
    }

    originalPreviewUrl = URL.createObjectURL(file);
    elements.originalPreview.src = originalPreviewUrl;
  }

  function resetDownload() {
    if (elements.downloadLink.href) {
      URL.revokeObjectURL(elements.downloadLink.href);
    }

    elements.downloadLink.hidden = true;
    elements.downloadLink.removeAttribute("href");
    elements.downloadLink.removeAttribute("download");
    elements.downloadLink.textContent = "ダウンロード";
  }

  function setStatus(message) {
    elements.status.textContent = message;
  }

  function ensureLibrary(value, name) {
    if (!value) {
      throw new Error(`${name} を読み込めませんでした。ネットワーク接続またはCDNの設定を確認してください。`);
    }
  }

  function ensureSameSize(frame, width, height) {
    if (frame.width !== width || frame.height !== height) {
      throw new Error("フレームサイズが揃っていないため出力できません。");
    }
  }

  function normalizeCoefficient(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(2, number)) : 1;
  }

  function formatCoefficient(value) {
    return Number(value).toFixed(2);
  }

  function normalizeDuration(duration) {
    return Math.max(MIN_FRAME_DURATION_MS, Math.round(duration || DEFAULT_FRAME_DURATION_MS));
  }

  function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function formatImageSummary(file, frames) {
    const firstFrame = frames[0];

    return [
      "読み込み完了",
      `ファイル名: ${file.name}`,
      `形式: ${file.type || guessMimeType(file.name)}`,
      `フレーム数: ${frames.length}`,
      `サイズ: ${firstFrame.width} x ${firstFrame.height}`
    ].join("\n");
  }

  function formatConversionSummary(mimeType, frames) {
    return [
      "変換完了",
      `出力形式: ${mimeType}`,
      `フレーム数: ${frames.length}`,
      "透明度: 維持",
      `RGB係数: (${getCurrentCoefficients().map((value) => value.toFixed(2)).join(", ")})`
    ].join("\n");
  }

  function buildOutputFilename(inputName, extension) {
    return `${inputName.replace(/\.[^.]+$/, "")}_tinted.${extension}`;
  }

  function formatFileSize(bytes) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function getErrorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  }

  function guessMimeType(fileName) {
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith(".gif")) {
      return "image/gif";
    }

    if (lowerName.endsWith(".webp")) {
      return "image/webp";
    }

    return "image/png";
  }

  function isGif(bytes) {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  }

  function isPng(bytes) {
    return bytes[0] === 0x89
      && bytes[1] === 0x50
      && bytes[2] === 0x4e
      && bytes[3] === 0x47;
  }

  function isWebp(bytes) {
    return bytes[0] === 0x52
      && bytes[1] === 0x49
      && bytes[2] === 0x46
      && bytes[3] === 0x46
      && bytes[8] === 0x57
      && bytes[9] === 0x45
      && bytes[10] === 0x42
      && bytes[11] === 0x50;
  }
})();
