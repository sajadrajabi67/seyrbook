#!/usr/bin/env python3
"""Run one public Persian utterance through the INT4 streaming graph.

This is a plumbing probe, not an accuracy benchmark. FLEURS is preferred;
Neyshekar is a fallback when the FLEURS dataset viewer is unavailable.
"""
from __future__ import annotations

import base64
import json
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urljoin

import numpy as np
import requests

from audio_features import load_mel_filters, load_pcm16_mono, log_mel_spectrogram
from compare_streaming_parity import transcribe_graph

ROWS_URL = "https://datasets-server.huggingface.co/rows"
ROOT = Path(__file__).resolve().parents[2]
MODEL_PATH = ROOT / "model.int4.onnx"
TOKENS_PATH = ROOT / "tokens.txt"
SOURCES = (
    ("google/fleurs", "fa_ir", "test", ("transcription", "raw_transcription")),
    ("shekar-ai/Neyshekar", "default", "train", ("text",)),
)


def levenshtein(left: list[str], right: list[str]) -> int:
    previous = list(range(len(right) + 1))
    for i, a in enumerate(left, 1):
        current = [i]
        for j, b in enumerate(right, 1):
            current.append(min(current[-1] + 1, previous[j] + 1,
                               previous[j - 1] + (a != b)))
        previous = current
    return previous[-1]


def fetch_one_sample():
    failures = []
    for dataset, config, split, text_fields in SOURCES:
        payload = None
        last_error = None
        for endpoint in (ROWS_URL, "https://datasets-server.huggingface.co/first-rows"):
            for _attempt in range(3):
                try:
                    params = {"dataset": dataset, "config": config, "split": split}
                    if endpoint == ROWS_URL:
                        params.update({"offset": 0, "length": 1})
                    response = requests.get(endpoint, params=params, timeout=90)
                    response.raise_for_status()
                    candidate = response.json()
                    if candidate.get("rows"):
                        payload = candidate
                        break
                    raise RuntimeError(
                        f"No rows from {endpoint}: {json.dumps(candidate)[:500]}"
                    )
                except Exception as exc:
                    last_error = exc
            if payload is not None:
                break
        if payload is None:
            failures.append(f"{dataset}: {last_error}")
            continue

        row = payload["rows"][0]["row"]
        audio = row.get("audio")
        if isinstance(audio, list):
            audio = next((item for item in audio if isinstance(item, dict)), None)
        audio_url = None
        audio_bytes = None
        if isinstance(audio, dict):
            audio_url = audio.get("src") or audio.get("url")
            raw_bytes = audio.get("bytes")
            if isinstance(raw_bytes, str) and raw_bytes:
                try:
                    audio_bytes = base64.b64decode(raw_bytes, validate=True)
                except Exception:
                    audio_bytes = None
            if not audio_url and audio.get("path"):
                path = str(audio["path"])
                if path.startswith(("https://", "http://")):
                    audio_url = path
                else:
                    audio_url = urljoin(
                        f"https://huggingface.co/datasets/{dataset}/resolve/main/",
                        path.lstrip("./"),
                    )
        elif isinstance(audio, str):
            audio_url = audio
        reference = next(
            (row.get(field) for field in text_fields if row.get(field)),
            None,
        )
        if (audio_url or audio_bytes) and reference:
            return dataset, config, split, payload, audio_url, audio_bytes, reference
        audio_debug = (
            {key: (f"<{len(value)} bytes>" if isinstance(value, (bytes, bytearray))
                   else (str(value)[:220] if key != "bytes" else
                         f"<base64 chars={len(value)}>" if isinstance(value, str) else repr(value)))
             for key, value in audio.items()}
            if isinstance(audio, dict) else repr(audio)[:300]
        )
        failures.append(
            f"{dataset}: row fields={sorted(row.keys())}; audio={audio_debug}"
        )
    raise RuntimeError(
        "Unable to obtain a real Persian audio sample from any configured source: "
        + " | ".join(failures)
    )


def main() -> None:
    dataset, config, split, payload, audio_url, audio_bytes, reference = fetch_one_sample()
    with tempfile.TemporaryDirectory(prefix="shenava-persian-audio-") as temp:
        source = Path(temp) / "sample.audio"
        wav = Path(temp) / "sample-16k-mono.wav"
        if audio_bytes:
            source.write_bytes(audio_bytes)
        else:
            with requests.get(audio_url, stream=True, timeout=120) as audio_response:
                audio_response.raise_for_status()
                with source.open("wb") as target:
                    for block in audio_response.iter_content(chunk_size=1024 * 256):
                        if block:
                            target.write(block)
        if source.stat().st_size < 1024:
            raise RuntimeError("Downloaded Persian audio is unexpectedly small")
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
             "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", str(wav)],
            check=True,
        )
        pcm = load_pcm16_mono(wav)

    filters = load_mel_filters("mel_filters_slaney_80x257.json")
    features = log_mel_spectrogram(pcm, filters)
    if features.shape[1] < 1 or not features.size or not np.isfinite(features).all():
        raise RuntimeError(f"Invalid log-mel features: shape={features.shape}")
    hypothesis = transcribe_graph(
        str(MODEL_PATH), features, window=25, shift=16, first_valid=16,
        tokens=TOKENS_PATH.read_text(encoding="utf-8").splitlines(),
    )
    ref_words = reference.split()
    hyp_words = hypothesis.split()
    errors = levenshtein(ref_words, hyp_words)
    wer = errors / max(1, len(ref_words))
    print(f"DATASET: {dataset}/{config}/{split}, row={payload['rows'][0].get('row_idx')}")
    print(f"AUDIO: samples={pcm.size}, duration_seconds={pcm.size / 16000:.2f}, features={features.shape}")
    print(f"REFERENCE: {reference}")
    print(f"HYPOTHESIS: {hypothesis}")
    print(f"ONE-UTTERANCE WER: {wer:.4f} ({errors}/{len(ref_words)} word edits)")
    print("NOTE: a single public utterance is only a pipeline probe; it is not a reliable accuracy estimate.")


if __name__ == "__main__":
    main()
