"""Reference NeMo-compatible log-mel feature extraction for Shenava Rizeh.

The numerical contract is recorded in feature_contract.json. This module is
only a reference implementation until its output is compared against the
publisher's own feature pipeline on a known Persian audio clip.
"""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np

SAMPLE_RATE = 16000
N_FFT = 512
WIN_LENGTH = 400
HOP_LENGTH = 160
N_MELS = 80
PREEMPHASIS = 0.97
LOG_EPSILON = 5.960464477539063e-08


def load_mel_filters(path: str | Path) -> np.ndarray:
    """Load the publisher's 80x257 Slaney filter matrix from its JSON sidecar."""
    payload = json.loads(Path(path).read_text(encoding="utf-8"))

    def candidates(value):
        if isinstance(value, list):
            if len(value) == N_MELS and all(isinstance(row, list) and len(row) == N_FFT // 2 + 1 for row in value):
                yield value
            for child in value:
                yield from candidates(child)
        elif isinstance(value, dict):
            for child in value.values():
                yield from candidates(child)

    matrix = next(candidates(payload), None)
    if matrix is None:
        raise ValueError("Could not find a numeric 80x257 mel-filter matrix in the publisher JSON")
    filters = np.asarray(matrix, dtype=np.float32)
    if filters.shape != (N_MELS, N_FFT // 2 + 1):
        raise ValueError(f"Unexpected mel filter shape: {filters.shape}")
    if not np.isfinite(filters).all():
        raise ValueError("Mel filter matrix contains non-finite values")
    return filters


def preemphasize(audio: np.ndarray, coefficient: float = PREEMPHASIS) -> np.ndarray:
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        raise ValueError("Audio is empty")
    emphasized = np.empty_like(audio)
    emphasized[0] = audio[0]
    emphasized[1:] = audio[1:] - coefficient * audio[:-1]
    return emphasized


def log_mel_spectrogram(audio: np.ndarray, mel_filters: np.ndarray) -> np.ndarray:
    """Return unnormalized float32 log-mel features shaped [80, frames]."""
    filters = np.asarray(mel_filters, dtype=np.float32)
    if filters.shape != (N_MELS, N_FFT // 2 + 1):
        raise ValueError(f"Expected mel filters {(N_MELS, N_FFT // 2 + 1)}, got {filters.shape}")

    signal = preemphasize(audio)
    if signal.size < 2:
        raise ValueError("At least two audio samples are required for reflect padding")
    padded = np.pad(signal, (N_FFT // 2, N_FFT // 2), mode="reflect")
    frame_count = max(1, 1 + (padded.size - N_FFT) // HOP_LENGTH)

    # NeMo/PyTorch STFT centers a 400-sample periodic-false Hann window
    # inside the 512-sample FFT window.
    hann = np.hanning(WIN_LENGTH).astype(np.float32)
    window = np.pad(hann, ((N_FFT - WIN_LENGTH) // 2,
                           N_FFT - WIN_LENGTH - (N_FFT - WIN_LENGTH) // 2))

    starts = np.arange(frame_count, dtype=np.int64) * HOP_LENGTH
    frames = np.stack([padded[start:start + N_FFT] for start in starts])
    spectrum = np.fft.rfft(frames * window[None, :], n=N_FFT, axis=1)
    power = (spectrum.real * spectrum.real + spectrum.imag * spectrum.imag).astype(np.float32)
    mel = power @ filters.T
    return np.log(mel + np.float32(LOG_EPSILON)).T.astype(np.float32)


def load_pcm16_mono(path: str | Path) -> np.ndarray:
    """Load a mono 16-bit PCM WAV at exactly 16 kHz without implicit resampling."""
    import wave

    with wave.open(str(path), "rb") as wav:
        if wav.getnchannels() != 1 or wav.getframerate() != SAMPLE_RATE or wav.getsampwidth() != 2:
            raise ValueError("Expected mono 16-bit PCM WAV at 16000 Hz; resample/mix explicitly first")
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")
    return samples.astype(np.float32) / 32768.0
