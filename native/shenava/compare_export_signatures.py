#!/usr/bin/env python3
"""Compare published Shenava ONNX export signatures without inference."""
from pathlib import Path
import onnxruntime as ort

for filename in ("model.onnx", "model.int8.onnx", "model.int4.onnx"):
    path = Path(filename)
    if not path.is_file():
        raise SystemExit(f"Missing export: {filename}")
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    print(f"\n{filename}")
    for item in session.get_inputs():
        print(f"  IN  {item.name}: {item.type} {item.shape}")
    for item in session.get_outputs():
        print(f"  OUT {item.name}: {item.type} {item.shape}")
    audio = next((item for item in session.get_inputs() if item.name == "audio_signal"), None)
    if audio is None:
        raise SystemExit(f"{filename}: audio_signal input is missing")
    print(f"  AUDIO_FRAMES={audio.shape[-1]}")
