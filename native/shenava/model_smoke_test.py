#!/usr/bin/env python3
"""CPU smoke test for the published Shenava Rizeh INT4 streaming ONNX graph.

The graph signature is authoritative for tensor shapes. This test deliberately
prints it because the model card's older chunk-size description may differ from
the downloaded quantized graph. This does NOT validate acoustic preprocessing
or Persian transcription accuracy.
"""
from pathlib import Path
import numpy as np
import onnxruntime as ort

MODEL = Path("model.int4.onnx")
TOKENS = Path("tokens.txt")
if not MODEL.is_file() or not TOKENS.is_file():
    raise SystemExit("Missing model.int4.onnx or tokens.txt")

options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
session = ort.InferenceSession(str(MODEL), sess_options=options, providers=["CPUExecutionProvider"])

def concrete_shape(shape):
    return [dim if isinstance(dim, int) and dim > 0 else 1 for dim in shape]

def dtype_for(type_name):
    if type_name == "tensor(float)":
        return np.float32
    if type_name == "tensor(int64)":
        return np.int64
    if type_name == "tensor(int32)":
        return np.int32
    raise RuntimeError(f"Unsupported graph input dtype: {type_name}")

inputs = session.get_inputs()
feed = {}
for item in inputs:
    shape = concrete_shape(item.shape)
    feed[item.name] = np.zeros(shape, dtype=dtype_for(item.type))
    if item.name == "length":
        # Use the actual graph's declared audio frame count, not a stale README value.
        feed[item.name][...] = shape[-1] if item.name == "audio_signal" else 25

print("INPUT SIGNATURE")
for item in inputs:
    print(f"  {item.name}: {item.type} {item.shape}")
print("OUTPUT SIGNATURE")
outputs = session.get_outputs()
for item in outputs:
    print(f"  {item.name}: {item.type} {item.shape}")

audio_shape = concrete_shape(next(item.shape for item in inputs if item.name == "audio_signal"))
feed["length"][...] = audio_shape[-1]
previous_token = None
for step in range(3):
    for item in inputs:
        value = feed[item.name]
        expected = dtype_for(item.type)
        if value.dtype != expected:
            raise RuntimeError(f"Before step {step + 1}: {item.name} dtype {value.dtype}, expected {expected}")
    values = session.run(None, feed)
    by_name = {item.name: value for item, value in zip(outputs, values)}
    logits = by_name.get("logprobs")
    if logits is None or logits.ndim != 3 or logits.shape[0] != 1 or logits.shape[-1] != 1025:
        raise RuntimeError(f"Unexpected CTC output shape: {None if logits is None else logits.shape}")
    for name, value in by_name.items():
        if name == "cache_last_channel_next":
            feed["cache_last_channel"] = value
        elif name == "cache_last_time_next":
            feed["cache_last_time"] = value
        elif name in ("cache_last_channel_next_len", "cache_last_channel_len_next"):
            feed["cache_last_channel_len"] = value.astype(np.int64, copy=False)
    print(f"step {step + 1}: logits={logits.shape}; cache tensors passed to next step")

token_count = sum(1 for line in TOKENS.read_text(encoding="utf-8").splitlines() if line.strip())
if token_count != 1025:
    raise RuntimeError(f"Expected 1025 tokenizer entries (including CTC blank), found {token_count}")
print(f"PASS: graph ran for 3 streaming steps; input audio frames={audio_shape[-1]}; tokenizer entries={token_count}")
print("NOTE: graph/runtime smoke test only; acoustic preprocessing, tract Android build, and Persian accuracy remain unverified.")
