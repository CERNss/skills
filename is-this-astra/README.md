# Is This Astra?

A shareable agent skill and zero-dependency Node.js CLI that runs the exact behavioral fingerprinting logic of `aimodeltester.com` locally to check whether a model or API endpoint is serving `gpt-6.3-astra`.

## What it does

- Generates the exact integer-choice prompts used by `aimodeltester.com` (`en`, `ja`, `ko`, `fr`; three distinct lengths in `292..332`; values `1..355`).
- Runs the exact `shared-detector-v2` pipeline locally in Node.js with zero external npm dependencies: 355-bin Hellinger frequencies, 74-dim quarter and final-digit features, 751-dim positional and order classifier, sequence-shape anti-cheat validation, the MIT-licensed Rust WASM top-4 shortlist reranker (`adjust_v2`), and closed-set softmax temperature calibration.
- Reports both the combined three-reply calibrated ranking and per-reply single-sample rankings so split routing (for example, two `gpt-6.3-astra` replies mixed with one `gpt-6.2-astra` reply) is visible.
- Supports three workflows: current-agent self-check via isolated subagents, direct API probing (`openai`, `responses`, `anthropic`, `gemini`), and scoring pasted chat replies.

## Requirements

- Node.js 18 or later (verified on Node.js 26).
- Outbound HTTPS access on the first run to download `shared_detector.bin` (13.3 MB) from `aimodeltester.com` into `~/.cache/is-this-astra/`. Offline machines can pass `--detector-file /path/to/shared_detector.bin`.

## Install and share

Copy or symlink this folder into your agent's skills directory.

### Antigravity / generic Agent Skills

```sh
cp -R is-this-astra ~/.agents/skills/is-this-astra
```

### Claude Code

```sh
cp -R is-this-astra ~/.claude/skills/is-this-astra
```

### Codex CLI

```sh
cp -R is-this-astra ~/.codex/skills/is-this-astra
```

### Cursor

```sh
cp -R is-this-astra ~/.cursor/skills/is-this-astra
```

### Share via GitHub or archive

Publish this folder as a GitHub repository so others can install it directly:

```sh
npx skills add <your-github-user>/is-this-astra
```

Or zip the folder (total size is about 270 KB without the cached 13.3 MB reference bank) and send it directly.

## CLI usage

```sh
# 1. Pre-fetch and cache shared_detector.bin from aimodeltester.com
node scripts/is-this-astra.mjs sync

# 2. Generate 3 fresh aimodeltester.com prompts
node scripts/is-this-astra.mjs prompts

# 3. Probe an API endpoint directly (reads API key from env var)
OPENAI_API_KEY=sk-... node scripts/is-this-astra.mjs probe \
  --base-url https://api.openai.com/v1 \
  --model gpt-6.3-astra

# 4. Score 3 pasted reply files
node scripts/is-this-astra.mjs score \
  --r1 r1.txt --c1 304 \
  --r2 r2.txt --c2 318 \
  --r3 r3.txt --c3 295

# 5. Run the local verification test suite
node scripts/test.mjs ~/.cache/is-this-astra/shared_detector.bin
```

## Directory layout

```text
is-this-astra/
├── SKILL.md                     # Agent instructions and trigger metadata
├── README.md                    # Install, share, and CLI reference
├── LICENSE                      # MIT license and upstream attribution
├── assets/
│   └── rerank-kernel.wasm       # MIT-licensed Rust WASM shortlist kernel (adjust_v2)
├── references/
│   ├── algorithm.md             # Exact aimodeltester.com detection pipeline
│   └── astra-profile.md         # GPT-6.3 Astra vs GPT-6.2 Astra profile and caveats
└── scripts/
    ├── detector.mjs             # Pure scoring, parsing, prompt, and diagnostic engine
    ├── is-this-astra.mjs        # CLI, cache manager, and multi-protocol API prober
    └── test.mjs                 # Unit and 90-model detector test suite
```

## Credits and license

MIT License. See [LICENSE](./LICENSE).

The fingerprinting algorithm, reference binary format (`shared-detector-v2`), and `rerank-kernel.wasm` shortlist kernel originate from [AI Model Tester](https://aimodeltester.com/) ([qikeng2/ai-model-tester](https://github.com/qikeng2/ai-model-tester)) and upstream [Dubias](https://github.com/Ikaleio/dubias), both published under the MIT License.
