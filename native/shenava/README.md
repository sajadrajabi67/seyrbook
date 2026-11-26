# Shenava Rizeh Android evaluation

This directory is an isolated validation area for Shenava Rizeh. It is
intentionally separate from the production app's Vosk implementation until
the complete Android pipeline is verified.

## Current stage

- [x] Create an isolated branch from the current speech prototype.
- [x] Run the INT4 graph smoke test for three consecutive chunks with ONNX
      Runtime on GitHub Actions.
- [x] Load and execute the same INT4 graph with tract on Linux.
- [x] Verify the five runtime outputs and cache hand-off for the INT4 graph.
- [x] Add a stateful greedy CTC decoder that preserves the previous token
      across chunk boundaries.
- [x] Add unit tests for repeated tokens across chunks, blank resets, and reset.
- [x] Record the reference NeMo audio-feature settings in
      `feature_contract.json`.
- [ ] Explain why the FP32 graph accepts 121 frames while INT8 and INT4 accept
      25 frames and produce only 2 CTC steps.
- [ ] Validate numerical and transcript parity between FP32 and quantized
      streaming exports using the same real Persian audio.
- [ ] Verify feature extraction numerically against the publisher's reference
      pipeline and a known audio clip.
- [ ] Build and benchmark the tract runtime for Android ABIs.
- [ ] Implement microphone capture, 16 kHz resampling, streaming feature
      extraction, cache-aware inference, and live CTC decoding in the app.
- [ ] Test partial transcript and field correction behavior on a physical
      device using railway-specific Persian utterances.

## Graph contract findings

The model files are downloaded from the Hugging Face main revision and immediately
checked against the four recorded SHA-256 digests in the workflow. This pins the
actual model bytes even if the repository's main branch later changes.

The latest signature inspection found:

| Export | Audio input | CTC output |
|---|---:|---:|
| `model.onnx` FP32 | `[1,80,121]` | `[1,14,1025]` |
| `model.int8.onnx` | `[1,80,25]` | `[1,2,1025]` |
| `model.int4.onnx` | `[1,80,25]` | `[1,2,1025]` |

The cache tensor dimensions are the same across these exports. The INT4 graph
has executed repeatedly with cache hand-off in ONNX Runtime and tract, but
that smoke test used zero-filled features. The quantized graph's shorter
25-frame step is not yet reconciled with the 121-frame FP32 streaming
description in the model card. Do not treat the quantized graph as a
drop-in replacement until a real-audio parity test establishes its chunk
shift, overlap, and CTC behavior.

## Audio feature reference

`feature_contract.json` records the NeMo-compatible reference published
alongside the Rizeh v1.0 ONNX FP16 deployment export at revision
`d393dce04e8b8f4ae87e7cbc0c2d7c48072c44a2`:

- Mono audio, 16 kHz.
- Pre-emphasis 0.97.
- 512-point FFT, 400-sample Hann window (periodic false), 160-sample hop.
- Centered STFT with 256-sample reflect padding.
- 80 Slaney-normalized mel filters.
- Squared magnitude spectrum, natural logarithm with additive
  `5.960464477539063e-08` guard.
- `normalize=NA`; no extra feature normalization.

This reference belongs to the Rizeh v1.0 family, but it is from a separate
fixed-window deployment artifact. It has not yet been numerically compared
against the streaming graph. The filter coefficients must be taken from the
matching publisher asset `mel_filters_slaney_80x257.json`, not recreated
with an arbitrary mel implementation.

## Decoder source

`ctc_decoder.py` contains the stateful greedy CTC collapse:
- Argmax over the 1025 output classes.
- Blank ID 1024 is removed.
- Consecutive repeated IDs are collapsed, including repeats at a chunk
  boundary; a blank resets the repeat state.
- SentencePiece `▁` is displayed as a word space.
- `test_ctc_decoder.py` exercises the cross-chunk behavior.

This decoder is a tested text-processing component; it does not establish
model accuracy or correct chunking.

## Validation boundary

Passing the current tests proves only that the graph can be loaded and
stepped on a Linux runner and that the decoder's state rules pass unit tests.
It does not prove feature-extraction parity, real Persian transcription,
Android ABI support, microphone behavior, or on-device performance. Do not
ship an APK from this experiment until those stages are validated.

## Safety boundary

Do not replace or remove the current Vosk implementation, alter the
published APK workflow, or change the main branch as part of this evaluation.
Keep the existing app's signing, package ID, data store, UI, and export
behavior intact.
