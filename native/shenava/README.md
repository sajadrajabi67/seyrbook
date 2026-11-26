# Shenava Rizeh Android evaluation

This directory is an isolated validation area for Shenava Rizeh. It is
intentionally separate from the production app's Vosk implementation until
the complete Android pipeline is verified.

## Current stage

- [x] Create an isolated branch from the current speech prototype.
- [x] Run the INT4 graph smoke test for three consecutive chunks with ONNX
      Runtime on GitHub Actions.
- [x] Load and execute the INT4 graph with tract on Linux.
- [x] Keep the tract runtime smoke test focused on the recommended INT4 graph; FP32 remains the ONNX Runtime reference.
- [x] Verify the five runtime outputs and cache hand-off for the INT4 graph.
- [x] Add a stateful greedy CTC decoder that preserves the previous token
      across chunk boundaries.
- [x] Add a NumPy reference log-mel feature extractor and deterministic unit tests.
- [x] Download and checksum the publisher's Slaney mel-filterbank sidecar in CI.
- [x] Make the tract smoke runner accept graph-specific audio-frame counts.
- [x] Add unit tests for repeated tokens across chunks, blank resets, and reset.
- [x] Record the reference NeMo audio-feature settings in
      `feature_contract.json`.
- [ ] Explain why the FP32 graph accepts 121 frames while INT8 and INT4 accept
      25 frames and produce only 2 CTC steps.
- [ ] Validate numerical and transcript parity between FP32 and quantized
      streaming exports using the same real Persian audio.
- [ ] Run the new one-utterance FLEURS Persian INT4 pipeline probe in CI; this
      checks real audio decoding and end-to-end plumbing, not model accuracy.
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

The matching publisher files are downloaded in CI from that fixed revision,
then verified by SHA-256. `audio_features.py` implements the described
pre-emphasis, centered STFT, power spectrum, mel projection, and log operation.
Its current unit tests validate dimensions and numerical sanity using a
synthetic filter matrix; the real publisher filter file is separately loaded
and shape-checked. This reference belongs to the Rizeh v1.0 family, but is from
a separate fixed-window deployment artifact. It has not yet been numerically
compared against the streaming graph on a known audio clip.

## Real-audio probe

`real_audio_smoke_test.py` fetches one public Persian utterance from the
`google/fleurs` `fa_ir` test split, converts it to mono 16 kHz PCM, runs the
publisher-filterbank log-mel reference and the INT4 streaming graph, then
prints the reference and hypothesis with a one-utterance word error rate.
The workflow runs this probe automatically. A single utterance is only an
integration check and must not be presented as a reliable accuracy score.

## Decoder source

`ctc_decoder.py` contains the stateful greedy CTC collapse:
- Argmax over the 1025 output classes.
- Blank ID 1024 is removed.
- Consecutive repeated IDs are collapsed, including repeats at a chunk
  boundary; a blank resets the repeat state.
- SentencePiece `▁` is displayed as a word space.
- `test_ctc_decoder.py` exercises the cross-chunk behavior.

The synthetic parity harness currently uses candidate chunk schedules: FP32
121-frame windows shifted by 112 with a 105-frame first chunk; INT4 25-frame
windows shifted by 16 with a 16-frame first chunk. The synthetic greedy
transcripts matched. This is evidence for the candidate cache/chunk schedule,
not a real-audio parity result. The feature extractor and decoder are
source modules in this branch; they are not yet wired into the Android plugin.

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
