"""Compare FP32 121/112 and INT4 25/16 streaming chunk schedules.

Uses deterministic synthetic log-mel features to test cache/chunk/decoder
plumbing. This is NOT a real-audio accuracy or numerical-parity benchmark.
"""
from pathlib import Path
import numpy as np
import onnxruntime as ort

from ctc_decoder import StreamingGreedyCTC

ROOT = Path(__file__).resolve().parents[2]
TOKENS = ROOT / "tokens.txt"
FP32_MODEL = ROOT / "model.onnx"
INT4_MODEL = ROOT / "model.int4.onnx"


def make_chunks(features, window, shift, first_valid):
    total = features.shape[1]
    overlap = window - shift
    start = 0
    first = True
    while start < total:
        valid = min(first_valid if first else window, total - start)
        chunk = features[:, start:start + valid]
        if chunk.shape[1] < window:
            chunk = np.pad(chunk, ((0, 0), (0, window - chunk.shape[1])))
        yield chunk.astype(np.float32, copy=False), valid
        if first:
            start = max(0, first_valid - overlap)
            first = False
        else:
            start += shift


def transcribe_graph(path, features, window, shift, first_valid, tokens):
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    inputs = {item.name: item for item in session.get_inputs()}
    outputs = {item.name: item for item in session.get_outputs()}
    decoder = StreamingGreedyCTC(tokens)
    cache_names = {
        "cache_last_channel": "cache_last_channel_next",
        "cache_last_time": "cache_last_time_next",
        "cache_last_channel_len": "cache_last_channel_next_len",
    }
    state = {
        "cache_last_channel": np.zeros([1, 16, 70, 256], dtype=np.float32),
        "cache_last_time": np.zeros([1, 16, 256, 8], dtype=np.float32),
        "cache_last_channel_len": np.zeros([1], dtype=np.int64),
    }

    for chunk, valid in make_chunks(features, window, shift, first_valid):
        feed = {
            "audio_signal": chunk[None, :, :],
            "length": np.asarray([valid], dtype=np.int64),
            **state,
        }
        values = session.run(None, feed)
        result = {item.name: value for item, value in zip(session.get_outputs(), values)}
        logits = result["logprobs"]
        encoded = int(result["encoded_lengths"][0])
        decoder.accept_logits(logits[:, :encoded, :])
        for input_name, output_name in cache_names.items():
            state[input_name] = result[output_name].astype(
                np.int64 if input_name == "cache_last_channel_len" else np.float32,
                copy=False,
            )
    return decoder.text


def main():
    if not TOKENS.is_file():
        raise SystemExit("Missing tokens.txt")
    tokens = TOKENS.read_text(encoding="utf-8").splitlines()
    # Several seconds of deterministic, plausible-range log-mel features.
    rng = np.random.default_rng(20261126)
    features = (-5.0 + 1.5 * rng.standard_normal((80, 1600))).astype(np.float32)

    fp32_text = transcribe_graph(str(FP32_MODEL), features, 121, 112, 105, tokens)
    int4_text = transcribe_graph(str(INT4_MODEL), features, 25, 16, 16, tokens)
    print(f"FP32 decoded: {fp32_text!r}")
    print(f"INT4 decoded: {int4_text!r}")
    if fp32_text != int4_text:
        raise SystemExit(
            "Synthetic-feature transcript mismatch between FP32 and INT4. "
            "Do not infer real-audio parity; investigate chunk alignment."
        )
    print("PASS: FP32 and INT4 greedy transcripts match on deterministic synthetic features.")
    print("NOTE: real Persian audio and publisher parity are still required.")


if __name__ == "__main__":
    main()
