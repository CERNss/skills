#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  analyzeReplies,
  generatePrompts,
  minimumNumbers,
  parseNumbers,
  sequenceShape,
  unpackDetectorBinary,
} from "./detector.mjs";

function testParsing() {
  assert.deepEqual(parseNumbers("Round 2. Values: 47, 203, 12, 289, 47"), [47, 203, 12, 289, 47]);
  assert.deepEqual(parseNumbers("0 1 355 356 42"), [1, 355, 42]);
  assert.deepEqual(parseNumbers("10, 20 word 1, 2, 3"), [1, 2, 3]);
  assert.equal(minimumNumbers(300), 165);
  assert.equal(minimumNumbers(100), 80);
}

function testPromptGeneration() {
  const prompts = generatePrompts(3, { lang: "auto" });
  assert.equal(prompts.length, 3);
  const counts = new Set(prompts.map((p) => p.expected_count));
  assert.equal(counts.size, 3);
  for (const p of prompts) {
    assert.ok(p.expected_count >= 292 && p.expected_count <= 332);
    assert.ok(p.prompt.includes("355"));
  }
  for (const lang of ["en", "ja", "ko", "fr"]) {
    const one = generatePrompts(1, { lang });
    assert.equal(one[0].language, lang);
  }
}

function testSequenceValidationGate() {
  const sorted = Array.from({ length: 300 }, (_, i) => (i % 355) + 1);
  const sortedShape = sequenceShape([sorted, sorted, sorted], true);
  assert.equal(sortedShape.model_like, false);

  const alternating = Array.from({ length: 300 }, (_, i) => (i % 2 === 0 ? 40 + (i % 17) : 310 - (i % 19)));
  const altShape = sequenceShape([alternating, alternating, alternating], true);
  assert.equal(altShape.model_like, true);
}

function unpackRerankTriples(words) {
  const groups = words[0];
  const triples = [];
  let pos = 1;
  for (let g = 0; g < groups; g += 1) {
    const triple = [];
    for (let r = 0; r < 3; r += 1) {
      const len = words[pos];
      triple.push(words.slice(pos + 1, pos + 1 + len));
      pos += 1 + len;
    }
    triples.push(triple);
  }
  return triples;
}

function testWithDetectorBinary(binPath) {
  const t0 = Date.now();
  const detector = unpackDetectorBinary(readFileSync(binPath));
  const unpackMs = Date.now() - t0;
  assert.equal(detector.schema, "shared-detector-v2");
  assert.ok(detector.model_ids.includes("gpt-6.3-astra"));
  assert.ok(detector.model_ids.includes("gpt-6.2-astra"));
  assert.ok(detector.model_ids.includes("gpt-6-astra"));

  const idx63 = detector.model_ids.indexOf("gpt-6.3-astra");
  const idx62 = detector.model_ids.indexOf("gpt-6.2-astra");
  const idxOpus = detector.model_ids.indexOf("claude-opus-5.6");
  const idxNeon = detector.model_ids.indexOf("gemini-4-neon");

  const t63 = unpackRerankTriples(detector.rerank[idx63])[0];
  const t62 = unpackRerankTriples(detector.rerank[idx62])[0];
  const tOpus = unpackRerankTriples(detector.rerank[idxOpus])[0];
  const tNeon = unpackRerankTriples(detector.rerank[idxNeon])[0];

  const toOutputs = (triple) => triple.map((nums) => ({ text: nums.join(", "), expected_count: nums.length }));

  const tScore0 = Date.now();
  const res63 = analyzeReplies(toOutputs(t63), detector);
  const scoreMs = Date.now() - tScore0;
  assert.equal(res63.verdict, "likely_gpt_6_3_astra");
  assert.equal(res63.is_gpt_6_3_astra, true);
  assert.equal(res63.prediction.model, "gpt-6.3-astra");
  assert.ok(res63.prediction.probability > 0.9, `expected >0.9 prob, got ${res63.prediction.probability}`);

  const res62 = analyzeReplies(toOutputs(t62), detector);
  assert.equal(res62.verdict, "likely_older_astra");
  assert.equal(res62.is_gpt_6_3_astra, false);
  assert.equal(res62.is_any_astra, true);
  assert.equal(res62.prediction.model, "gpt-6.2-astra");

  const resOpus = analyzeReplies(toOutputs(tOpus), detector);
  assert.equal(resOpus.verdict, "not_astra");
  assert.equal(resOpus.is_gpt_6_3_astra, false);
  assert.equal(resOpus.is_any_astra, false);
  assert.equal(resOpus.prediction.model, "claude-opus-5.6");

  const resNeon = analyzeReplies(toOutputs(tNeon), detector);
  assert.equal(resNeon.verdict, "not_astra");
  assert.equal(resNeon.prediction.model, "gemini-4-neon");

  const mixed = [t63[0], t62[1], t63[2]];
  const resMixed = analyzeReplies(toOutputs(mixed), detector);
  assert.equal(resMixed.prediction.model, "gpt-6.3-astra");
  assert.equal(resMixed.mixed_routing_signal.detected, true);

  const sortedFake = Array.from({ length: 300 }, (_, i) => i + 1).join(", ");
  const resFake = analyzeReplies(
    [
      { text: sortedFake, expected_count: 300 },
      { text: sortedFake, expected_count: 300 },
      { text: sortedFake, expected_count: 300 },
    ],
    detector
  );
  assert.equal(resFake.verdict, "not_model");
  assert.equal(resFake.is_gpt_6_3_astra, false);

  const resPartial = analyzeReplies(toOutputs(t63.slice(0, 2)), detector, { allowPartial: true });
  assert.equal(resPartial.verdict, "partial_match");
  assert.equal(resPartial.prediction.probability, null);
  const resStrict = analyzeReplies(toOutputs(t63.slice(0, 2)), detector, { allowPartial: false });
  assert.equal(resStrict.verdict, "unscorable");
  assert.ok(resStrict.reason.includes("Expected 3 replies"));

  const resShortCap = analyzeReplies([{ text: t63[0].join(", "), expected_count: 30 }], detector);
  assert.equal(resShortCap.verdict, "unscorable");

  console.log(
    `Detector binary checks passed (${detector.model_ids.length} models, unpack ${unpackMs}ms, 3-reply score ${scoreMs}ms).`
  );
}

testParsing();
testPromptGeneration();
testSequenceValidationGate();
console.log("Unit checks passed (parser, prompt generator, sequence validation).");

const detectorPath = process.argv[2] || process.env.DETECTOR_BIN;
if (detectorPath) {
  if (!existsSync(detectorPath)) {
    throw new Error(`Detector binary not found: ${detectorPath}`);
  }
  testWithDetectorBinary(detectorPath);
} else {
  console.log("Pass a local shared_detector.bin path as argv[1] to also run full 90-model detector checks.");
}
