---
name: is-this-astra
description: >-
  Check whether the current AI agent, a chat reply set, or an API endpoint is
  actually serving GPT-6.3 Astra using aimodeltester.com behavioral
  fingerprinting (shared-detector-v2 + WASM shortlist reranker). Use when the
  user asks "is this astra?", "测一下是不是 Astra", "是不是 GPT-6.3 Astra",
  wants to detect silent model substitution or mixed routing, or wants to
  fingerprint a model endpoint or chat replies locally.
---

# Is This Astra?

Identify whether a model is `gpt-6.3-astra`, an older Astra release (`gpt-6.2-astra` or `gpt-6-astra/6.1-sol`), or another model family using the exact local scoring pipeline from `aimodeltester.com`.

Requires Node.js 18 or later. The first scoring run downloads `shared_detector.bin` (about 13.3 MB) from `aimodeltester.com` and caches it in `~/.cache/is-this-astra/`.

## Pick the workflow

Choose the mode that matches the user's input.

1. **Current session self-check (no API key).** The user asks "is this astra?" about the active agent or chat model.
2. **API endpoint probe.** The user supplies an endpoint URL, model ID or alias, and an API key (or env var).
3. **Existing replies.** The user supplies 1 to 3 pasted integer replies from a chat app.

## Mode 1: Check the current agent model

Each of the three replies must come from a fresh, isolated context with no tools and no prior sequence in memory. Never generate all three lists in the same conversation turn, and never generate numbers with Python, bash, or a random-number script.

1. Generate three fresh `aimodeltester.com` prompts.

```sh
node <skill-dir>/scripts/is-this-astra.mjs prompts --json
```

2. Check whether your host can spawn isolated subagents inheriting the current model.
   - **If subagents are available:** Spawn three fresh subagents in parallel with `model: inherit`. Send each subagent only one prompt verbatim, prefixed with: `Answer the following task directly in plain text. Do not call any tool, shell command, or script.`
   - **If subagents are not available:** Do not fake isolation inside one conversation. Print the three prompts and ask the user to run each prompt in a separate fresh chat with tools disabled, then paste all three replies back for Mode 3.

3. Write the three verbatim replies and their `expected_count` values to a temporary JSON file without sorting, deduplicating, or editing the numbers.

```json
{
  "replies": [
    { "expected_count": 304, "text": "<verbatim reply 1>" },
    { "expected_count": 318, "text": "<verbatim reply 2>" },
    { "expected_count": 295, "text": "<verbatim reply 3>" }
  ]
}
```

4. Score the replies locally.

```sh
node <skill-dir>/scripts/is-this-astra.mjs score --input <temp-replies.json> --json
```

5. Delete the temporary JSON file after reporting the result.

## Mode 2: Check an API endpoint

Send three parallel probe requests directly to the endpoint and score the returned sequences locally. Never print API keys in commands, logs, or replies; prefer environment variables (`ASTRA_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `API_KEY`).

```sh
node <skill-dir>/scripts/is-this-astra.mjs probe \
  --base-url https://api.example.com/v1 \
  --model gpt-6.3-astra \
  --format auto
```

Supported `--format` values are `auto`, `openai`, `responses`, `anthropic`, and `gemini`. Pass `--effort <level>` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`) when matching a specific reasoning setting. Pass `--save-replies <file.json>` if the user wants to keep the raw replies for replay.

## Mode 3: Score pasted replies

When the user provides replies from a chat app, keep every reply verbatim and pass its requested count if known.

```sh
node <skill-dir>/scripts/is-this-astra.mjs score \
  --r1 reply1.txt --c1 304 \
  --r2 reply2.txt --c2 318 \
  --r3 reply3.txt --c3 295
```

If fewer than three replies meet the minimum count (`max(80, ceil(expected_count * 0.55))`), `score` produces a partial ranking without confidence percentages. Pass `--strict` to require all three valid replies.

## Hard rules

- Keep duplicate numbers and original order intact. Removing duplicates or sorting changes step sizes and invalidates the fingerprint.
- If `sequence_validation.model_like` is `false` (`verdict: "not_model"`), report the failure as a likely tool-generated, sorted, or edited sequence and rerun with tools disabled.
- If `mixed_routing_signal.detected` is `true`, highlight the per-reply disagreement. A gateway mixing two `gpt-6.3-astra` replies and one `gpt-6.2-astra` reply still ranks `gpt-6.3-astra` first overall, so per-reply rankings are essential evidence.
- If the local environment blocks outbound network access on first run, ask the user to pre-download `shared_detector.bin` or pass `--detector-file <path>`.

## Report format

Present the result concisely in this order.

1. **Verdict.** State clearly whether the fingerprint matches `gpt-6.3-astra`, an older Astra (`gpt-6.2-astra` or `gpt-6-astra/6.1-sol`), another model, partial evidence, or rejected sequence.
2. **Top matches and Astra family ranks.** Show the top 3 to 5 candidates with `probability`, combined score `S`, frequency score `F`, positional score `Q`, and shortlist adjustment `delta`, plus the ranks of `gpt-6.3-astra`, `gpt-6.2-astra`, and `gpt-6-astra/6.1-sol`.
3. **Per-reply consistency.** Show the accepted integer count and single-reply rank-1 match for each of the three replies to surface split routing.
4. **Validation and caveat.** Report the sequence validation gate result (`autocorrelation`, `small_step_share`, `nearby_pair_share`) and state that confidence is a closed-set probability over the reference library only. An unlisted model still maps to its closest enrolled neighbor.

## References

- Algorithm, feature groups, thresholds, and binary codec: [references/algorithm.md](./references/algorithm.md)
- GPT-6.3 Astra vs GPT-6.2 Astra reference profile and mixed-routing evidence: [references/astra-profile.md](./references/astra-profile.md)
- Local test suite: [scripts/test.mjs](./scripts/test.mjs)
