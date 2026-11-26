# Shenava Rizeh Android evaluation

This directory is an isolated validation area for the Shenava Rizeh v1.0 INT4
streaming model. It is intentionally separate from the production app's Vosk
implementation until the complete Android pipeline is verified.

## Current stage

- [x] Create an isolated branch from the current speech prototype.
- [x] Add a CPU ONNX graph smoke test that checks model inputs, outputs, cache
      hand-off, and tokenizer cardinality.
- [x] Run the INT4 graph smoke test successfully for three consecutive chunks
      on GitHub Actions using ONNX Runtime.
- [x] Load and execute the same INT4 graph with tract 0.23.10 for three
      consecutive chunks in optimized mode on a Linux runner.
- [x] Verify the five runtime outputs and cache hand-off. In tract, the two
      length outputs are represented as TDim; the cache length is converted
      to a concrete i64 before it is supplied to the next chunk.
- [ ] Verify the exact audio feature-extraction implementation against the
      model publisher's reference pipeline.
- [ ] Resolve the model-card streaming contract (121 frames, 112-frame shift)
      versus the downloaded INT4 graph's static [1, 80, 25] audio input.
- [ ] Build and benchmark the tract runtime for Android ABIs.
- [ ] Implement microphone capture, 16 kHz resampling, streaming feature
      extraction, cache-aware inference, and CTC decoding in the Android app.
- [ ] Test live partial transcript and field correction behavior on a
      physical device using railway-specific Persian utterances.

## Model facts

The selected model is `Reza2kn/Shenava-Rizeh-v1.0-tract-streaming`,
`model.int4.onnx`, under Apache-2.0. The model card's retained technical notes
describe 121-frame log-mel chunks shifted by 112 frames, with an initial
105-frame chunk padded to 121. However, the exact downloaded INT4 graph exposes
a static audio input shape of [1, 80, 25] and logits [1, 2, 1025]. This is a
material contract discrepancy. The graph accepts three consecutive zero-input
chunks with cache hand-off in both ONNX Runtime and tract 0.23.10, but zero
features do not validate audio preprocessing or transcription quality.

The optimized tract smoke run completed the three model executions in about
10 seconds after compilation. This is a Linux x86 runner measurement, not a
measurement on the target phone. The publisher's WER/RTF figures are not
measurements on the target phone or on railway vocabulary.

Passing these smoke tests proves that the downloaded INT4 graph can be loaded
and stepped repeatedly in ONNX Runtime and tract on Linux. It does not prove
feature-extraction parity, real Persian transcription, Android ABI support,
microphone behavior, or on-device performance. Do not ship an APK from this
experiment until those stages are validated.

## Safety boundary

Do not replace or remove the current Vosk implementation, alter the published
APK workflow, or change the main branch as part of this evaluation. Keep the
existing app's signing, package ID, data store, UI, and export behavior intact.
