#!/usr/bin/env python3
"""Run one public Persian FLEURS test utterance through the INT4 streaming graph.

This is an integration probe, not an accuracy benchmark. It downloads only one
sample from the public google/fleurs fa_ir test split.
"""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
import requests

from audio_features import load_mel_filters, load_pcm16_mono, log_mel_spectrogram
from compare_streaming_parity import transcribe_graph

ROWS_URL = "https://datasets-server.huggingface.co/rows"
DATASET = "google/fleurs"
CONFIG = "fa_ir"
SPLIT = "test"
ROOT = Path(__file__).resolve().parents[2]
MODEL_PATH = ROOT / "model.int4.onnx"
TOKENS_PATH = ROOT / "tokens.txt"


def levenshtein(left: list[str], right: list[str]) -> int:
    previous = list(range(len(right) + 1))
    for i, a in enumerate(left, 1):
        current = [i]
        for j, b in enumerate(right, 1):
            current.append(min(current[-1] + 1, previous[j] + 1,
                               previous[j - 1] + (a != b)))
        previous = current
    return previous[-1]


def main() -> None:
    payload = None
    last_error = None
    # Hugging Face dataset viewer occasionally returns transient 5xx responses.
    # Try both supported row endpoints with bounded retries; never silently skip.
    for endpoint in (ROWS_URL, "https://datasets-server.huggingface.co/first-rows"):
        for attempt in range(3):
            try:
                params = {"dataset": DATASET, "config": CONFIG, "split": SPLIT}
                if endpoint == ROWS_URL:
                    params.update({"offset": 0, "length": 1})
                response = requests.get(endpoint, params=params, timeout=90)
                response.raise_for_status()
                candidate = response.json()
                rows = candidate.get("rows", [])
                if rows:
                    payload = candidate
                    break
                raise RuntimeError(f"No rows returned by {endpoint}: {json.dumps(candidate)[:500]}")
            except Exception as exc:
                last_error = exc
        if payload is not None:
            break
    if payload is None:
        raise RuntimeError(f"Unable to obtain a FLEURS Persian sample after retries: {last_error}")
    if not payload.get("rows"):
        raise RuntimeError(f"No rows returned by FLEURS dataset viewer: {json.dumps(payload)[:1000]}")
    row = payload["rows"][0]["row"]
    audio = row.get("audio")
    if isinstance(audio, dict):
        audio_url = audio.get("src") or audio.get("url")
    elif isinstance(audio, str):
        audio_url = audio
    else:
        audio_url = None
    reference = row.get("transcription") or row.get("raw_transcription")
    if not audio_url or not reference:
        raise RuntimeError(
            "FLEURS row did not expose expected audio URL/transcription fields. "
            f"Available fields: {sorted(row.keys())}"
        )

    with tempfile.TemporaryDirectory(prefix="shenava-fleurs-") as temp:
        source = Path(temp) / "sample.audio"
        wav = Path(temp) / "sample-16k-mono.wav"
        with requests.get(audio_url, stream=True, timeout=120) as audio_response:
            audio_response.raise_for_status()
            with source.open("wb") as target:
                for block in audio_response.iter_content(chunk_size=1024 * 256):
                    if block:
                        target.write(block)
        if source.stat().st_size < 1024:
            raise RuntimeError("Downloaded FLEURS audio is unexpectedly small")
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
             "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", str(wav)],
            check=True,
        )
        pcm = load_pcm16_mono(wav)

    filters = load_mel_filters("mel_filters_slaney_80x257.json")
    features = log_mel_spectrogram(pcm, filters)
    if features.shape[1] < 1 or not np.isfinite(features).all():
        raise RuntimeError(f"Invalid log-mel features: shape={features.shape}")
    hypothesis = transcribe_graph(
        str(MODEL_PATH), features, window=25, shift=16, first_valid=16,
        tokens=TOKENS_PATH.read_text(encoding="utf-8").splitlines(),
    )
    ref_words = reference.split()
    hyp_words = hypothesis.split()
    errors = levenshtein(ref_words, hyp_words)
    wer = errors / max(1, len(ref_words))
    print(f"DATASET: {DATASET}/{CONFIG}/{SPLIT}, row={payload['rows'][0].get('row_idx')}")
    print(f"AUDIO: samples={pcm.size}, duration_seconds={pcm.size / 16000:.2f}, features={features.shape}")
    print(f"REFERENCE: {reference}")
    print(f"HYPOTHESIS: {hypothesis}")
    print(f"ONE-UTTERANCE WER: {wer:.4f} ({errors}/{len(ref_words)} word edits)")
    print("NOTE: a single public utterance is only a pipeline probe; it is not a reliable accuracy estimate.")
    

if __name__ == "__main__":
    main()
