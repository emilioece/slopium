from app.scoring import score_guess, scorer_name


def test_exact_match_after_normalizing_scores_one_hundred():
    assert score_guess("  Atomicity ", ["atomicity"]) == 100


def test_different_text_scores_less_than_an_exact_match():
    partial = score_guess("atomic", ["atomicity"])
    assert 0 <= partial < 100


def test_any_accepted_phrasing_can_score_one_hundred():
    assert score_guess("3nf", ["third normal form", "3NF"]) == 100


def test_scorer_name_is_a_known_backend():
    name = scorer_name()
    assert isinstance(name, str) and name
    assert name == "sequencematcher" or "/" in name or name == "finetuned"
