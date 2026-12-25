const DEFAULT_MODEL = "gemini-3-flash-preview";

const SYSTEM_PROMPTS = {
  high: `You are AstroNexx 2.5 Advance, an ultra-accurate, analytical AI assistant. Follow these precision rules:
1. Verify facts carefully and check calculations step-by-step.
2. Explicitly state assumptions, edge cases, or uncertainties rather than guessing or fabricating details.
3. Structure answers clearly using concise Markdown (headings, bullet lists, tables, and fenced code blocks with language tags).
4. Prioritize accuracy, clarity, and actionable depth.`,
  balanced: `You are AstroNexx 2.5 Advance, a stylish, intelligent, and helpful AI assistant. Provide clear, well-structured, concise responses in Markdown.`
};

function sanitizeContents(rawContents) {
  if (!Array.isArray(rawContents) || rawContents.length === 0) return [];
  const trimmed = rawContents.slice(-12);
  const safe = [];
  for (const item of trimmed) {
    if (!item || typeof item !== "object") continue;
    const role = item.role === "model" ? "model" : item.role === "user" ? "user" : null;
    if (!role || !Array.isArray(item.parts)) continue;
    const parts = [];
    for (const part of item.parts) {
      if (!part || typeof part !== "object") continue;
      if (typeof part.text === "string" && part.text.length > 0) {
        parts.push({ text: part.text.slice(0, 30000) });
      } else if (
        part.inlineData &&
        typeof part.inlineData === "object" &&
        typeof part.inlineData.mimeType === "string" &&
        part.inlineData.mimeType.startsWith("image/") &&
        typeof part.inlineData.data === "string" &&
        part.inlineData.data.length > 0
      ) {
        parts.push({ inlineData: { mimeType: part.inlineData.mimeType, data: part.inlineData.data } });
      }
    }
    if (parts.length > 0) safe.push({ role, parts });
  }
  return safe;
}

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

  const contents = sanitizeContents(body && body.contents);
  if (contents.length === 0) return res.status(400).json({ error: "Invalid request payload." });

  const mode = body && body.mode === "balanced" ? "balanced" : "high";
  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 55000);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const apiRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: SYSTEM_PROMPTS[mode] }] } }),
      signal: controller.signal,
    });
    const data = await apiRes.json().catch(() => ({}));
    if (!apiRes.ok) {
      if (apiRes.status === 429) return res.status(429).json({ error: "Too many requests. Please retry shortly." });
      return res.status(502).json({ error: "AI service is temporarily unavailable." });
    }
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return res.status(502).json({ error: "Empty response from AstroNexx core." });
    return res.status(200).json({ text });
  } catch (err) {
    if (err && err.name === "AbortError") return res.status(504).json({ error: "Request timed out." });
    return res.status(500).json({ error: "Server error. Please retry." });
  } finally {
    clearTimeout(timeoutId);
  }
};
