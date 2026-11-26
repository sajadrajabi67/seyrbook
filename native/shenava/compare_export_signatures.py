#!/usr/bin/env python3
"""Inspect and compare every published Shenava ONNX graph signature."""
from pathlib import Path
import onnxruntime as ort

FILES = ("model.onnx", "model.int8.onnx", "model.int4.onnx")
signatures = {}

for filename in FILES:
    path = Path(filename)
    if not path.is_file():
        raise SystemExit(f"Missing export: {filename}")
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    inputs = {item.name: (item.type, item.shape) for item in session.get_inputs()}
    outputs = {item.name: (item.type, item.shape) for item in session.get_outputs()}
    signatures[filename] = (inputs, outputs)
    print(f"\n=== {filename} ===")
    print(f"File size: {path.stat().st_size:,} bytes")
    for name, (dtype, shape) in inputs.items():
        print(f"IN  {name}: {dtype} {shape}")
    for name, (dtype, shape) in outputs.items():
        print(f"OUT {name}: {dtype} {shape}")

reference_name = FILES[0]
reference = signatures[reference_name]
mismatches = []
for filename in FILES[1:]:
    current = signatures[filename]
    if current != reference:
        ref_inputs, ref_outputs = reference
        cur_inputs, cur_outputs = current
        for label, expected, actual in (
            ("inputs", ref_inputs, cur_inputs),
            ("outputs", ref_outputs, cur_outputs),
        ):
            if expected != actual:
                mismatches.append((filename, label, expected, actual))

if mismatches:
    print("\nCONTRACT MISMATCHES:")
    for filename, label, expected, actual in mismatches:
        print(f"\n{filename} {label} differ from {reference_name}:")
        print(f"  reference: {expected}")
        print(f"  actual:    {actual}")
    raise SystemExit(
        "STOP: quantized exports do not have the same graph signature as FP32. "
        "Do not use them as drop-in replacements until their matching export "
        "configuration or a validated parity procedure is identified."
    )

print("\nPASS: FP32, INT8 and INT4 have identical graph signatures.")
