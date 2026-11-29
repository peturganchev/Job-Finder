from src.scrapers.linkedin import _looks_like_salary


def test_rejects_non_salary_insight_text():
    for text in ["Full-time · Mid-Senior level", "Over 200 applicants", "5 days ago", "Remote"]:
        assert not _looks_like_salary(text)


def test_accepts_real_salaries():
    for text in ["$120,000/yr - $160,000/yr", "€60K – €80K", "3 000 - 4 500 BGN", "EUR 4000"]:
        assert _looks_like_salary(text)
