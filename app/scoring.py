from __future__ import annotations

import json
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path

_MODEL_DIR = Path(__file__).resolve().parent.parent / "slopium-scorer" / "slopium-scorer"
_CALIBRATION_PATH = _MODEL_DIR / "slopium_calibration.json"
_FALLBACK_HUB_MODEL = "thenlper/gte-base"
_LOADED_FROM: str | None = None


def score_guess(guess: str, accepted_answers: list[str]) -> float:
    if not accepted_answers:
        return 0.0
    normalized_guess = _normalize(guess)
    best = 0.0
    for answer in accepted_answers:
        normalized_answer = _normalize(answer)
        if normalized_guess == normalized_answer:
            return 100.0
        best = max(best, _similarity_score(normalized_guess, normalized_answer))
    return best


def scorer_name() -> str:
    """Return which scorer backend is active without changing score math."""
    model = _get_model()
    if model is None:
        return "sequencematcher"
    if _LOADED_FROM == "local":
        return "finetuned"
    if _LOADED_FROM:
        return _LOADED_FROM
    return str(_calibration().get("base_model") or _FALLBACK_HUB_MODEL)


def warm_scorer() -> str:
    """Load the model and run one encode so the first guess is not cold."""
    name = scorer_name()
    model = _get_model()
    if model is not None:
        model.encode(["warmup"], normalize_embeddings=True)
    return name


def _normalize(value: str) -> str:
    return " ".join(value.lower().split())


def _similarity_score(guess: str, answer: str) -> float:
    model = _get_model()
    if model is None:
        ratio = SequenceMatcher(None, guess, answer).ratio()
        return round(ratio * 100, 2)

    embeddings = model.encode([guess, answer], normalize_embeddings=True)
    cosine = float(embeddings[0] @ embeddings[1])
    return _calibrated_percent(cosine, _calibration_threshold())


@lru_cache(maxsize=1)
def _get_model():
    global _LOADED_FROM
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError:
        _LOADED_FROM = None
        return None

    if (_MODEL_DIR / "model.safetensors").exists():
        try:
            model = SentenceTransformer(str(_MODEL_DIR))
            _LOADED_FROM = "local"
            return model
        except Exception:
            _LOADED_FROM = None

    hub_name = str(_calibration().get("base_model") or _FALLBACK_HUB_MODEL)
    try:
        model = SentenceTransformer(hub_name)
        _LOADED_FROM = hub_name
        return model
    except Exception:
        _LOADED_FROM = None
        return None


@lru_cache(maxsize=1)
def _calibration() -> dict:
    if not _CALIBRATION_PATH.exists():
        return {"threshold": 0.781, "base_model": _FALLBACK_HUB_MODEL}
    try:
        data = json.loads(_CALIBRATION_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except (OSError, json.JSONDecodeError, TypeError):
        pass
    return {"threshold": 0.781, "base_model": _FALLBACK_HUB_MODEL}


def _calibration_threshold() -> float:
    try:
        return float(_calibration().get("threshold", 0.781))
    except (TypeError, ValueError):
        return 0.781


def _calibrated_percent(cosine: float, threshold: float) -> float:
    """Map cosine into 0–100 using the calibrated match threshold.

    Values near the threshold land around 75; perfect cosine is 100.
    A soft floor (0.9 × threshold) keeps unrelated short strings from
    scoring like near-matches when base embeddings cluster high.
    """
    cosine = max(0.0, min(1.0, cosine))
    threshold = min(max(threshold, 0.05), 0.99)
    floor = threshold * 0.9
    if cosine <= floor:
        return 0.0
    if cosine >= 1.0:
        return 100.0
    if cosine >= threshold:
        span = max(1e-6, 1.0 - threshold)
        return round(75.0 + 25.0 * (cosine - threshold) / span, 2)
    span = max(1e-6, threshold - floor)
    return round(75.0 * (cosine - floor) / span, 2)
