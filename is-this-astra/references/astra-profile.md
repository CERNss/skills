# GPT-6.3 Astra fingerprint profile

Summary of reference evidence published by `aimodeltester.com` (`/models/gpt-6-3-astra` and `qikeng2/ai-model-tester/docs/gpt-6-3-astra`).

## Enrolled Astra identities

The `shared-detector-v2` reference bank separates three Astra entries:

| Model ID | Display name | Reference replies | Notes |
| --- | --- | ---: | --- |
| `gpt-6.3-astra` | `gpt-6.3-astra` | 108 | 36 prompts each at `low`, `xhigh`, and `max` reasoning effort |
| `gpt-6.2-astra` | `gpt-6.2-astra` | 108 | 36 prompts each at `low`, `xhigh`, and `max` reasoning effort |
| `gpt-6-astra` | `gpt-6-astra/6.1-sol` | 216 | Earlier Astra / 6.1-sol combined reference fingerprint |

## Independent test accuracy

In `aimodeltester.com`'s held-out evaluation against 87 other candidates:

- `gpt-6.3-astra` ranked first in 2 of 2 three-reply tests (and ranked first in 0 of 174 other completed tests).
- `gpt-6.2-astra` ranked first in 2 of 2 three-reply tests.
- On the second `gpt-6.3-astra` test set, `gpt-6-astra/6.1-sol` finished second and `gpt-6.2-astra` finished third while `gpt-6.3-astra` stayed first.

## Mixed-routing blind spot

In `aimodeltester.com`'s 16-combination replay of `gpt-6.3-astra` and `gpt-6.2-astra` replies:

- The majority model won in all 12 mixed combinations (2 of 3 replies from one version, 1 from the other).
- With two `gpt-6.3-astra` replies and one `gpt-6.2-astra` reply, `gpt-6.3-astra` still ranked first with 55.4% to 97.5% confidence.
- Therefore, a high combined confidence score alone does not rule out partial or A/B gateway routing. Always inspect the `per_reply_rankings` output of `is-this-astra.mjs` to see whether any individual reply favored `gpt-6.2-astra` or another model.

## Advisory behavioral diagnostics

These statistics come from 108 reference replies per model (31,747 numbers for `gpt-6.3-astra`, 31,738 for `gpt-6.2-astra`). They are advisory context alongside the main calibrated ranking, not standalone decision rules.

| Metric | GPT-6.3 Astra | GPT-6.2 Astra |
| --- | ---: | ---: |
| Short steps (`abs(diff) <= 20`), `low` effort | 1 / 10,545 (0.01%) | 57 / 10,536 (0.54%) |
| Short steps (`abs(diff) <= 20`), `xhigh` effort | 180 / 10,546 (1.71%) | 361 / 10,547 (3.42%) |
| Short steps (`abs(diff) <= 20`), `max` effort | 319 / 10,548 (3.02%) | 473 / 10,547 (4.48%) |
| Short steps (`abs(diff) <= 20`), all settings | 500 / 31,639 (1.58%) | 891 / 31,630 (2.82%) |
| Mid steps (`21 <= abs(diff) <= 50`), all settings | 1,528 / 31,639 (4.83%) | 2,666 / 31,630 (8.43%) |
| Numbers ending in `0` | 2,116 / 31,747 (6.67%) | 2,338 / 31,738 (7.37%) |
| Exact length match | 103 / 108 | 102 / 108 |

Because the detector pools `low`, `xhigh`, and `max` reference replies under a single `gpt-6.3-astra` identity, the fingerprint identifies the model version rather than proving the reasoning effort level. Even at `max` effort, 10 of 36 `gpt-6.3-astra` replies had zero short steps.
