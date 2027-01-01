# AI Model Tester fingerprinting algorithm reference

This reference documents the exact `shared-detector-v2` pipeline used by `aimodeltester.com` and implemented in [detector.mjs](../scripts/detector.mjs).

## 1. Prompts and sequence extraction

- Each full test sends three prompts in separate fresh contexts, requesting three distinct counts from `292` through `332` integers in `1..355`, inclusive.
- Prompts come from four template locales (`en`, `ja`, `ko`, `fr`), each forbidding tools, Python, calculators, RNGs, sorting, and deduplication.
- Sequence extraction reads every ASCII digit run (`/\d+/g`), starts a new sequence whenever a Unicode letter (`/\p{L}/u`) appears in the gap between retained values, keeps integers in `1..355`, and selects the longest run (first wins ties).
- Minimum accepted length is `max(80, ceil(expected_count * 0.55))`. A request for 300 integers requires at least 165 valid integers.
- Sequences longer than `expected_count` are truncated to the first `expected_count` values before feature extraction.

## 2. Binary detector layout (`shared_detector.bin`)

`aimodeltester.com` serves `/model-tester/shared_detector.bin` (13,345,768 bytes in the December 27, 2026 release, 90 enrolled models).

1. Bytes `0..3`: little-endian `uint32` length `L` of a UTF-8 JSON header.
2. Bytes `4..4+L-1`: JSON header with `{"$f32": offset, "n": count}` placeholders for float arrays.
3. Aligned offset `ceil((4 + L) / 4) * 4` to EOF: `N` IEEE-754 little-endian `float32` values stored in byte-plane transposed order (all byte-0 planes, then byte-1, byte-2, byte-3) for compression efficiency.

## 3. Sequence-shape validation gate

Before ranking, the detector checks whether the sequences look like direct language-model token choices instead of PRNG output, sorted lists, or shuffled lists. For each accepted reply it computes:

| Statistic | Definition | Threshold |
| --- | --- | --- |
| Adjacent correlation (`autocorrelation`) | Lag-1 autocorrelation of values | `<= -0.23` |
| Small-step share (`small_step_share`) | Fraction of adjacent pairs with `abs(diff) <= 20` | `<= 0.05` (5%) |
| Nearby-pair share (`nearby_pair_share`) | Fraction of pairs at lags 1, 2, and 3 with `abs(diff) <= 20` | `<= 0.08` (8% with rerank, 7% without) |

The detector takes the median of each statistic across accepted replies. At least one median must meet its threshold. If all three exceed their thresholds, the detector returns `not_model` (`Insufficient evidence`) and omits rankings.

## 4. Scoring function

For each candidate model, the ranker computes a standardized frequency score `F` and a standardized position-and-order score `Q`:

```text
S = 0.5 * F + 0.5 * Q + delta
```

### Frequency score (`F`)

`F = z(0.50 * L + 0.25 * K + 0.25 * C)` where `z(...)` standardizes across all candidate models:

- `L` (linear discriminant, weight 50%): computed on the first 128 integers per reply using L2-normalized standardized Hellinger histogram (`355` dims, weight `sqrt(0.75)`) and ordered blocks (`64` quarter-range bins + `10` final-digit bins, weight `sqrt(0.25)`), standardized per reply, averaged across replies, then standardized.
- `K` (nearest references, weight 25%): negative mean of the 7 smallest squared Euclidean distances to each candidate's reference vectors, taking the median across replies, then standardized.
- `C` (centroid similarity, weight 25%): combines nuisance-projected Hellinger cosine similarity (50%) with ordered-blocks max-environment-centroid and nuisance-projected cosine similarity (50%), averaged across replies, then standardized.

### Position and order score (`Q`)

A 751-dimensional linear classifier combining four L2-normalized standardized feature groups weighted by `sqrt(weight)`:

| Feature group | Dimensions | Weight |
| --- | ---: | ---: |
| Smoothed Hellinger counts for `1..355` | 355 | 0.600 |
| 4 quarters x 16 range bins + 10 final-digit bins | 74 | 0.150 |
| Degree-1/2/3 Legendre position trends over 24 Gaussian RBF value centers and 10 final digits | 102 | 0.125 |
| Multi-lag stats (`lags 1,2,3,5,8,13,21,34`), 8x8 range and 10x10 final-digit transition residuals, 5 local step indicators, and 3 sliding window coverage stats (`w=4,8,16`) | 220 | 0.125 |

### Top-4 shortlist adjustment (`delta`)

When all three replies are valid and each has at least 80 integers, the top four candidates by base score `0.5 * F + 0.5 * Q` enter the Rust WASM kernel (`assets/rerank-kernel.wasm`, entry point `adjust_v2`). The kernel compares cross-reply overlap, per-reply sequence descriptors, and transition patterns against each candidate's compact reference bank (`rerank`) and adds a candidate-specific `delta`. For all other candidates and for 1 to 2 reply partial tests, `delta = 0`.

## 5. Closed-set probability calibration

When all three replies are valid and the calibration binding matches `base_sha256`, `source_reference_sha256`, and `model_ids`, the detector computes closed-set probabilities via temperature-scaled softmax using `transition_tau` (4.3193 in the December 27, 2026 release):

```text
weight_i = exp(tau * (S_i - max(S)))
probability_i = weight_i / sum(weight_j)
```

In `aimodeltester.com`'s December 27, 2026 benchmark (180 completed 3-reply groups across 90 candidates), Top-1 exact-version accuracy was 93.9% (169/180), Top-3 accuracy was 98.3% (177/180), and family accuracy was 97.8% (176/180).
