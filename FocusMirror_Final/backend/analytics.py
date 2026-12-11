
import pandas as pd


def sessions_to_dataframe(rows):

    columns = [
        "id",
        "started_at",
        "ended_at",
        "subject",
        "task",
        "focus_rating",
        "completed",
        "notes",
        "duration_minutes",
        "focus_seconds",
        "away_seconds",
        "interruptions",
        "focus_percentage"
    ]

    return pd.DataFrame(rows, columns=columns)


def readings_to_dataframe(rows):

    columns = [
        "id",
        "recorded_at",
        "lux",
        "motion",
        "source"
    ]

    return pd.DataFrame(rows, columns=columns)


def get_total_study_hours(df):

    if df.empty:
        return 0

    total = df["duration_minutes"].fillna(0).sum()

    return round(total / 60, 2)


def get_average_focus(df):

    if df.empty:
        return 0

    ratings = df["focus_rating"].dropna()

    if ratings.empty:
        return 0

    return round(ratings.mean(), 2)


def get_completion_rate(df):

    if df.empty:
        return 0

    return round(
        df["completed"].mean() * 100,
        1
    )


def get_subject_summary(df):

    if df.empty:
        return pd.DataFrame()

    return (
        df.groupby("subject", dropna=False)
        .agg(
            sessions=("id", "count"),
            study_minutes=("duration_minutes", "sum"),
            average_rating=("focus_rating", "mean"),
            average_focus_percentage=("focus_percentage", "mean")
        )
        .reset_index()
    )
