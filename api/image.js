const DEFAULT_IMAGE_MODEL = "imagen-3.0-generate-002";
const FALLBACK_IMAGE_MODEL = "gemini-2.5-flash-image";

const STYLE_HINTS = {
  "photorealistic": "photorealistic, natural lighting, sharp focus, high detail",
  "cinematic": "cinematic sci-fi frame, volumetric lighting, anamorphic lens, dramatic depth",
  "digital-art": "concept digital art, vibrant color grading, crisp composition",
  "anime": "clean anime illustration, expressive lighting, detailed background",
  "minimal-logo": "minimalist vector-style brand emblem, clean geometry, flat high-contrast"
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const allowedEnv = (process.env.ALLOWED_ORIGIN || "").trim();
  if (allowedEnv) {
    const allowedList = allowedEnv.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
    const reqOrigin = (req.headers.origin || "").replace(/\/$/, "");
    if (!reqOrigin || !allowedList.includes(reqOrigin)) {
      return res.status(403).json({ error: "Access denied." });
    }
  }

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "AI service is not configured on the server." });

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: "Invalid request payload." }); }
  }

  const rawPrompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 2000) : "";
  if (!rawPrompt) return res.status(400).json({ error: "Prompt is required." });

  const aspectRatio = ["1:1", "16:9", "9:16", "4:3", "3:4"].includes(body?.aspectRatio) ? body.aspectRatio : "1:1";
  const hint = STYLE_HINTS[body?.stylePreset] || STYLE_HINTS.photorealistic;
  const fullPrompt = `${rawPrompt}, ${hint}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 55000);

  try {
    const imageModel = (process.env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL).trim();
    const predictUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(imageModel)}:predict`;
    const predRes = await fetch(predictUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        instances: [{ prompt: fullPrompt }],
        parameters: { sampleCount: 1, aspectRatio }
      }),
      signal: controller.signal,
    });

    if (predRes.ok) {
      const predData = await predRes.json().catch(() => ({}));
      const b64 = predData?.predictions?.[0]?.bytesBase64Encoded;
      const mime = predData?.predictions?.[0]?.mimeType || "image/png";
      if (b64) return res.status(200).json({ imageDataUrl: `data:${mime};base64,${b64}` });
    }

    const fallbackModel = (process.env.GEMINI_IMAGE_FALLBACK_MODEL || FALLBACK_IMAGE_MODEL).trim();
    const genUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(fallbackModel)}:generateContent`;
    const genRes = await fetch(genUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] }
      }),
      signal: controller.signal,
    });

    const genData = await genRes.json().catch(() => ({}));
    const parts = genData?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p?.inlineData?.data);
    if (genRes.ok && imgPart) {
      const mime = imgPart.inlineData.mimeType || "image/png";
      return res.status(200).json({ imageDataUrl: `data:${mime};base64,${imgPart.inlineData.data}` });
    }

    return res.status(502).json({ error: "Image generation unavailable for this API key/model. Check billing or GEMINI_IMAGE_MODEL." });
  } catch (err) {
    if (err && err.name === "AbortError") return res.status(504).json({ error: "Image generation timed out." });
    return res.status(500).json({ error: "Server error during image generation." });
  } finally {
    clearTimeout(timeoutId);
  }
};
