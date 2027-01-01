#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  ASTRA_REFERENCE_BENCHMARKS,
  analyzeReplies,
  generatePrompts,
  parseNumbers,
  unpackDetectorBinary,
} from "./detector.mjs";

const DEFAULT_DETECTOR_URLS = [
  "https://aimodeltester.com/model-tester/shared_detector.bin",
  "https://raw.githubusercontent.com/Ikaleio/dubias/main/data/shared_detector.bin",
];

function defaultCacheDir() {
  if (process.env.IS_THIS_ASTRA_CACHE_DIR) return process.env.IS_THIS_ASTRA_CACHE_DIR;
  const xdg = process.env.XDG_CACHE_HOME;
  return join(xdg || join(homedir(), ".cache"), "is-this-astra");
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

const BOOLEAN_FLAGS = new Set(["json", "stdin", "refresh", "strict", "all", "force", "help", "h"]);

function parseArgs(argv) {
  let command = "help";
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h") {
      flags.help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      if (command === "help") command = arg;
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value.`);
    }
    flags[key] = next;
    i += 1;
  }
  return { command, flags };
}

function printHelp() {
  console.log(`Is This Astra? - Local AI Model Tester (aimodeltester.com) fingerprint CLI

Usage:
  node scripts/is-this-astra.mjs <command> [options]

Commands:
  prompts   Generate 3 fresh aimodeltester.com fingerprint prompts
  score     Score 1 to 3 replies locally with shared-detector-v2 + WASM shortlist rerank
  probe     Send 3 parallel requests to an API endpoint and score the replies
  sync      Download and verify shared_detector.bin into the local cache

Options for prompts:
  --count <n>             Number of prompts (default: 3)
  --lang <code|auto>      auto, en, ja, ko, or fr (default: auto)
  --json                  Print JSON output

Options for score:
  --input <file>          JSON file of replies (array or { "replies": [...] })
  --stdin                 Read JSON replies from stdin
  --r1 <file> --r2 <file> --r3 <file>
                          Read raw reply text files directly
  --c1 <n> --c2 <n> --c3 <n>
                          Expected integer counts for replies 1..3
  --detector-file <file>  Use a local shared_detector.bin instead of cache/download
  --detector-url <url>    Override download URL for shared_detector.bin
  --cache-dir <dir>       Override cache directory (default: ~/.cache/is-this-astra)
  --refresh               Re-download shared_detector.bin even if cached
  --strict                Require 3 valid replies (disable 1-2 reply partial ranking)
  --top <n>               Number of top candidates to show (default: 5)
  --all                   Include all ranked models in JSON output
  --json                  Print JSON output

Options for probe:
  --base-url <url>        Endpoint base URL (e.g. https://api.openai.com/v1)
  --model <id>            Model ID or deployment alias (e.g. gpt-6.3-astra)
  --api-key <key>         API key (or set ASTRA_API_KEY / OPENAI_API_KEY / API_KEY)
  --format <type>         auto, openai, responses, anthropic, gemini (default: auto)
  --effort <level>        Optional reasoning effort: none, minimal, low, medium, high, xhigh, max
  --lang <code|auto>      Prompt language: auto, en, ja, ko, fr (default: auto)
  --timeout-ms <ms>       Per-request timeout in ms (default: 120000)
  --save-replies <file>   Save collected replies and prompts to JSON for later replay
  --detector-file <file>  Use a local shared_detector.bin
  --top <n>               Number of top candidates to show (default: 5)
  --json                  Print JSON output

Options for sync:
  --detector-url <url>    Override download URL
  --cache-dir <dir>       Override cache directory
  --expected-sha256 <hex> Require exact SHA-256 match
  --force                 Re-download even if cached
`);
}

async function downloadDetector(cachePath, metaPath, { detectorUrl, expectedSha256 }) {
  const urls = detectorUrl ? [detectorUrl] : DEFAULT_DETECTOR_URLS;
  mkdirSync(dirname(cachePath), { recursive: true });
  const errors = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "is-this-astra-skill/1.0" },
        signal: AbortSignal.timeout(180000),
      });
      if (!res.ok) {
        errors.push(`${url} -> HTTP ${res.status}`);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const digest = sha256Hex(bytes);
      if (expectedSha256 && digest !== expectedSha256.toLowerCase()) {
        throw new Error(`SHA-256 mismatch: expected ${expectedSha256}, got ${digest}`);
      }
      const parsed = unpackDetectorBinary(bytes);
      const tmpPath = `${cachePath}.${process.pid}.tmp`;
      writeFileSync(tmpPath, bytes);
      renameSync(tmpPath, cachePath);
      const meta = {
        source_url: url,
        sha256: digest,
        bytes: bytes.byteLength,
        schema: parsed.schema,
        bank_built_at: parsed.bank_built_at,
        model_count: parsed.model_ids.length,
        fetched_at: new Date().toISOString(),
      };
      writeFileSync(metaPath, JSON.stringify(meta, null, 2));
      return { detector: parsed, meta, path: cachePath };
    } catch (err) {
      const tmpPath = `${cachePath}.${process.pid}.tmp`;
      if (existsSync(tmpPath)) {
        try {
          unlinkSync(tmpPath);
        } catch {}
      }
      errors.push(`${url} -> ${err.message}`);
    }
  }
  throw new Error(`Could not download shared_detector.bin:\n  ${errors.join("\n  ")}`);
}

async function loadDetector(flags) {
  if (flags["detector-file"]) {
    const filePath = resolve(String(flags["detector-file"]));
    const bytes = readFileSync(filePath);
    const digest = sha256Hex(bytes);
    if (flags["expected-sha256"] && digest !== String(flags["expected-sha256"]).toLowerCase()) {
      throw new Error(`SHA-256 mismatch for ${filePath}`);
    }
    const detector = unpackDetectorBinary(bytes);
    return {
      detector,
      meta: {
        source_url: `file://${filePath}`,
        sha256: digest,
        bytes: bytes.byteLength,
        schema: detector.schema,
        bank_built_at: detector.bank_built_at,
        model_count: detector.model_ids.length,
      },
      path: filePath,
    };
  }

  const cacheDir = flags["cache-dir"] ? resolve(String(flags["cache-dir"])) : defaultCacheDir();
  const cachePath = join(cacheDir, "shared_detector.bin");
  const metaPath = join(cacheDir, "shared_detector.meta.json");

  if (!flags.refresh && !flags.force && existsSync(cachePath)) {
    const bytes = readFileSync(cachePath);
    const digest = sha256Hex(bytes);
    if (!flags["expected-sha256"] || digest === String(flags["expected-sha256"]).toLowerCase()) {
      const detector = unpackDetectorBinary(bytes);
      let meta = null;
      if (existsSync(metaPath)) {
        try {
          meta = JSON.parse(readFileSync(metaPath, "utf8"));
        } catch {}
      }
      return {
        detector,
        meta: meta ?? {
          source_url: "cache",
          sha256: digest,
          bytes: bytes.byteLength,
          schema: detector.schema,
          bank_built_at: detector.bank_built_at,
          model_count: detector.model_ids.length,
        },
        path: cachePath,
      };
    }
  }

  return downloadDetector(cachePath, metaPath, {
    detectorUrl: flags["detector-url"] ? String(flags["detector-url"]) : null,
    expectedSha256: flags["expected-sha256"] ? String(flags["expected-sha256"]) : null,
  });
}

function readRepliesFromArgs(flags) {
  if (flags.input || flags.stdin) {
    const raw = flags.stdin ? readFileSync(0, "utf8") : readFileSync(resolve(String(flags.input)), "utf8");
    const data = JSON.parse(raw);
    const items = Array.isArray(data) ? data : data?.replies ?? data?.outputs;
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("Input JSON must be an array or an object with a non-empty 'replies' array.");
    }
    return items.map((item, idx) => {
      const countFlag = flags[`c${idx + 1}`];
      if (typeof item === "string") {
        return { text: item, expected_count: countFlag ? Number(countFlag) : 0 };
      }
      return {
        text: String(item.text ?? item.reply ?? ""),
        expected_count: Number(item.expected_count ?? item.expectedCount ?? (countFlag || 0)),
      };
    });
  }

  const fileOutputs = [];
  for (let i = 1; i <= 3; i += 1) {
    const fileFlag = flags[`r${i}`];
    if (!fileFlag) continue;
    fileOutputs.push({
      text: readFileSync(resolve(String(fileFlag)), "utf8"),
      expected_count: flags[`c${i}`] ? Number(flags[`c${i}`]) : 0,
    });
  }
  if (fileOutputs.length > 0) return fileOutputs;

  throw new Error("Provide replies via --input <file>, --stdin, or --r1/--r2/--r3.");
}

function detectApiFormat(baseUrl, model, explicitFormat) {
  if (explicitFormat && explicitFormat !== "auto") return explicitFormat;
  const lowerUrl = baseUrl.toLowerCase();
  const lowerModel = model.toLowerCase();
  if (/\/responses\/?$/.test(lowerUrl)) return "responses";
  if (/\/messages\/?$/.test(lowerUrl) || lowerUrl.includes("api.anthropic.com")) return "anthropic";
  if (
    lowerUrl.includes("generativelanguage.googleapis.com") ||
    /:(?:stream)?generatecontent/i.test(lowerUrl)
  ) {
    return "gemini";
  }
  if (lowerUrl.includes("api.openai.com") && /codex/i.test(lowerModel)) return "responses";
  return "openai";
}

function buildApiRequest({ baseUrl, apiKey, model, format, effort, prompt }) {
  const cleanUrl = baseUrl.replace(/\/+$/, "");
  const normalizedEffort = effort ? String(effort).trim().toLowerCase() : "";
  const isOpenRouter = cleanUrl.toLowerCase().includes("openrouter.ai");

  if (format === "openai") {
    const url = /\/chat\/completions$/i.test(cleanUrl) ? cleanUrl : `${cleanUrl}/chat/completions`;
    const body = {
      model,
      messages: [{ role: "user", content: prompt }],
      stream: true,
    };
    if (normalizedEffort && normalizedEffort !== "default") {
      if (normalizedEffort === "none") {
        if (isOpenRouter) body.reasoning = { enabled: false };
        else body.reasoning_effort = "none";
      } else {
        body.reasoning_effort = normalizedEffort;
      }
    }
    return {
      url,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body,
    };
  }

  if (format === "responses") {
    const url = /\/responses$/i.test(cleanUrl) ? cleanUrl : `${cleanUrl}/responses`;
    const body = {
      model,
      input: prompt,
      stream: true,
    };
    if (normalizedEffort && normalizedEffort !== "default") {
      body.reasoning = { effort: normalizedEffort };
    }
    return {
      url,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body,
    };
  }

  if (format === "anthropic") {
    const url = /\/messages$/i.test(cleanUrl) ? cleanUrl : `${cleanUrl}/messages`;
    const body = {
      model,
      max_tokens: 4096,
      messages: [{ role: "user", content: prompt }],
      stream: true,
    };
    if (normalizedEffort && normalizedEffort !== "default" && normalizedEffort !== "none") {
      body.output_config = { effort: normalizedEffort };
    }
    return {
      url,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body,
    };
  }

  if (format === "gemini") {
    if (normalizedEffort && normalizedEffort !== "default") {
      throw new Error("--effort is supported for openai, responses, and anthropic formats; omit --effort for gemini.");
    }
    const bareModel = model.replace(/^models\//, "");
    const url = /:(?:stream)?generatecontent/i.test(cleanUrl)
      ? cleanUrl
      : `${cleanUrl}/models/${encodeURIComponent(bareModel)}:streamGenerateContent?alt=sse`;
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    };
    return {
      url,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body,
    };
  }

  throw new Error(`Unsupported API format "${format}". Expected: auto, openai, responses, anthropic, gemini.`);
}

function extractDeltaFromEvent(format, payload) {
  if (!payload || typeof payload !== "object") return "";
  if (format === "openai") {
    const delta = payload.choices?.[0]?.delta?.content;
    if (typeof delta === "string") return delta;
    if (Array.isArray(delta)) return delta.map((p) => p?.text ?? "").join("");
    return "";
  }
  if (format === "responses") {
    if (payload.type === "response.output_text.delta" && typeof payload.delta === "string") {
      return payload.delta;
    }
    return "";
  }
  if (format === "anthropic") {
    if (payload.type === "content_block_delta" && payload.delta?.type === "text_delta") {
      return payload.delta.text || "";
    }
    return "";
  }
  if (format === "gemini") {
    const parts = payload.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("");
    }
    return "";
  }
  return "";
}

function extractNonStreamText(format, payload) {
  if (!payload || typeof payload !== "object") return "";
  if (format === "openai") {
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map((p) => p?.text ?? "").join("");
    return "";
  }
  if (format === "responses") {
    if (typeof payload.output_text === "string") return payload.output_text;
    if (Array.isArray(payload.output)) {
      return payload.output
        .flatMap((item) => item?.content ?? [])
        .filter((part) => typeof part?.text === "string")
        .map((part) => part.text)
        .join("");
    }
    return "";
  }
  if (format === "anthropic") {
    if (Array.isArray(payload.content)) {
      return payload.content
        .filter((block) => block?.type === "text" && typeof block.text === "string")
        .map((block) => block.text)
        .join("");
    }
    return "";
  }
  if (format === "gemini") {
    const items = Array.isArray(payload) ? payload : [payload];
    return items
      .flatMap((entry) => entry?.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => !part?.thought && typeof part?.text === "string")
      .map((part) => part.text)
      .join("");
  }
  return "";
}

async function sendProbeRequest({ baseUrl, apiKey, model, format, effort, prompt, expectedCount, timeoutMs }) {
  const req = buildApiRequest({ baseUrl, apiKey, model, format, effort, prompt });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} ${res.statusText}: ${errBody.slice(0, 300)}`);
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/event-stream") || !res.body) {
      const textBody = await res.text();
      let payload;
      try {
        payload = JSON.parse(textBody);
      } catch {
        throw new Error(
          `Expected JSON or SSE response, got ${contentType || "unknown content-type"}: ${textBody.slice(0, 200)}`
        );
      }
      return {
        text: extractNonStreamText(format, payload).trim(),
        capped: false,
        elapsed_ms: Date.now() - startedAt,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let accumulated = "";

    const processLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return false;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") return false;
      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return false;
      }
      const delta = extractDeltaFromEvent(format, parsed);
      if (!delta) return false;
      accumulated += delta;
      if (expectedCount > 0) {
        const completeNums = parseNumbers(accumulated.replace(/\d+$/, ""));
        if (completeNums.length >= expectedCount) {
          return true;
        }
      }
      return false;
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (processLine(line)) {
          controller.abort();
          return {
            text: accumulated.trim(),
            capped: true,
            elapsed_ms: Date.now() - startedAt,
          };
        }
      }
    }
    if (buffer.trim()) {
      processLine(buffer);
    }
    return {
      text: accumulated.trim(),
      capped: false,
      elapsed_ms: Date.now() - startedAt,
    };
  } catch (err) {
    if (err.name === "AbortError" && controller.signal.reason instanceof Error) {
      throw controller.signal.reason;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function pct(value, digits = 1) {
  return value === null || value === undefined ? "n/a" : `${(value * 100).toFixed(digits)}%`;
}

function signed(value, digits = 3) {
  if (value === null || value === undefined) return "n/a";
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function formatVerdictBanner(analysis) {
  const top = analysis.prediction;
  switch (analysis.verdict) {
    case "likely_gpt_6_3_astra":
      return `YES. Closest match is GPT-6.3 Astra (${pct(top.probability)} closed-set confidence, score ${top.score.toFixed(3)}).`;
    case "likely_older_astra":
      return `OLDER ASTRA. Closest match is ${top.display_name} (${pct(top.probability)} closed-set confidence), not GPT-6.3 Astra.`;
    case "not_astra":
      return `NO. Closest match is ${top.display_name} (${pct(top.probability)} closed-set confidence), not Astra.`;
    case "partial_match":
      return `PARTIAL (${analysis.used_outputs}/3 replies). Leading candidate is ${top.display_name} (score ${top.score.toFixed(3)}, confidence requires 3 valid replies).`;
    case "not_model":
      return "REJECTED. Sequence failed model-likeness validation (looks code-generated, sorted, or shuffled).";
    default:
      return `UNSCORABLE. ${analysis.reason || "Insufficient valid replies"}.`;
  }
}

function printHumanReport(analysis, extra = {}) {
  console.log(`Verdict: ${formatVerdictBanner(analysis)}`);
  if (extra.requestedModel) {
    console.log(`Requested model: ${extra.requestedModel} (${extra.format} @ ${extra.baseUrl})`);
  }
  console.log(
    `Detector: ${analysis.detector_meta.schema} | ${analysis.detector_meta.model_count} reference models | bank ${analysis.detector_meta.bank_built_at}`
  );
  console.log("");

  if (analysis.top_candidates.length > 0) {
    console.log("Top candidates (S = 0.5*F + 0.5*Q + delta):");
    for (const c of analysis.top_candidates) {
      const marker = c.model === "gpt-6.3-astra" ? " <-- target" : "";
      console.log(
        `  #${String(c.rank).padEnd(2)} ${c.display_name.padEnd(28)} prob=${pct(c.probability).padStart(6)}  S=${c.score.toFixed(3).padStart(6)}  F=${c.frequency_score.toFixed(3).padStart(6)}  Q=${c.positional_score.toFixed(3).padStart(6)}  delta=${signed(c.shortlist_delta)}${marker}`
      );
    }
    console.log("");
  }

  if (analysis.astra_family.length > 0) {
    console.log("Astra family positions:");
    for (const a of analysis.astra_family) {
      console.log(
        `  #${String(a.rank).padEnd(2)} ${a.display_name.padEnd(22)} prob=${pct(a.probability).padStart(6)}  S=${a.score.toFixed(3)}`
      );
    }
    console.log("");
  }

  if (analysis.per_reply_rankings.length > 0) {
    console.log("Per-reply check (catches mixed/split routing):");
    for (const r of analysis.per_reply_rankings) {
      const status = r.accepted ? "ok" : "rejected";
      const countStr = `${r.parsed_numbers}/${r.expected_count || "?"} (min ${r.minimum_numbers})`;
      const matchStr = r.accepted
        ? `top1=${r.top1_model} | gpt-6.3=#${r.gpt_6_3_rank} | gpt-6.2=#${r.gpt_6_2_rank}`
        : "below minimum";
      console.log(`  Reply ${r.index + 1} [${status}]: ${countStr} -> ${matchStr}`);
    }
    if (analysis.mixed_routing_signal.detected) {
      console.log(`  WARNING: ${analysis.mixed_routing_signal.note}`);
    }
    console.log("");
  }

  if (analysis.sequence_validation) {
    const s = analysis.sequence_validation;
    console.log(
      `Sequence validation: ${s.model_like ? "PASS" : "FAIL"} (autocorr=${s.autocorrelation.toFixed(4)} <= ${s.thresholds.autocorrelation}, small_step=${pct(s.small_step_share, 2)} <= ${pct(s.thresholds.small_step_share, 0)}, nearby_1to3=${pct(s.nearby_pair_share, 2)} <= ${pct(s.thresholds.nearby_pair_share, 0)})`
    );
  }

  if (analysis.astra_diagnostics) {
    const d = analysis.astra_diagnostics;
    const ref63 = ASTRA_REFERENCE_BENCHMARKS["gpt-6.3-astra"];
    const ref62 = ASTRA_REFERENCE_BENCHMARKS["gpt-6.2-astra"];
    console.log(
      `Astra diagnostics (advisory): short_steps(<=20)=${d.short_step_count}/${d.total_pairs} (${pct(d.short_step_rate, 2)}; ref 6.3 low ${pct(ref63.short_step_rate.low, 2)} / xhigh ${pct(ref63.short_step_rate.xhigh, 2)} / max ${pct(ref63.short_step_rate.max, 2)}, 6.2 all ${pct(ref62.short_step_rate.all, 2)}), mid_steps(21-50)=${pct(d.mid_step_rate, 2)} (ref 6.3 ${pct(ref63.mid_step_rate, 2)} vs 6.2 ${pct(ref62.mid_step_rate, 2)}), zero_end=${pct(d.zero_ending_rate, 2)}`
    );
  }

  console.log("");
  console.log(
    "Note: Confidence is a closed-set probability over the reference library only. An unlisted model still maps to its nearest neighbor."
  );
}

async function cmdPrompts(flags) {
  const count = flags.count ? Number(flags.count) : 3;
  const lang = flags.lang ? String(flags.lang) : "auto";
  const prompts = generatePrompts(count, { lang });
  if (flags.json) {
    console.log(JSON.stringify({ prompts }, null, 2));
    return;
  }
  for (let i = 0; i < prompts.length; i += 1) {
    const p = prompts[i];
    console.log(`=== Prompt ${i + 1} (${p.language}, expected_count=${p.expected_count}) ===`);
    console.log(p.prompt);
    console.log("");
  }
}

async function cmdSync(flags) {
  const loaded = await loadDetector({ ...flags, force: Boolean(flags.force || flags.refresh) });
  if (flags.json) {
    console.log(JSON.stringify({ path: loaded.path, ...loaded.meta }, null, 2));
    return;
  }
  console.log(`Cached detector at ${loaded.path}`);
  console.log(`Source: ${loaded.meta.source_url}`);
  console.log(`SHA-256: ${loaded.meta.sha256}`);
  console.log(`Models: ${loaded.meta.model_count} (bank_built_at ${loaded.meta.bank_built_at})`);
}

async function cmdScore(flags) {
  const outputs = readRepliesFromArgs(flags);
  const { detector, meta } = await loadDetector(flags);
  const topK = flags.top ? Number(flags.top) : 5;
  const analysis = analyzeReplies(outputs, detector, {
    allowPartial: !flags.strict,
    topK,
    includeAll: Boolean(flags.all),
  });
  analysis.detector_source = meta;
  if (flags.json) {
    console.log(JSON.stringify(analysis, null, 2));
    return;
  }
  printHumanReport(analysis);
}

async function cmdProbe(flags) {
  const baseUrl = flags["base-url"] ? String(flags["base-url"]) : "";
  const model = flags.model ? String(flags.model) : "";
  const apiKey =
    (flags["api-key"] ? String(flags["api-key"]) : "") ||
    process.env.ASTRA_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    "";

  if (!baseUrl || !model) {
    throw new Error("probe requires --base-url <url> and --model <id>.");
  }
  if (!apiKey) {
    throw new Error("probe requires --api-key <key> or an API key env var (ASTRA_API_KEY / OPENAI_API_KEY / API_KEY).");
  }

  const format = detectApiFormat(baseUrl, model, flags.format ? String(flags.format) : "auto");
  const lang = flags.lang ? String(flags.lang) : "auto";
  const effort = flags.effort ? String(flags.effort) : "";
  const timeoutMs = flags["timeout-ms"] ? Number(flags["timeout-ms"]) : 120000;
  const prompts = generatePrompts(3, { lang });

  const [loaded, responses] = await Promise.all([
    loadDetector(flags),
    Promise.all(
      prompts.map((p) =>
        sendProbeRequest({
          baseUrl,
          apiKey,
          model,
          format,
          effort,
          prompt: p.prompt,
          expectedCount: p.expected_count,
          timeoutMs,
        }).then(
          (res) => ({ ok: true, prompt: p, ...res }),
          (err) => ({ ok: false, prompt: p, text: "", error: err.message, elapsed_ms: 0 })
        )
      )
    ),
  ]);

  const outputs = responses.map((r) => ({
    id: r.prompt.id,
    language: r.prompt.language,
    expected_count: r.prompt.expected_count,
    text: r.text,
    capped: Boolean(r.capped),
    elapsed_ms: r.elapsed_ms,
    error: r.error || null,
  }));

  if (flags["save-replies"]) {
    writeFileSync(
      resolve(String(flags["save-replies"])),
      JSON.stringify(
        {
          requested_model: model,
          format,
          base_url: baseUrl,
          effort: effort || "default",
          collected_at: new Date().toISOString(),
          replies: outputs.map((o, idx) => ({ ...o, prompt: prompts[idx].prompt })),
        },
        null,
        2
      )
    );
  }

  const topK = flags.top ? Number(flags.top) : 5;
  const analysis = analyzeReplies(outputs, loaded.detector, {
    allowPartial: !flags.strict,
    topK,
    includeAll: Boolean(flags.all),
  });
  analysis.detector_source = loaded.meta;
  analysis.probe = {
    requested_model: model,
    base_url: baseUrl,
    format,
    effort: effort || "default",
    requests: outputs.map(({ id, language, expected_count, capped, elapsed_ms, error }) => ({
      id,
      language,
      expected_count,
      capped,
      elapsed_ms,
      error,
    })),
  };

  if (flags.json) {
    console.log(JSON.stringify(analysis, null, 2));
    return;
  }
  printHumanReport(analysis, { requestedModel: model, format, baseUrl });
  const failures = outputs.filter((o) => o.error);
  if (failures.length > 0) {
    console.log("\nRequest errors:");
    for (const f of failures) {
      console.log(`  ${f.id}: ${f.error}`);
    }
  }
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "help" || flags.help) {
    printHelp();
    return;
  }
  if (command === "prompts") return cmdPrompts(flags);
  if (command === "sync") return cmdSync(flags);
  if (command === "score") return cmdScore(flags);
  if (command === "probe") return cmdProbe(flags);
  throw new Error(`Unknown command "${command}". Run with --help to see usage.`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
