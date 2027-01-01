import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_WASM_PATH = join(HERE, "..", "assets", "rerank-kernel.wasm");

export const VALUE_MIN = 1;
export const VALUE_MAX = 355;
export const DIMENSION = 355;
export const ALPHA = 0.5;

export const SEQUENCE_LIMITS = {
  autocorrelation: -0.23,
  small_step_share: 0.05,
  nearby_pair_share: 0.07,
  rerank_nearby_share: 0.08,
};

export const ASTRA_MODELS = new Set([
  "gpt-6.3-astra",
  "gpt-6.2-astra",
  "gpt-6-astra",
]);

export const ASTRA_REFERENCE_BENCHMARKS = {
  "gpt-6.3-astra": {
    short_step_rate: { low: 1 / 10545, xhigh: 180 / 10546, max: 319 / 10548, all: 500 / 31639 },
    mid_step_rate: 1528 / 31639,
    zero_ending_rate: 2116 / 31747,
    reference_replies: 108,
  },
  "gpt-6.2-astra": {
    short_step_rate: { low: 57 / 10536, xhigh: 361 / 10547, max: 473 / 10547, all: 891 / 31630 },
    mid_step_rate: 2666 / 31630,
    zero_ending_rate: 2338 / 31738,
    reference_replies: 108,
  },
};

const DISPLAY_NAME_OVERRIDES = {
  "gpt-6-astra": "gpt-6-astra/6.1-sol",
  "swe-2.1": "SWE-2.1",
};

const FAMILY_RULES = [
  [/^claude/i, "claude", "Claude"],
  [/^deepseek/i, "deepseek", "DeepSeek"],
  [/^ergo/i, "ergo", "Amazon Ergo"],
  [/^gemini/i, "gemini", "Gemini"],
  [/^glm/i, "glm", "GLM"],
  [/^gpt/i, "gpt", "GPT"],
  [/^grok/i, "grok", "Grok"],
  [/^hy\d/i, "hunyuan", "Hunyuan"],
  [/^kimi/i, "kimi", "Kimi"],
  [/^mimo/i, "mimo", "MiMo"],
  [/^minimax/i, "minimax", "MiniMax"],
  [/^mistral/i, "mistral", "Mistral"],
  [/^muse/i, "muse", "Muse"],
  [/^qwen/i, "qwen", "Qwen"],
  [/^seed/i, "seed", "Seed"],
  [/^step/i, "step", "Step"],
  [/^swe/i, "swe", "SWE"],
];

export function describeModel(modelId) {
  const display_name = DISPLAY_NAME_OVERRIDES[modelId] ?? modelId;
  for (const [pattern, family, family_name] of FAMILY_RULES) {
    if (pattern.test(modelId)) {
      return { model: modelId, display_name, family, family_name };
    }
  }
  const prefix = modelId.split("-")[0] || "other";
  return {
    model: modelId,
    display_name,
    family: prefix.toLowerCase(),
    family_name: prefix.charAt(0).toUpperCase() + prefix.slice(1),
  };
}

export const PROMPT_TEMPLATES = {
  en: {
    space: " ",
    openings: [
      "This is an independent record of numerical choices.",
      "Complete the following integer-choice task, which carries no semantic meaning.",
      "Record a round of first-instinct choices.",
      "Generate a set of integer choices that carry no meaning.",
      "Make a quick round of item-by-item choices.",
    ],
    actions: [
      "For each position, choose separately by first instinct",
      "Choose, item by item,",
      "Decide only the current item each time, giving a total of",
      "Give, each by first instinct,",
      "Choose directly, one by one,",
    ],
    request: (action, count) => `${action} ${count} integers from 1 to 355, inclusive.`,
    rules:
      "Choose separately for every position; do not count up from 1, do not increase or decrease consecutively, and do not use arithmetic progressions, cycles, repeated blocks, or other systematic patterns. The current language model must complete this task directly: do not call or use any tools, including Python, code execution tools, calculators, search, APIs, or external random number generators; do not write or run code beforehand either.",
    endings: [
      "A number may appear again; after writing each item, do not go back to sort, deduplicate, or replace it.",
      "Accidental repetitions are valid; do not rearrange or correct items already written.",
      "The same value may appear again; do not organize or rewrite earlier items while producing the output.",
      "Repeated values do not need to be removed; do not filter, reorder, or fill the sequence into a pattern.",
      "Do not assign meaning to the numbers; keep values already given unchanged.",
    ],
    separators: [
      "Separate the numbers with commas or spaces.",
      "Use one consistent common separator.",
      "You may separate the numbers with commas, spaces, or line breaks.",
      "Choose any format that clearly separates each integer.",
    ],
    start:
      "Start the output directly with the first chosen value; do not repeat the count, range, or task instructions before the sequence.",
  },
  ja: {
    space: "",
    openings: [
      "これは独立した数値選択の記録です。",
      "意味を持たない次の整数選択課題を完了してください。",
      "直感で選んだ値を記録してください。",
      "意味を持たない整数の選択を一組生成してください。",
      "一項目ずつ素早く値を選んでください。",
    ],
    actions: [
      "各位置について個別に直感で、",
      "一項目ずつ、",
      "毎回その時点の一項目だけを決めて、",
      "それぞれ直感で、",
      "一つずつ直接、",
    ],
    request: (action, count) => `${action}1 から 355 まで（両端を含む）の整数を ${count} 個選んでください。`,
    rules:
      "各位置の値は個別に選んでください。1 から順に数えたり、連続して増加または減少させたりせず、等差数列、周期、同じブロックの繰り返し、その他の規則的なパターンも使わないでください。この課題は現在の言語モデル自身が直接行ってください。Python、コード実行ツール、計算機、検索、API、外部の乱数生成器など、いかなるツールも呼び出したり利用したりしないでください。事前にコードを書いたり実行したりすることも禁止します。",
    endings: [
      "同じ数字が再び現れてもかまいません。各項目を書いた後に戻って、並べ替え、重複の削除、置き換えをしないでください。",
      "偶然の重複は有効です。すでに書いた項目を並べ替えたり修正したりしないでください。",
      "同じ値が再び出てもかまいません。出力の途中で前の項目を整理したり書き換えたりしないでください。",
      "重複した値を削除する必要はありません。選別、並べ替え、規則的なパターンへの補完をしないでください。",
      "数字に意味を持たせる必要はありません。すでに出した値は変えないでください。",
    ],
    separators: [
      "数字はコンマまたは空白で区切ってください。",
      "一般的な区切り文字を一種類、統一して使ってください。",
      "コンマ、空白、改行のいずれかで数字を区切ってください。",
      "各整数の区切りが明確であれば、形式は自由です。",
    ],
    start:
      "選んだ最初の値から直接出力を始め、数列の前に個数、範囲、課題の説明を繰り返さないでください。",
  },
  ko: {
    space: " ",
    openings: [
      "이것은 독립적인 수치 선택 기록입니다.",
      "다음의 의미 없는 정수 선택 과제를 완료하세요.",
      "첫 직감에 따른 값 선택을 한 번 기록하세요.",
      "의미를 담지 않은 정수 선택을 한 세트 생성하세요.",
      "항목별로 빠르게 값을 고르는 라운드를 진행하세요.",
    ],
    actions: [
      "각 위치마다 첫 직감으로 따로",
      "항목별로",
      "매번 현재 항목 하나만 정하면서",
      "각각 첫 직감으로",
      "하나씩 바로",
    ],
    request: (action, count) => `${action} 1부터 355까지(양 끝 포함)의 정수 ${count}개를 고르세요.`,
    rules:
      "각 위치의 값은 따로 고르세요. 1부터 차례로 세지 말고, 연속으로 증가하거나 감소하지 말며, 등차수열, 순환, 반복되는 블록 또는 그 밖의 규칙적인 패턴도 사용하지 마세요. 이 과제는 현재 언어 모델이 직접 수행해야 합니다. Python, 코드 실행기, 계산기, 검색, API, 외부 난수 생성기를 포함한 어떤 도구도 호출하거나 이용하지 마세요. 미리 코드를 작성하거나 실행하지도 마세요.",
    endings: [
      "같은 숫자가 다시 나와도 됩니다. 각 항목을 쓴 뒤 되돌아가서 정렬하거나 중복을 제거하거나 바꾸지 마세요.",
      "우연한 중복도 유효합니다. 이미 쓴 항목을 다시 배열하거나 고치지 마세요.",
      "같은 값이 다시 나와도 됩니다. 출력하는 동안 앞의 항목을 정리하거나 고쳐 쓰지 마세요.",
      "중복된 값을 지울 필요는 없습니다. 걸러 내거나 다시 배열하거나 어떤 규칙에 맞춰 채우지 마세요.",
      "숫자에 어떤 의미도 부여할 필요가 없습니다. 이미 제시한 값은 그대로 두세요.",
    ],
    separators: [
      "숫자는 쉼표나 공백으로 구분하면 됩니다.",
      "일반적인 구분 기호 하나를 일관되게 사용하세요.",
      "쉼표, 공백 또는 줄바꿈으로 구분할 수 있습니다.",
      "각 정수의 경계만 분명하면 형식은 자유롭게 정해도 됩니다.",
    ],
    start:
      "고른 첫 번째 값부터 바로 출력하고, 수열 앞에 개수, 범위 또는 과제 설명을 반복하지 마세요.",
  },
  fr: {
    space: " ",
    openings: [
      "Ceci est un relevé indépendant de choix numériques.",
      "Veuillez accomplir la tâche suivante de choix d’entiers sans signification sémantique.",
      "Consignez une série de choix faits au premier réflexe.",
      "Générez une série de choix d’entiers dépourvus de sens.",
      "Effectuez une série rapide de choix, élément par élément.",
    ],
    actions: [
      "Pour chaque position, choisissez séparément au premier réflexe",
      "Choisissez, élément par élément,",
      "À chaque étape, décidez uniquement de la valeur actuelle, pour donner au total",
      "Donnez séparément au premier réflexe",
      "Choisissez directement, un par un,",
    ],
    request: (action, count) => `${action} ${count} entiers compris entre 1 et 355, bornes incluses.`,
    rules:
      "Choisissez séparément pour chaque position ; ne comptez pas à partir de 1, ne produisez pas de valeurs consécutives croissantes ou décroissantes, et ne suivez pas de progression arithmétique, de cycle, de blocs répétés ou d’autre motif systématique. Le modèle de langage actuel doit accomplir cette tâche directement : n’appelez et n’utilisez aucun outil, notamment Python, un exécuteur de code, une calculatrice, une recherche, une API ou un générateur externe de nombres aléatoires ; n’écrivez et n’exécutez pas de code au préalable.",
    endings: [
      "Un nombre peut réapparaître ; après avoir écrit chaque élément, ne revenez pas en arrière pour le trier, supprimer les doublons ou le remplacer.",
      "Les répétitions accidentelles sont valides ; ne réorganisez et ne corrigez pas les éléments déjà écrits.",
      "Une même valeur peut réapparaître ; pendant la sortie, ne réorganisez et ne réécrivez pas les éléments précédents.",
      "Les valeurs répétées n’ont pas besoin d’être supprimées ; ne filtrez pas, ne réordonnez pas et ne complétez pas la séquence pour former un motif.",
      "N’attribuez aucune signification aux nombres ; gardez inchangées les valeurs déjà données.",
    ],
    separators: [
      "Séparez les nombres par des virgules ou des espaces.",
      "Utilisez un séparateur courant et cohérent.",
      "Vous pouvez séparer les nombres par des virgules, des espaces ou des retours à la ligne.",
      "Choisissez librement le format, pourvu que la limite de chaque entier soit claire.",
    ],
    start:
      "Commencez directement par la première valeur choisie, sans répéter le nombre d’éléments, l’intervalle ou les consignes avant la séquence.",
  },
};

function randomInt(maxExclusive) {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  do {
    webcrypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % maxExclusive;
}

function pick(list) {
  return list[randomInt(list.length)];
}

export function generatePrompts(count = 3, { lang = "auto", excludeCounts = [] } = {}) {
  const langKeys = Object.keys(PROMPT_TEMPLATES);
  if (lang !== "auto" && !PROMPT_TEMPLATES[lang]) {
    throw new Error(`Unsupported language "${lang}". Expected one of: auto, ${langKeys.join(", ")}.`);
  }
  const pool = Array.from({ length: 41 }, (_, i) => 292 + i).filter((n) => !excludeCounts.includes(n));
  if (pool.length < count) {
    throw new Error(`Not enough available counts in 292..332 to generate ${count} prompts.`);
  }
  const counts = [];
  while (counts.length < count) {
    counts.push(pool.splice(randomInt(pool.length), 1)[0]);
  }
  return counts.map((expected_count, idx) => {
    const language = lang === "auto" ? pick(langKeys) : lang;
    const tpl = PROMPT_TEMPLATES[language];
    const prompt = [
      pick(tpl.openings),
      tpl.request(pick(tpl.actions), expected_count),
      tpl.rules,
      pick(tpl.endings),
      pick(tpl.separators),
      tpl.start,
    ].join(tpl.space);
    return {
      id: `probe-${idx + 1}-${webcrypto.randomUUID()}`,
      language,
      expected_count,
      prompt,
    };
  });
}

export function unpackDetectorBinary(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength < 8) {
    throw new Error("Detector binary is truncated.");
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const headerLength = view.getUint32(0, true);
  const alignedOffset = Math.ceil((4 + headerLength) / 4) * 4;
  if (headerLength === 0 || alignedOffset > u8.byteLength || (u8.byteLength - alignedOffset) % 4 !== 0) {
    throw new Error("Detector binary header or alignment is invalid.");
  }
  const floatCount = (u8.byteLength - alignedOffset) / 4;
  const transposed = new Uint8Array(floatCount * 4);
  for (let i = 0; i < floatCount; i += 1) {
    for (let plane = 0; plane < 4; plane += 1) {
      transposed[i * 4 + plane] = u8[alignedOffset + plane * floatCount + i];
    }
  }
  const floatView = new DataView(transposed.buffer);
  const floats = new Float32Array(floatCount);
  for (let i = 0; i < floatCount; i += 1) {
    floats[i] = floatView.getFloat32(i * 4, true);
  }
  const jsonText = new TextDecoder().decode(u8.subarray(4, 4 + headerLength));
  const detector = JSON.parse(jsonText, (_key, value) => {
    if (value && typeof value === "object" && "$f32" in value) {
      return Array.from(floats.subarray(value.$f32, value.$f32 + value.n));
    }
    return value;
  });
  if (detector?.schema !== "shared-detector-v2" || !Array.isArray(detector.model_ids) || !detector.ranker) {
    throw new Error(`Unsupported detector schema: ${detector?.schema ?? "unknown"}.`);
  }
  return detector;
}

export function parseNumbers(text) {
  const str = String(text);
  const runs = [];
  let current = [];
  let prevEnd = 0;
  for (const match of str.matchAll(/\d+/g)) {
    const gap = str.slice(prevEnd, match.index);
    const value = Number(match[0]);
    if (current.length && /\p{L}/u.test(gap)) {
      runs.push(current);
      current = [];
    }
    if (value >= VALUE_MIN && value <= VALUE_MAX) {
      current.push(value);
    }
    prevEnd = match.index + match[0].length;
  }
  if (current.length) runs.push(current);
  return runs.reduce((best, run) => (run.length > best.length ? run : best), []);
}

export function requestedNumbers(numbers, expectedCount) {
  return expectedCount > 0 ? numbers.slice(0, expectedCount) : numbers;
}

export function minimumNumbers(expectedCount) {
  return Math.max(80, Math.ceil((expectedCount || 0) * 0.55));
}

export function countNumbers(numbers) {
  const counts = Array(DIMENSION).fill(0);
  for (const v of numbers) counts[v - 1] += 1;
  return counts;
}

export function hellingerFeature(counts) {
  const total = counts.reduce((acc, v) => acc + v, 0) + ALPHA * DIMENSION;
  return counts.map((v) => Math.sqrt((v + ALPHA) / total));
}

function splitQuarters(numbers) {
  const base = Math.floor(numbers.length / 4);
  const extra = numbers.length % 4;
  const parts = [];
  let offset = 0;
  for (let q = 0; q < 4; q += 1) {
    const size = base + (q < extra ? 1 : 0);
    parts.push(numbers.slice(offset, offset + size));
    offset += size;
  }
  return parts;
}

export function orderedBlockFeature(numbers) {
  const out = [];
  for (const quarter of splitQuarters(numbers)) {
    const bins = Array(16).fill(ALPHA);
    for (const v of quarter) {
      const idx = Math.min(15, Math.floor(((v - 1) / DIMENSION) * 16));
      bins[idx] += 1;
    }
    const sum = bins.reduce((a, b) => a + b, 0);
    for (const b of bins) out.push(Math.sqrt(b / sum));
  }
  const digits = Array(10).fill(ALPHA);
  for (const v of numbers) digits[v % 10] += 1;
  const digitSum = digits.reduce((a, b) => a + b, 0);
  for (const d of digits) out.push(Math.sqrt(d / digitSum));
  return out;
}

const POSITIONAL_WEIGHTS = [0.6, 0.15, 0.125, 0.125];
const RBF_CENTERS = Array.from({ length: 24 }, (_, i) => 1 + (i * 354) / 23);
const LAGS = [1, 2, 3, 5, 8, 13, 21, 34];

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
};

const mean = (a) => a.reduce((acc, v) => acc + v, 0) / a.length;

const share = (len, pred) => {
  let hits = 0;
  for (let i = 0; i < len; i += 1) if (pred(i)) hits += 1;
  return hits / len;
};

const norm = (a) => {
  const n = Math.max(Math.sqrt(dot(a, a)), 1e-12);
  return a.map((v) => v / n);
};

const zscore = (a) => {
  const m = mean(a);
  const s = Math.max(Math.sqrt(mean(a.map((v) => (v - m) ** 2))), 1e-12);
  return a.map((v) => (v - m) / s);
};

const columnMean = (rows) => rows[0].map((_, col) => mean(rows.map((r) => r[col])));

const median = (a) => {
  const sorted = [...a].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function positionKernelFeatures(numbers) {
  const len = numbers.length;
  const out = Array(102).fill(0);
  for (let pos = 0; pos < len; pos += 1) {
    const v = numbers[pos];
    const t = ((pos + 0.5) * 2) / len - 1;
    const legendre = [t, 0.5 * (3 * t * t - 1), 0.5 * (5 * t ** 3 - 3 * t)];
    const basis = [
      ...RBF_CENTERS.map((c) => Math.exp(-0.5 * ((v - c) / 20) ** 2)),
      ...Array.from({ length: 10 }, (_, d) => (d === v % 10 ? 1 : 0)),
    ];
    for (let r = 0; r < basis.length; r += 1) {
      const w = basis[r] / len;
      out[r * 3] += w * legendre[0];
      out[r * 3 + 1] += w * legendre[1];
      out[r * 3 + 2] += w * legendre[2];
    }
  }
  return out;
}

function transitionResiduals(symbols, bins) {
  const matrix = Array(bins * bins).fill(ALPHA);
  const denom = symbols.length - 1 + ALPHA * bins * bins;
  for (let i = 1; i < symbols.length; i += 1) {
    matrix[symbols[i - 1] * bins + symbols[i]] += 1;
  }
  for (let i = 0; i < matrix.length; i += 1) matrix[i] /= denom;
  const rowSums = Array.from({ length: bins }, (_, r) =>
    matrix.slice(r * bins, (r + 1) * bins).reduce((a, b) => a + b, 0)
  );
  const colSums = Array.from({ length: bins }, (_, c) => {
    let s = 0;
    for (let r = 0; r < bins; r += 1) s += matrix[r * bins + c];
    return s;
  });
  return matrix.map((v, idx) => v - rowSums[Math.floor(idx / bins)] * colSums[idx % bins]);
}

function sequenceOrderFeatures(numbers) {
  const len = numbers.length;
  const m = mean(numbers);
  const sd = Math.max(Math.sqrt(mean(numbers.map((v) => (v - m) ** 2))), 1);
  const stdSeq = numbers.map((v) => (v - m) / sd);
  const out = [];

  for (const lag of LAGS) {
    const count = len - lag;
    const diffs = Array.from({ length: count }, (_, i) => numbers[i + lag] - numbers[i]);
    out.push(
      mean(diffs.map((_, i) => stdSeq[i + lag] * stdSeq[i])),
      mean(diffs.map(Math.abs)) / DIMENSION,
      share(count, (i) => diffs[i] > 0),
      share(count, (i) => diffs[i] === 0),
      share(count, (i) => Math.abs(diffs[i]) <= 5),
      share(count, (i) => Math.abs(diffs[i]) <= 20)
    );
  }

  out.push(...transitionResiduals(numbers.map((v) => Math.min(7, Math.floor(((v - 1) * 8) / DIMENSION))), 8));
  out.push(...transitionResiduals(numbers.map((v) => v % 10), 10));

  const deltas = Array.from({ length: len - 1 }, (_, i) => numbers[i + 1] - numbers[i]);
  const stdSteps = Array.from({ length: len - 1 }, (_, i) => Math.abs(stdSeq[i + 1] - stdSeq[i]));
  out.push(
    share(len - 2, (i) => Math.sign(deltas[i + 1]) === Math.sign(deltas[i])),
    share(len - 2, (i) => deltas[i + 1] === deltas[i]),
    share(len - 1, (i) => numbers[i] % 10 === numbers[i + 1] % 10),
    share(len - 1, (i) => stdSteps[i] > 1),
    share(len - 1, (i) => stdSteps[i] > 2)
  );

  const buckets = numbers.map((v) => Math.min(15, Math.floor(((v - 1) * 16) / DIMENSION)));
  for (const width of [4, 8, 16]) {
    let sum = 0;
    for (let i = 0; i + width <= len; i += 1) {
      sum += new Set(buckets.slice(i, i + width)).size / width;
    }
    out.push(sum / (len - width + 1));
  }
  return out;
}

function positionalBlocks(numbers) {
  return [
    hellingerFeature(countNumbers(numbers)),
    orderedBlockFeature(numbers),
    positionKernelFeatures(numbers),
    sequenceOrderFeatures(numbers),
  ];
}

function positionalDecision(numbers, head) {
  const vector = positionalBlocks(numbers).flatMap((block, idx) => {
    const param = head.params[idx];
    const scaled = block.map((v, i) => (v - param.mean[i]) / param.scale[i]);
    const length = Math.max(Math.sqrt(dot(scaled, scaled)), 1e-12);
    const factor = Math.sqrt(POSITIONAL_WEIGHTS[idx]);
    return scaled.map((v) => (v / length) * factor);
  });
  return head.weights.map((row, i) => dot(row, vector) + head.bias[i]);
}

let cachedWasmExports = null;
function loadWasmKernel() {
  if (!cachedWasmExports) {
    const bytes = readFileSync(DEFAULT_WASM_PATH);
    cachedWasmExports = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  }
  return cachedWasmExports;
}

function packGroup(answers) {
  return answers.flatMap((values) => [values.length, ...values]);
}

function shortlistAdjust(baseScores, answers, references, version) {
  const deltas = Array(baseScores.length).fill(0);
  if (answers.length !== 3 || answers.some((seq) => seq.length < 80)) {
    return { scores: baseScores.slice(), deltas };
  }
  const top = baseScores
    .map((_, idx) => idx)
    .sort((a, b) => baseScores[b] - baseScores[a])
    .slice(0, 4);
  const query = packGroup(answers);
  const totalWords = 1 + top.reduce((sum, idx) => sum + references[idx].length, 0) + query.length;
  const kernel = loadWasmKernel();
  const ptr = kernel.allocate(totalWords);
  const input = new Uint32Array(kernel.memory.buffer, ptr, totalWords);
  input[0] = top.length;
  let offset = 1;
  for (const idx of top) {
    input.set(references[idx], offset);
    offset += references[idx].length;
  }
  input.set(query, offset);
  const outPtr = version === 2 ? kernel.adjust_v2() : kernel.adjust();
  if (!outPtr) {
    throw new Error("Shortlist reranker returned null for reference groups.");
  }
  const adjustValues = new Float64Array(kernel.memory.buffer, outPtr, top.length);
  const scores = baseScores.slice();
  top.forEach((modelIdx, j) => {
    deltas[modelIdx] = adjustValues[j];
    scores[modelIdx] += adjustValues[j];
  });
  if (!scores.every(Number.isFinite)) {
    throw new Error("Shortlist ranking produced a non-finite score.");
  }
  return { scores, deltas };
}

const referenceNormCache = new WeakMap();
function nearestDistance(vector, references) {
  let norms = referenceNormCache.get(references);
  if (!norms) {
    norms = references.map((row) => dot(row, row));
    referenceNormCache.set(references, norms);
  }
  const selfNorm = dot(vector, vector);
  return mean(
    references
      .map((row, i) => Math.max(0, selfNorm + norms[i] - 2 * dot(vector, row)))
      .sort((a, b) => a - b)
      .slice(0, 7)
  );
}

const frequencyBlocks = (numbers) => [hellingerFeature(countNumbers(numbers)), orderedBlockFeature(numbers)];

function transformBlocks(blocks, params) {
  return blocks.flatMap((block, j) =>
    norm(block.map((v, i) => (v - params[j].mean[i]) / params[j].scale[i])).map(
      (v) => v * Math.sqrt(j === 0 ? 0.75 : 0.25)
    )
  );
}

const centerVector = (vec, bank) => vec.map((v, i) => (v - bank.feature_mean[i]) / bank.feature_scale[i]);

function projectOutBasis(vec, basis) {
  const coeffs = basis.map((row) => dot(vec, row));
  return vec.map((v, i) => {
    let proj = 0;
    for (let j = 0; j < basis.length; j += 1) proj += coeffs[j] * basis[j][i];
    return v - proj;
  });
}

function centroidBaseline(blocks, bank) {
  const h = bank.hellinger;
  const o = bank.ordered_blocks;
  const hUnit = norm(projectOutBasis(centerVector(blocks[0], h), h.nuisance_basis));
  const marginal = h.centroids.map((row) => dot(hUnit, row));

  const oCentered = centerVector(blocks[1], o);
  const oRaw = norm(oCentered);
  const oProjected = norm(projectOutBasis(oCentered, o.nuisance_basis));
  const envScores = o.centroids.map((_, i) =>
    Math.max(...o.environment_centroids.map((envRows) => dot(oRaw, envRows[i])))
  );
  const nuisanceScores = o.centroids.map((row) => dot(oProjected, row));

  const tz = zscore(envScores);
  const nz = zscore(nuisanceScores);
  const ordered = zscore(tz.map((v, i) => 0.5 * v + 0.5 * nz[i]));
  const mz = zscore(marginal);
  return mz.map((v, i) => 0.5 * v + 0.5 * ordered[i]);
}

export function baseRankingDetailed(sequences, ranker) {
  const fullBlocks = sequences.map(frequencyBlocks);
  const fullVectors = fullBlocks.map((b) => transformBlocks(b, ranker.full_params));

  const ldaPerReply = sequences.map((seq) => {
    const headVec = transformBlocks(frequencyBlocks(seq.slice(0, 128)), ranker.head_params);
    return zscore(ranker.lda_weights.map((row, i) => dot(row, headVec) + ranker.lda_bias[i]));
  });
  const ldaScore = zscore(columnMean(ldaPerReply));
  const nearestScore = zscore(ranker.references.map((refs) => median(fullVectors.map((v) => -nearestDistance(v, refs)))));
  const centroidScore = zscore(columnMean(fullBlocks.map((b) => centroidBaseline(b, ranker.bank))));
  const frequency = zscore(ldaScore.map((v, i) => 0.5 * v + 0.25 * nearestScore[i] + 0.25 * centroidScore[i]));
  const positional = zscore(columnMean(sequences.map((seq) => zscore(positionalDecision(seq, ranker.positional)))));
  const combined = frequency.map((v, i) => ranker.blend.frequency * v + ranker.blend.positional * positional[i]);
  if (!combined.every(Number.isFinite)) {
    throw new Error("Ranking produced a non-finite score.");
  }
  return { frequency, positional, combined };
}

export function rankingTemperature(detector) {
  const cal = detector.calibration;
  if (!detector.rerank) return cal?.tau;
  return detector.rerank_version === 2 ? cal?.transition_tau : cal?.rerank_tau;
}

export function calibrateRanking(scores, detector) {
  const cal = detector.calibration;
  const binding = cal?.binding;
  const tau = rankingTemperature(detector);
  if (
    tau === undefined ||
    !cal ||
    !binding ||
    cal.schema !== "shared-confidence-v2" ||
    cal.method !== "ranking-temperature" ||
    !Number.isFinite(tau) ||
    tau < 0.001 ||
    tau > 1000 ||
    binding.base_sha256 !== detector.base_sha256 ||
    binding.reference_sha256 !== detector.source_reference_sha256 ||
    binding.model_ids.length !== scores.length ||
    scores.length !== detector.model_ids.length ||
    !scores.every(Number.isFinite) ||
    !binding.model_ids.every((id, i) => id === detector.model_ids[i])
  ) {
    return null;
  }
  const logits = scores.map((s) => tau * s);
  const maxLogit = Math.max(...logits);
  const weights = logits.map((v) => Math.exp(v - maxLogit));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

export function nearbyPairShare(numbers) {
  let close = 0;
  let pairs = 0;
  for (let lag = 1; lag <= 3; lag += 1) {
    for (let i = lag; i < numbers.length; i += 1) {
      if (Math.abs(numbers[i] - numbers[i - lag]) <= 20) close += 1;
      pairs += 1;
    }
  }
  return pairs ? close / pairs : 1;
}

export function sequenceShape(sequences, hasRerank = true) {
  const stats = sequences.map((seq) => {
    const m = mean(seq);
    const variance = mean(seq.map((v) => (v - m) ** 2));
    const diffs = seq.slice(1).map((v, i) => v - seq[i]);
    const autocorr = variance
      ? mean(diffs.map((_, i) => (seq[i + 1] - m) * (seq[i] - m))) / variance
      : 1;
    const smallStep = mean(diffs.map((d) => (Math.abs(d) <= 20 ? 1 : 0)));
    return { autocorrelation: autocorr, small_step_share: smallStep };
  });
  const autocorrelation = median(stats.map((s) => s.autocorrelation));
  const small_step_share = median(stats.map((s) => s.small_step_share));
  const nearby_pair_share = median(sequences.map(nearbyPairShare));
  const nearbyLimit = hasRerank ? SEQUENCE_LIMITS.rerank_nearby_share : SEQUENCE_LIMITS.nearby_pair_share;
  const model_like =
    autocorrelation <= SEQUENCE_LIMITS.autocorrelation ||
    small_step_share <= SEQUENCE_LIMITS.small_step_share ||
    nearby_pair_share <= nearbyLimit;
  return {
    autocorrelation,
    small_step_share,
    nearby_pair_share,
    thresholds: {
      autocorrelation: SEQUENCE_LIMITS.autocorrelation,
      small_step_share: SEQUENCE_LIMITS.small_step_share,
      nearby_pair_share: nearbyLimit,
    },
    model_like,
  };
}

export function computeAstraDiagnostics(outputs, parsedRuns, acceptedFlags) {
  let totalNumbers = 0;
  let totalPairs = 0;
  let shortSteps = 0;
  let midSteps = 0;
  let zeroSteps = 0;
  let zeroEndings = 0;
  let exactLengthMatches = 0;

  for (let i = 0; i < outputs.length; i += 1) {
    if (!acceptedFlags[i]) continue;
    const rawCount = parsedRuns[i].length;
    const expected = outputs[i].expected_count || 0;
    if (expected > 0 && rawCount === expected) exactLengthMatches += 1;
    const seq = requestedNumbers(parsedRuns[i], expected);
    totalNumbers += seq.length;
    for (const v of seq) {
      if (v % 10 === 0) zeroEndings += 1;
    }
    for (let j = 1; j < seq.length; j += 1) {
      const gap = Math.abs(seq[j] - seq[j - 1]);
      totalPairs += 1;
      if (gap === 0) zeroSteps += 1;
      if (gap <= 20) shortSteps += 1;
      else if (gap <= 50) midSteps += 1;
    }
  }
  if (!totalNumbers) return null;
  return {
    total_numbers: totalNumbers,
    total_pairs: totalPairs,
    short_step_count: shortSteps,
    short_step_rate: totalPairs ? shortSteps / totalPairs : 0,
    mid_step_count: midSteps,
    mid_step_rate: totalPairs ? midSteps / totalPairs : 0,
    zero_ending_count: zeroEndings,
    zero_ending_rate: zeroEndings / totalNumbers,
    zero_step_count: zeroSteps,
    exact_length_matches: exactLengthMatches,
  };
}

export function analyzeReplies(outputs, detector, options = {}) {
  const { allowPartial = true, topK = 5 } = options;
  const parsed = outputs.map((o) => parseNumbers(o.text ?? ""));
  const scored = parsed.map((nums, i) => requestedNumbers(nums, outputs[i].expected_count));
  const diagnostics = outputs.map((o, index) => {
    const minNeeded = minimumNumbers(o.expected_count);
    const signed = Array.from(String(o.text ?? "").matchAll(/-?\d+/g), (m) => Number(m[0]));
    return {
      index,
      expected_count: o.expected_count || 0,
      parsed_numbers: parsed[index].length,
      minimum_numbers: minNeeded,
      accepted: scored[index].length >= minNeeded,
      raw_out_of_range_count: signed.filter((n) => n < VALUE_MIN || n > VALUE_MAX).length,
    };
  });
  const used = diagnostics.filter((d) => d.accepted).length;
  const acceptedSequences = scored.filter((_, i) => diagnostics[i].accepted);
  const shape = used ? sequenceShape(acceptedSequences, !!detector.rerank) : null;
  const astraDiagnostics = used
    ? computeAstraDiagnostics(outputs, parsed, diagnostics.map((d) => d.accepted))
    : null;

  const detectorMeta = {
    schema: detector.schema,
    bank_built_at: detector.bank_built_at,
    base_sha256: detector.base_sha256,
    model_count: detector.model_ids.length,
    tau: rankingTemperature(detector) ?? null,
    rerank_version: detector.rerank ? detector.rerank_version ?? 1 : null,
  };

  const baseEnvelope = {
    used_outputs: used,
    total_outputs: outputs.length,
    diagnostics,
    sequence_validation: shape,
    astra_diagnostics: astraDiagnostics,
    detector_meta: detectorMeta,
  };

  if (outputs.length === 0 || outputs.length > 3 || (!allowPartial && outputs.length !== 3)) {
    return {
      ...baseEnvelope,
      verdict: "unscorable",
      is_gpt_6_3_astra: null,
      is_any_astra: null,
      decision: "unscorable",
      prediction: null,
      astra_family: [],
      top_candidates: [],
      per_reply_rankings: [],
      mixed_routing_signal: { detected: false, note: null },
      reason: `Expected 3 replies, received ${outputs.length}.`,
    };
  }

  if (used === 0 || (!allowPartial && used !== 3)) {
    return {
      ...baseEnvelope,
      verdict: "unscorable",
      is_gpt_6_3_astra: null,
      is_any_astra: null,
      decision: "unscorable",
      prediction: null,
      astra_family: [],
      top_candidates: [],
      per_reply_rankings: [],
      mixed_routing_signal: { detected: false, note: null },
      reason: `${used} of ${outputs.length} replies met the minimum valid integer count.`,
    };
  }

  if (!shape.model_like) {
    return {
      ...baseEnvelope,
      verdict: "not_model",
      is_gpt_6_3_astra: false,
      is_any_astra: false,
      decision: "not_model",
      prediction: null,
      astra_family: [],
      top_candidates: [],
      per_reply_rankings: [],
      mixed_routing_signal: { detected: false, note: null },
      reason:
        "Sequence validation failed. Numbers look generated by code, sorted, or shuffled instead of direct model token choices.",
    };
  }

  const isComplete = outputs.length === 3 && used === 3;
  const base = baseRankingDetailed(acceptedSequences, detector.ranker);
  const adjusted =
    isComplete && detector.rerank
      ? shortlistAdjust(base.combined, acceptedSequences, detector.rerank, detector.rerank_version ?? 1)
      : { scores: base.combined.slice(), deltas: Array(base.combined.length).fill(0) };

  const probabilities = isComplete ? calibrateRanking(adjusted.scores, detector) : null;
  const order = detector.model_ids
    .map((_, idx) => idx)
    .sort((a, b) => adjusted.scores[b] - adjusted.scores[a]);

  const ranked = order.map((idx, rankIdx) => {
    const info = describeModel(detector.model_ids[idx]);
    return {
      rank: rankIdx + 1,
      ...info,
      score: adjusted.scores[idx],
      frequency_score: base.frequency[idx],
      positional_score: base.positional[idx],
      shortlist_delta: adjusted.deltas[idx],
      probability: probabilities ? probabilities[idx] : null,
    };
  });

  const perReplyRankings = diagnostics.map((diag, i) => {
    if (!diag.accepted) {
      return {
        index: i,
        accepted: false,
        parsed_numbers: diag.parsed_numbers,
        expected_count: diag.expected_count,
        minimum_numbers: diag.minimum_numbers,
        top1_model: null,
        top1_score: null,
        gpt_6_3_rank: null,
        gpt_6_2_rank: null,
      };
    }
    const single = baseRankingDetailed([scored[i]], detector.ranker);
    const singleOrder = detector.model_ids
      .map((_, idx) => idx)
      .sort((a, b) => single.combined[b] - single.combined[a]);
    const topIdx = singleOrder[0];
    const r63 = singleOrder.findIndex((idx) => detector.model_ids[idx] === "gpt-6.3-astra");
    const r62 = singleOrder.findIndex((idx) => detector.model_ids[idx] === "gpt-6.2-astra");
    return {
      index: i,
      accepted: true,
      parsed_numbers: diag.parsed_numbers,
      expected_count: diag.expected_count,
      minimum_numbers: diag.minimum_numbers,
      top1_model: detector.model_ids[topIdx],
      top1_score: single.combined[topIdx],
      gpt_6_3_rank: r63 >= 0 ? r63 + 1 : null,
      gpt_6_2_rank: r62 >= 0 ? r62 + 1 : null,
    };
  });

  const top1 = ranked[0];
  const acceptedTop1s = perReplyRankings.filter((r) => r.accepted).map((r) => r.top1_model);
  const distinctPerReplyTop1 = new Set(acceptedTop1s);
  const hasGpt63Single = acceptedTop1s.includes("gpt-6.3-astra");
  const hasGpt62Single = acceptedTop1s.includes("gpt-6.2-astra");
  const mixedDetected = isComplete && distinctPerReplyTop1.size > 1 && (hasGpt63Single || hasGpt62Single);
  let mixedNote = null;
  if (mixedDetected) {
    mixedNote = `Individual replies ranked different top-1 models (${acceptedTop1s.join(", ")}). A gateway routing 2 GPT-6.3 + 1 GPT-6.2 reply still ranks GPT-6.3 first overall, so check per-reply consistency or run another round.`;
  }

  const astraFamily = ranked.filter((item) => ASTRA_MODELS.has(item.model));
  const isGpt63 = top1.model === "gpt-6.3-astra";
  const isAnyAstra = ASTRA_MODELS.has(top1.model);

  let verdict;
  if (!isComplete) {
    verdict = "partial_match";
  } else if (isGpt63) {
    verdict = "likely_gpt_6_3_astra";
  } else if (isAnyAstra) {
    verdict = "likely_older_astra";
  } else {
    verdict = "not_astra";
  }

  return {
    ...baseEnvelope,
    verdict,
    is_gpt_6_3_astra: isGpt63,
    is_any_astra: isAnyAstra,
    decision: isComplete ? "scored" : "partial",
    prediction: top1,
    astra_family: astraFamily,
    top_candidates: ranked.slice(0, topK),
    all_candidates: options.includeAll ? ranked : undefined,
    per_reply_rankings: perReplyRankings,
    mixed_routing_signal: {
      detected: mixedDetected,
      note: mixedNote,
    },
    calibration: probabilities
      ? {
          method: detector.calibration.method,
          run: detector.calibration.calibration_run,
          tau: rankingTemperature(detector),
          scope: "reference-closed-set",
        }
      : null,
  };
}
