# Shenava Rizeh Android evaluation

This directory is an isolated validation area for the Shenava Rizeh v1.0 INT4
streaming model. It is intentionally separate from the production app's Vosk
implementation until the complete Android pipeline is verified.

## Current stage

- [x] Create an isolated branch from the current speech prototype.
- [x] Add a CPU ONNX graph smoke test that checks model inputs, outputs, cache
      hand-off, and tokenizer cardinality.
- [ ] Verify the exact audio feature-extraction implementation against the
      model publisher's reference pipeline.
- [ ] Build and benchmark the tract runtime for Android ABIs.
- [ ] Implement microphone capture, 16 kHz resampling, streaming feature
      extraction, cache-aware inference, and CTC decoding in the Android app.
- [ ] Test the live partial transcript and field correction behavior on a
      physical device using railway-specific Persian utterances.

## Model facts

The selected model is `Reza2kn/Shenava-Rizeh-v1.0-tract-streaming`,
`model.int4.onnx`, under Apache-2.0. The publisher documents a 121-frame
log-mel input chunk, 112-frame shift, 9-frame overlap, cache tensors, and
greedy CTC decoding with blank token 1024. The publisher's reported benchmark
is not a measurement on the target phone or on railway vocabulary.

The graph smoke test uses ONNX Runtime on a Linux runner only. Passing it does
not prove tract compatibility, Android performance, microphone preprocessing
parity, or transcription accuracy.

## Safety boundary

Do not replace or remove the current Vosk implementation, alter the published
APK workflow, or change the main branch as part of this evaluation. Keep the
existing app's signing, package ID, data store, UI, and export behavior intact.
