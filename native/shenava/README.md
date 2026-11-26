# Shenava Rizeh Android evaluation

This directory is an isolated validation area for the Shenava Rizeh v1.0 INT4
streaming model. It is intentionally separate from the production app's Vosk
implementation until the complete Android pipeline is verified.

## Current stage

- [x] Create an isolated branch from the current speech prototype.
- [x] Add a CPU ONNX graph smoke test that checks model inputs, outputs, cache
      hand-off, and tokenizer cardinality.
- [x] Run the INT4 graph smoke test successfully for three consecutive chunks
      on GitHub Actions using ONNX Runtime 1.32.0.
- [ ] Verify the exact audio feature-extraction implementation against the
      model publisher's reference pipeline.
- [ ] Build and benchmark the tract runtime for Android ABIs.
- [ ] Implement microphone capture, 16 kHz resampling, streaming feature
      extraction, cache-aware inference, and CTC decoding in the Android app.
- [ ] Test the live partial transcript and field correction behavior on a
      physical device using railway-specific Persian utterances.

## Model facts

The selected model is `Reza2kn/Shenava-Rizeh-v1.0-tract-streaming`,
`model.int4.onnx`, under Apache-2.0. The model card describes a 121-frame log-mel input chunk, but the downloaded
INT4 graph itself exposes a static input shape of `[1, 80, 25]` and output
logits `[1, 2, 1025]`. This mismatch must be resolved against the exact model
revision and reference preprocessing before implementing audio chunking. The
graph accepted three consecutive zero-feature chunks with cache hand-off in
ONNX Runtime 1.32.0. This validates only the ONNX graph on Linux, not tract or
Android. The publisher's reported benchmark is not a measurement on the target
phone or on railway vocabulary.

The graph smoke test uses ONNX Runtime on a Linux runner only. Passing it does
not prove tract compatibility, Android performance, microphone preprocessing
parity, or transcription accuracy. Do not build an APK from this experiment
until the graph-signature discrepancy and feature-extraction parity are resolved.

## Safety boundary

Do not replace or remove the current Vosk implementation, alter the published
APK workflow, or change the main branch as part of this evaluation. Keep the
existing app's signing, package ID, data store, UI, and export behavior intact.
