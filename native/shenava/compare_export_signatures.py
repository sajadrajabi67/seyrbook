#!/usr/bin/env python3
"""Inspect every published Shenava ONNX graph and report contract differences."""
from pathlib import Path
import onnxruntime as ort

FILES = ("model.onnx", "model.int8.onnx", "model.int4.onnx")
graphs = {}

for filename in FILES:
    path = Path(filename)
    if not path.is_file():
        raise SystemExit(f"Missing export: {filename}")
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    inputs = {item.name: (item.type, item.shape) for item in session.get_inputs()}
    outputs = {item.name: (item.type, item.shape) for item in session.get_outputs()}
    meta = session.get_modelmeta()
    graphs[filename] = {"inputs": inputs, "outputs": outputs, "metadata": meta.custom_metadata_map}
    print(f"\n=== {filename} ===")
    print(f"File size: {path.stat().st_size:,} bytes")
    print(f"Producer: {meta.producer_name}; graph: {meta.graph_name}; version: {meta.version}")
    print(f"Custom metadata: {meta.custom_metadata_map or '(none)'}")
    for name, (dtype, shape) in inputs.items():
        print(f"IN  {name}: {dtype} {shape}")
    for name, (dtype, shape) in outputs.items():
        print(f"OUT {name}: {dtype} {shape}")

reference_name = FILES[0]
reference = graphs[reference_name]
mismatches = []
for filename in FILES[1:]:
    current = graphs[filename]
    for label in ("inputs", "outputs", "metadata"):
        if current[label] != reference[label]:
            mismatches.append((filename, label, reference[label], current[label]))

if mismatches:
    print("\nCONTRACT MISMATCHES:")
    for filename, label, expected, actual in mismatches:
        print(f"\n{filename} {label} differ from {reference_name}:")
        print(f"  reference: {expected}")
        print(f"  actual:    {actual}")
    raise SystemExit(
        "STOP: quantized exports differ from FP32. Inspect their chunk/context "
        "contract and validate transcript parity before using them as substitutes."
    )

print("\nPASS: FP32, INT8 and INT4 have identical graph signatures and metadata.")
