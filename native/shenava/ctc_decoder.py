"""Stateful greedy CTC decoder for Shenava's SentencePiece token table."""
from pathlib import Path
from typing import Iterable, Sequence


class StreamingGreedyCTC:
    def __init__(self, tokens: Sequence[str], blank_id: int = 1024):
        if len(tokens) != 1025:
            raise ValueError(f"Expected 1025 tokens, received {len(tokens)}")
        if not 0 <= blank_id < len(tokens):
            raise ValueError("blank_id is outside the token table")
        self.tokens = tokens
        self.blank_id = blank_id
        self.previous_id = None
        self.parts = []

    @classmethod
    def from_file(cls, path: str | Path, blank_id: int = 1024):
        return cls(Path(path).read_text(encoding="utf-8").splitlines(), blank_id)

    def reset(self) -> None:
        self.previous_id = None
        self.parts.clear()

    def accept_ids(self, token_ids: Iterable[int]) -> str:
        added = []
        for raw_id in token_ids:
            token_id = int(raw_id)
            if not 0 <= token_id < len(self.tokens):
                raise ValueError(f"Token id {token_id} is outside the token table")
            if token_id != self.blank_id and token_id != self.previous_id:
                token = self.tokens[token_id]
                if token not in ("<s>", "</s>", "<pad>", "<blank>"):
                    self.parts.append(token)
                    added.append(token)
            self.previous_id = token_id
        return "".join(added).replace("▁", " ")

    def accept_logits(self, logits) -> str:
        """Accept [T,1025] or [1,T,1025] logits; return only newly decoded text."""
        shape = getattr(logits, "shape", None)
        if shape is None:
            raise TypeError("logits must be an array-like object with a shape")
        if len(shape) == 3:
            if shape[0] != 1:
                raise ValueError("Only batch size 1 is supported")
            logits = logits[0]
        elif len(shape) != 2:
            raise ValueError(f"Expected rank-2/3 logits, got shape {shape}")
        if logits.shape[-1] != len(self.tokens):
            raise ValueError(f"Expected {len(self.tokens)} classes, got {logits.shape[-1]}")
        return self.accept_ids(logits.argmax(axis=-1).tolist())

    @property
    def text(self) -> str:
        return "".join(self.parts).replace("▁", " ").strip()
