"""13 risk questions and the scoring rule, kept in sync with the frontend copy."""

from typing import Optional


QUESTIONS: list[dict] = [
    {
        "id": "q1",
        "text": "In general, how would your best friend describe you as a risk taker?",
        "options": [
            {"letter": "A", "text": "A real gambler", "points": 4},
            {"letter": "B", "text": "Willing to take risks after completing adequate research", "points": 3},
            {"letter": "C", "text": "Cautious", "points": 2},
            {"letter": "D", "text": "A real risk avoider", "points": 1},
        ],
    },
    {
        "id": "q2",
        "text": "You are on a TV game show and can choose one of the following; which would you take?",
        "options": [
            {"letter": "A", "text": "$1,000 in cash", "points": 1},
            {"letter": "B", "text": "A 50% chance at winning $5,000", "points": 2},
            {"letter": "C", "text": "A 25% chance at winning $10,000", "points": 3},
            {"letter": "D", "text": "A 5% chance at winning $100,000", "points": 4},
        ],
    },
    {
        "id": "q3",
        "text": (
            "You have just finished saving for a \u201conce-in-a-lifetime\u201d vacation. "
            "Three weeks before you plan to leave, you lose your job. You would:"
        ),
        "options": [
            {"letter": "A", "text": "Cancel the vacation", "points": 1},
            {"letter": "B", "text": "Take a much more modest vacation", "points": 2},
            {"letter": "C", "text": "Go as scheduled, reasoning that you need the time to prepare for a job search", "points": 3},
            {"letter": "D", "text": "Extend your vacation, because this might be your last chance to go first-class", "points": 4},
        ],
    },
    {
        "id": "q4",
        "text": "If you unexpectedly received $20,000 to invest, what would you do?",
        "options": [
            {"letter": "A", "text": "Deposit it in a bank account, money market account, or insured CD", "points": 1},
            {"letter": "B", "text": "Invest it in safe high-quality bonds or bond mutual funds", "points": 2},
            {"letter": "C", "text": "Invest it in stocks or stock mutual funds", "points": 3},
        ],
    },
    {
        "id": "q5",
        "text": "In terms of experience, how comfortable are you investing in stocks or stock mutual funds?",
        "options": [
            {"letter": "A", "text": "Not at all comfortable", "points": 1},
            {"letter": "B", "text": "Somewhat comfortable", "points": 2},
            {"letter": "C", "text": "Very comfortable", "points": 3},
        ],
    },
    {
        "id": "q6",
        "text": "When you think of the word \u201crisk,\u201d which of the following words comes to mind first?",
        "options": [
            {"letter": "A", "text": "Loss", "points": 1},
            {"letter": "B", "text": "Uncertainty", "points": 2},
            {"letter": "C", "text": "Opportunity", "points": 3},
            {"letter": "D", "text": "Thrill", "points": 4},
        ],
    },
    {
        "id": "q7",
        "text": (
            "Some experts are predicting prices of assets such as gold, jewels, collectibles, and real estate "
            "(hard assets) to increase in value; bond prices may fall, however, experts tend to agree that "
            "government bonds are relatively safe. Most of your investment assets are now in high-interest "
            "government bonds. What would you do?"
        ),
        "options": [
            {"letter": "A", "text": "Hold the bonds", "points": 1},
            {"letter": "B", "text": "Sell the bonds, put half the proceeds into money market accounts, and the other half into hard assets", "points": 2},
            {"letter": "C", "text": "Sell the bonds and put the total proceeds into hard assets", "points": 3},
            {"letter": "D", "text": "Sell the bonds, put all the money into hard assets, and borrow additional money to buy more", "points": 4},
        ],
    },
    {
        "id": "q8",
        "text": "Given the best and worst case returns of the four investment choices below, which would you prefer?",
        "options": [
            {"letter": "A", "text": "$200 gain best case; $0 gain/loss worst case", "points": 1},
            {"letter": "B", "text": "$800 gain best case; $200 loss worst case", "points": 2},
            {"letter": "C", "text": "$2,600 gain best case; $800 loss worst case", "points": 3},
            {"letter": "D", "text": "$4,800 gain best case; $2,400 loss worst case", "points": 4},
        ],
    },
    {
        "id": "q9",
        "text": "In addition to whatever you own, you have been given $1,000. You are now asked to choose between:",
        "options": [
            {"letter": "A", "text": "A sure gain of $500", "points": 1},
            {"letter": "B", "text": "A 50% chance to gain $1,000 and a 50% chance to gain nothing", "points": 3},
        ],
    },
    {
        "id": "q10",
        "text": "In addition to whatever you own, you have been given $2,000. You are now asked to choose between:",
        "options": [
            {"letter": "A", "text": "A sure loss of $500", "points": 1},
            {"letter": "B", "text": "A 50% chance to lose $1,000 and a 50% chance to lose nothing", "points": 3},
        ],
    },
    {
        "id": "q11",
        "text": (
            "Suppose a relative left you an inheritance of $100,000, stipulating in the will that you invest "
            "ALL the money in ONE of the following choices. Which one would you select?"
        ),
        "options": [
            {"letter": "A", "text": "A savings account or money market mutual fund", "points": 1},
            {"letter": "B", "text": "A mutual fund that owns stocks and bonds", "points": 2},
            {"letter": "C", "text": "A portfolio of 15 common stocks", "points": 3},
            {"letter": "D", "text": "Commodities like gold, silver, and oil", "points": 4},
        ],
    },
    {
        "id": "q12",
        "text": "If you had to invest $20,000, which of the following investment choices would you find most appealing?",
        "options": [
            {"letter": "A", "text": "60% in low-risk investments, 30% in medium-risk investments, 10% in high-risk investments", "points": 1},
            {"letter": "B", "text": "30% in low-risk investments, 40% in medium-risk investments, 30% in high-risk investments", "points": 2},
            {"letter": "C", "text": "10% in low-risk investments, 40% in medium-risk investments, 50% in high-risk investments", "points": 3},
        ],
    },
    {
        "id": "q13",
        "text": (
            "Your trusted friend and neighbor, an experienced geologist, is putting together a group of investors "
            "to fund an exploratory gold mining venture. The venture could pay back 50 to 100 times the investment "
            "if successful. If the mine is a bust, the entire investment is worthless. Your friend estimates the "
            "chance of success is only 20%. If you had the money, how much would you invest?"
        ),
        "options": [
            {"letter": "A", "text": "Nothing", "points": 1},
            {"letter": "B", "text": "One month's salary", "points": 2},
            {"letter": "C", "text": "Three month's salary", "points": 3},
            {"letter": "D", "text": "Six month's salary", "points": 4},
        ],
    },
]

# score bands, raw score range is 13 to 47
SCORE_LEVELS: list[tuple[int, int, str]] = [
    (0, 18, "Low tolerance for risk"),
    (19, 22, "Below-average tolerance for risk"),
    (23, 28, "Average/moderate tolerance for risk"),
    (29, 32, "Above-average tolerance for risk"),
    (33, 47, "High tolerance for risk"),
]

RAW_MIN = 13
RAW_MAX = 47


def get_points(question_id: str, answer_letter: str) -> int:
    """look up the point value for one answer."""
    letter = answer_letter.strip().upper()
    for q in QUESTIONS:
        if q["id"] == question_id:
            for opt in q["options"]:
                if opt["letter"] == letter:
                    return int(opt["points"])
            valid = ",".join(o["letter"] for o in q["options"])
            raise ValueError(
                f"Invalid answer '{answer_letter}' for {question_id}; expected one of {valid}"
            )
    raise ValueError(f"Unknown question id: {question_id}")


def level_for(raw_score: int) -> str:
    """which tolerance band does this raw score fall into."""
    for lo, hi, label in SCORE_LEVELS:
        if lo <= raw_score <= hi:
            return label
    return "Unknown"


def score_subjective(answers: dict) -> dict:
    """add up the answer points and return the score, level and breakdown."""
    per_q: list[dict] = []
    raw = 0

    for q in QUESTIONS:
        qid = q["id"]
        letter: Optional[str] = answers.get(qid)
        if not letter:
            continue
        pts = get_points(qid, letter)
        raw += pts
        per_q.append({
            "question_id": qid,
            "answer": letter.upper(),
            "points": pts,
        })

    answered = len(per_q)

    # scale up partial answers so the score still maps to the published bands
    if 0 < answered < 13:
        raw_full = raw * (13 / answered)
    else:
        raw_full = raw

    raw_int = int(round(raw_full))
    level = level_for(raw_int) if answered > 0 else "Unknown"

    if answered == 0:
        normalized = 0.0
    else:
        normalized = (raw_full - RAW_MIN) / (RAW_MAX - RAW_MIN) * 100
        normalized = max(0.0, min(100.0, normalized))

    return {
        "raw_score": raw_int,
        "normalized_score": round(normalized, 1),
        "level": level,
        "per_question": per_q,
        "answered": answered,
    }
