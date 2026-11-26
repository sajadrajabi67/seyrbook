#!/usr/bin/env python3
"""CPU smoke test for the published Shenava Rizeh INT4 streaming ONNX graph.

This validates graph loading, input/output signatures, cache threading, and CTC
logit shape. It does NOT validate microphone preprocessing or Persian accuracy.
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
    result = []
    for dim in shape:
        if isinstance(dim, int) and dim > 0:
            result.append(dim)
        else:
            result.append(1)
    return result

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
    dtype = dtype_for(item.type)
    feed[item.name] = np.zeros(shape, dtype=dtype)
    if item.name == "length":
        feed[item.name][...] = 121
    elif item.name == "cache_last_channel_len":
        feed[item.name][...] = 0

print("INPUT SIGNATURE")
for item in inputs:
    print(f"  {item.name}: {item.type} {item.shape}")

outputs = session.get_outputs()
print("OUTPUT SIGNATURE")
for item in outputs:
    print(f"  {item.name}: {item.type} {item.shape}")

previous_token = None
for step in range(3):
    values = session.run(None, feed)
    by_name = {item.name: value for item, value in zip(outputs, values)}
    logits = next((value for name, value in by_name.items() if "logprob" in name.lower() or "logit" in name.lower()), None)
    if logits is None or logits.ndim != 3 or logits.shape[0] != 1 or logits.shape[-1] != 1025:
        raise RuntimeError(f"Unexpected CTC output shape: {None if logits is None else logits.shape}")
    # Thread the model's cache outputs into the next chunk.
    for name, value in by_name.items():
        lower = name.lower()
        if "cache_last_channel_next" in lower:
            feed["cache_last_channel"] = value
        elif "cache_last_time_next" in lower:
            feed["cache_last_time"] = value
        elif "cache_last_channel_len_next" in lower:
            feed["cache_last_channel_len"] = value.astype(np.int64, copy=False)
    print(f"step {step + 1}: logits={logits.shape}, cache state threaded")

token_count = sum(1 for line in TOKENS.read_text(encoding="utf-8").splitlines() if line.strip())
if token_count != 1025:
    raise RuntimeError(f"Expected 1025 tokenizer entries (including CTC blank), found {token_count}")
print(f"PASS: graph ran for 3 streaming steps; tokenizer entries={token_count}")
print("NOTE: This is a graph/runtime smoke test only; acoustic feature parity and Android performance remain unverified.")
