#!/usr/bin/env python3
"""Validate all published Shenava ONNX exports against the documented stream contract.

The model card documents 121 mel frames per step. A successful ONNX load alone
is not sufficient: a graph with a different static chunk size must stop the
integration pipeline until its matching feature/chunk contract is established.
"""
from pathlib import Path
import onnxruntime as ort

FILES = ("model.onnx", "model.int8.onnx", "model.int4.onnx")
EXPECTED_INPUTS = {
    "audio_signal": ("tensor(float)", [1, 80, 121]),
    "length": ("tensor(int64)", [1]),
    "cache_last_channel": ("tensor(float)", [1, 16, 70, 256]),
    "cache_last_time": ("tensor(float)", [1, 16, 256, 8]),
    "cache_last_channel_len": ("tensor(int64)", [1]),
}
EXPECTED_OUTPUT_NAMES = {
    "logprobs",
    "encoded_lengths",
    "cache_last_channel_next",
    "cache_last_time_next",
}
signatures = {}

for filename in FILES:
    path = Path(filename)
    if not path.is_file():
        raise SystemExit(f"Missing export: {filename}")
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    inputs = {item.name: (item.type, item.shape) for item in session.get_inputs()}
    outputs = {item.name: (item.type, item.shape) for item in session.get_outputs()}
    signatures[filename] = (inputs, outputs)

    print(f"\n{filename}")
    for name, signature in inputs.items():
        print(f"  IN  {name}: {signature[0]} {signature[1]}")
    for name, signature in outputs.items():
        print(f"  OUT {name}: {signature[0]} {signature[1]}")

    if set(inputs) != set(EXPECTED_INPUTS):
        raise SystemExit(
            f"{filename}: input names differ from documented streaming contract; "
            f"found {sorted(inputs)}, expected {sorted(EXPECTED_INPUTS)}"
        )
    for name, expected in EXPECTED_INPUTS.items():
        actual = inputs[name]
        if actual != expected:
            raise SystemExit(
                f"{filename}: {name} signature {actual} does not match "
                f"documented signature {expected}. Do not integrate until the "
                "model card and exported graph are reconciled."
            )
    missing_outputs = EXPECTED_OUTPUT_NAMES - set(outputs)
    if missing_outputs:
        raise SystemExit(f"{filename}: missing expected outputs {sorted(missing_outputs)}")

reference = signatures[FILES[0]]
for filename in FILES[1:]:
    if signatures[filename] != reference:
        raise SystemExit(f"{filename}: signature differs from {FILES[0]}")

print("\nPASS: all three exports match the documented 121-frame streaming contract.")
