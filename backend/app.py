
import streamlit as st
import pandas as pd
import plotly.express as px

from datetime import datetime

from streamlit_webrtc import webrtc_streamer
from streamlit_autorefresh import st_autorefresh

from webcam_stream import FocusVideoProcessor
from webcam import save_snapshot
from sensor import get_sensor_reading

from database import (
    initialise_database,
    save_session,
    save_sensor_reading,
    get_sessions,
    get_sensor_readings
)

from analytics import (
    sessions_to_dataframe,
    readings_to_dataframe,
    get_total_study_hours,
    get_average_focus,
    get_completion_rate,
    get_subject_summary
)


# ==========================================
# PAGE CONFIGURATION
# ==========================================

st.set_page_config(
    page_title="Focus Mirror 1.1",
    page_icon="🎯",
    layout="wide"
)

initialise_database()


# ==========================================
# SESSION STATE
# ==========================================

if "active_session" not in st.session_state:
    st.session_state.active_session = None

if "latest_sensor" not in st.session_state:
    st.session_state.latest_sensor = None

if "focus_processor" not in st.session_state:
    st.session_state.focus_processor = None


# ==========================================
# CUSTOM CSS
# ==========================================

st.markdown("""
<style>

.stApp {
    background-color: #101820;
    color: #F1F5F9;
}

[data-testid="stMetric"] {
    background-color: #1B2A36;
    padding: 18px;
    border-radius: 12px;
}

h1, h2, h3 {
    color: #E8F1F8;
}

div.stButton > button {
    border-radius: 8px;
    font-weight: 600;
}

</style>
""", unsafe_allow_html=True)


# ==========================================
# HEADER
# ==========================================

st.title("FOCUS MIRROR")

st.caption(
    "Adaptive Study Environment & Session Analytics | Version 1.1"
)

st.divider()


# ==========================================
# SIDEBAR
# ==========================================

st.sidebar.title("CONTROL PANEL")

page = st.sidebar.radio(
    "Navigation",
    [
        "Dashboard",
        "Study Session",
        "Environment",
        "Analytics",
        "Webcam",
        "About"
    ]
)

st.sidebar.caption("Focus Mirror 1.1")
st.sidebar.caption("Local-first prototype")


# ==========================================
# LOAD DATABASE
# ==========================================

session_df = sessions_to_dataframe(
    get_sessions()
)

sensor_df = readings_to_dataframe(
    get_sensor_readings()
)


# ==========================================
# SEPARATE STUDY AND MONITORING DATA
# ==========================================

monitoring_mask = (
    session_df["focus_seconds"].fillna(0)
    + session_df["away_seconds"].fillna(0)
) > 0

monitoring_df = session_df[monitoring_mask].copy()

study_df = session_df[~monitoring_mask].copy()

if not monitoring_df.empty:

    monitoring_df["started_dt"] = pd.to_datetime(
        monitoring_df["started_at"],
        errors="coerce"
    )

    monitoring_df["ended_dt"] = pd.to_datetime(
        monitoring_df["ended_at"],
        errors="coerce"
    )

    monitoring_df = monitoring_df.dropna(
        subset=["started_dt"]
    )

if not study_df.empty:

    study_df["started_dt"] = pd.to_datetime(
        study_df["started_at"],
        errors="coerce"
    )


# ==========================================
# DASHBOARD
# ==========================================

if page == "Dashboard":

    st.header("Focus Mirror Dashboard")

    # Study statistics
    total_hours = get_total_study_hours(study_df)
    average_focus = get_average_focus(study_df)
    completion = get_completion_rate(study_df)

    # Monitoring statistics
    monitoring_count = len(monitoring_df)

    avg_focus_percentage = (
        monitoring_df["focus_percentage"].fillna(0).mean()
        if monitoring_count > 0 else 0
    )

    total_interruptions = (
        monitoring_df["interruptions"].fillna(0).sum()
        if monitoring_count > 0 else 0
    )

    total_focus_minutes = (
        monitoring_df["focus_seconds"].fillna(0).sum() / 60
    )

    total_away_minutes = (
        monitoring_df["away_seconds"].fillna(0).sum() / 60
    )

    # Study overview
    st.subheader("Study Overview")

    col1, col2, col3 = st.columns(3)

    col1.metric(
        "Total Study Hours",
        f"{total_hours} hrs"
    )

    col2.metric(
        "Average Self-Rating",
        f"{average_focus}/5"
    )

    col3.metric(
        "Task Completion",
        f"{completion}%"
    )

    st.divider()

    # Monitoring overview
    st.subheader("Focus Monitoring Overview")

    col1, col2, col3, col4 = st.columns(4)

    col1.metric(
        "Monitoring Sessions",
        monitoring_count
    )

    col2.metric(
        "Average Focus",
        f"{avg_focus_percentage:.1f}%"
    )

    col3.metric(
        "Total Interruptions",
        int(total_interruptions)
    )

    col4.metric(
        "Monitored Focus Time",
        f"{total_focus_minutes:.1f} min"
    )

    st.divider()

    # Focus versus away chart
    st.subheader("Focus vs Away Time")

    if monitoring_count > 0:

        time_data = pd.DataFrame({
            "Category": ["Focus Time", "Away Time"],
            "Minutes": [
                total_focus_minutes,
                total_away_minutes
            ]
        })

        chart = px.pie(
            time_data,
            names="Category",
            values="Minutes",
            hole=0.55,
            title="Total Monitored Time Distribution"
        )

        st.plotly_chart(
            chart,
            use_container_width=True
        )

    else:

        st.info(
            "Complete a webcam monitoring session "
            "to see your focus distribution."
        )

    st.divider()

    # Recent study sessions
    st.subheader("Recent Study Sessions")

    if study_df.empty:

        st.info("No manual study sessions recorded yet.")

    else:

        st.dataframe(
            study_df[
                [
                    "started_at",
                    "subject",
                    "task",
                    "focus_rating",
                    "completed",
                    "duration_minutes"
                ]
            ].head(10),
            use_container_width=True
        )

    st.divider()

    # Recent monitoring sessions
    st.subheader("Recent Webcam Sessions")

    if monitoring_df.empty:

        st.info("No webcam sessions recorded yet.")

    else:

        st.dataframe(
            monitoring_df[
                [
                    "started_at",
                    "focus_percentage",
                    "focus_seconds",
                    "away_seconds",
                    "interruptions"
                ]
            ].head(5),
            use_container_width=True
        )

    st.divider()

    # Environment overview
    st.subheader("Environment")

    if sensor_df.empty:

        st.info(
            "No sensor readings yet. "
            "Visit Environment to generate test data."
        )

    else:

        latest = sensor_df.iloc[0]

        st.metric(
            "Latest Light Reading",
            f"{latest['lux']} lux"
        )

        st.caption(
            f"Reading source: {latest['source']}"
        )


# ==========================================
# STUDY SESSION
# ==========================================

elif page == "Study Session":

    st.header("Study Session Manager")

    if st.session_state.active_session is None:

        subject = st.text_input("Subject")

        task = st.text_input("Today's study goal")

        if st.button("START SESSION"):

            if not subject.strip() or not task.strip():

                st.warning(
                    "Enter both subject and study goal."
                )

            else:

                st.session_state.active_session = {
                    "started_at": datetime.now(),
                    "subject": subject.strip(),
                    "task": task.strip()
                }

                st.success("Study session started.")

                st.rerun()

    else:

        active = st.session_state.active_session

        elapsed = (
            datetime.now() - active["started_at"]
        ).total_seconds()

        minutes = int(elapsed // 60)
        seconds = int(elapsed % 60)

        st.success("SESSION IN PROGRESS")

        st.write("Subject:", active["subject"])
        st.write("Task:", active["task"])

        st.metric(
            "Elapsed Time",
            f"{minutes:02d}:{seconds:02d}"
        )

        if st.button("REFRESH TIMER"):
            st.rerun()

        st.caption(
            "Use Refresh Timer to update the display."
        )

        st.divider()

        rating = st.slider(
            "How focused did you feel?",
            1,
            5,
            3
        )

        completed = st.checkbox(
            "I completed my planned task"
        )

        notes = st.text_area(
            "Session notes"
        )

        if st.button("FINISH AND SAVE SESSION"):

            ended = datetime.now()

            duration = (
                ended - active["started_at"]
            ).total_seconds() / 60

            save_session(
                active["started_at"].isoformat(
                    timespec="seconds"
                ),
                ended.isoformat(timespec="seconds"),
                active["subject"],
                active["task"],
                rating,
                completed,
                notes,
                round(duration, 2)
            )

            st.session_state.active_session = None

            st.success("Session saved successfully.")

            st.rerun()


# ==========================================
# ENVIRONMENT
# ==========================================

elif page == "Environment":

    st.header("Environmental Monitoring")

    st.write(
        "Use simulated readings until the ESP32 arrives. "
        "Simulated values are clearly labelled."
    )

    mode = st.selectbox(
        "Sensor source",
        ["simulator", "esp32"]
    )

    port = st.text_input(
        "ESP32 COM port",
        "COM3"
    )

    if st.button("GET SENSOR READING"):

        try:

            reading = get_sensor_reading(
                mode=mode,
                port=port
            )

            st.session_state.latest_sensor = reading

            save_sensor_reading(
                reading["lux"],
                reading["motion"],
                reading["source"]
            )

            st.success("Reading saved.")

        except Exception as error:

            st.error(str(error))

    reading = st.session_state.latest_sensor

    if reading is not None:

        col1, col2 = st.columns(2)

        col1.metric(
            "Ambient Light",
            f"{reading['lux']} lux"
        )

        motion = reading["motion"]

        if motion is None:
            motion_text = "Not available"

        elif motion == 1:
            motion_text = "Movement detected"

        else:
            motion_text = "No movement detected"

        col2.metric(
            "Movement",
            motion_text
        )

        st.caption(
            f"Source: {reading['source']}"
        )

    sensor_df = readings_to_dataframe(
        get_sensor_readings()
    )

    if not sensor_df.empty:

        st.subheader("Light History")

        chart = px.line(
            sensor_df.sort_values("recorded_at"),
            x="recorded_at",
            y="lux",
            title="Ambient Light Readings",
            labels={
                "recorded_at": "Time",
                "lux": "Illuminance (lux)"
            }
        )

        st.plotly_chart(
            chart,
            use_container_width=True
        )


# ==========================================
# ANALYTICS
# ==========================================

elif page == "Analytics":

    st.header("Study Analytics")

    # --------------------------------------
    # STUDY SESSION ANALYTICS
    # --------------------------------------

    st.subheader("Study Session Summary")

    if study_df.empty:

        st.info("No manual study sessions recorded yet.")

    else:

        summary = get_subject_summary(study_df)

        st.dataframe(
            summary,
            use_container_width=True
        )

        st.subheader("Study Duration by Subject")

        chart = px.bar(
            study_df,
            x="subject",
            y="duration_minutes",
            color="subject",
            title="Study Minutes by Session"
        )

        st.plotly_chart(
            chart,
            use_container_width=True
        )

        st.subheader("Self-Rated Focus")

        focus_data = study_df.dropna(
            subset=["focus_rating"]
        )

        if not focus_data.empty:

            focus_chart = px.histogram(
                focus_data,
                x="focus_rating",
                nbins=5,
                title="Distribution of Self-Ratings"
            )

            st.plotly_chart(
                focus_chart,
                use_container_width=True
            )

        st.download_button(
            "EXPORT STUDY HISTORY",

            study_df.drop(
                columns=["started_dt"],
                errors="ignore"
            ).to_csv(index=False).encode("utf-8"),

            file_name="focus_mirror_study_history.csv",

            mime="text/csv"
        )

    st.divider()

    # --------------------------------------
    # WEBCAM MONITORING HISTORY
    # --------------------------------------

    st.subheader("Webcam Monitoring History")

    if monitoring_df.empty:

        st.info(
            "No webcam monitoring sessions saved yet."
        )

    else:

        history_display = monitoring_df.copy()

        history_display["focus_minutes"] = (
            history_display["focus_seconds"].fillna(0) / 60
        ).round(2)

        history_display["away_minutes"] = (
            history_display["away_seconds"].fillna(0) / 60
        ).round(2)

        history_display["focus_percentage"] = (
            history_display["focus_percentage"].fillna(0)
        ).round(1)

        st.dataframe(
            history_display[
                [
                    "started_at",
                    "ended_at",
                    "focus_minutes",
                    "away_minutes",
                    "focus_percentage",
                    "interruptions"
                ]
            ].rename(columns={
                "started_at": "Started",
                "ended_at": "Ended",
                "focus_minutes": "Focus (min)",
                "away_minutes": "Away (min)",
                "focus_percentage": "Focus (%)",
                "interruptions": "Interruptions"
            }),
            use_container_width=True
        )

        st.download_button(
            "EXPORT WEBCAM HISTORY",

            monitoring_df.drop(
                columns=["started_dt", "ended_dt"],
                errors="ignore"
            ).to_csv(index=False).encode("utf-8"),

            file_name="focus_mirror_monitoring_history.csv",

            mime="text/csv"
        )

        st.divider()

        # ----------------------------------
        # DAILY FOCUS TRENDS
        # ----------------------------------

        st.subheader("Daily Focus Trends")

        daily_df = monitoring_df.copy()

        daily_df["date"] = (
            daily_df["started_dt"].dt.date
        )

        daily_summary = (
            daily_df.groupby("date")
            .agg(
                focus_seconds=("focus_seconds", "sum"),
                away_seconds=("away_seconds", "sum"),
                interruptions=("interruptions", "sum")
            )
            .reset_index()
        )

        daily_summary["focus_minutes"] = (
            daily_summary["focus_seconds"] / 60
        )

        daily_summary["away_minutes"] = (
            daily_summary["away_seconds"] / 60
        )

        daily_summary["focus_percentage"] = (
            daily_summary["focus_seconds"]
            /
            (
                daily_summary["focus_seconds"]
                + daily_summary["away_seconds"]
            ).replace(0, float("nan"))
            * 100
        ).fillna(0)

        daily_chart = px.line(
            daily_summary,
            x="date",
            y=["focus_minutes", "away_minutes"],
            markers=True,
            title="Daily Focus and Away Time",
            labels={
                "date": "Date",
                "value": "Minutes",
                "variable": "Category"
            }
        )

        st.plotly_chart(
            daily_chart,
            use_container_width=True
        )

        st.dataframe(
            daily_summary[
                [
                    "date",
                    "focus_minutes",
                    "away_minutes",
                    "focus_percentage",
                    "interruptions"
                ]
            ].round(2),
            use_container_width=True
        )

        st.divider()

        # ----------------------------------
        # WEEKLY FOCUS TRENDS
        # ----------------------------------

        st.subheader("Weekly Focus Trends")

        weekly_df = monitoring_df.copy()

        weekly_df["week"] = (
            weekly_df["started_dt"]
            .dt.to_period("W")
            .astype(str)
        )

        weekly_summary = (
            weekly_df.groupby("week")
            .agg(
                focus_seconds=("focus_seconds", "sum"),
                away_seconds=("away_seconds", "sum"),
                interruptions=("interruptions", "sum")
            )
            .reset_index()
        )

        weekly_summary["focus_percentage"] = (
            weekly_summary["focus_seconds"]
            /
            (
                weekly_summary["focus_seconds"]
                + weekly_summary["away_seconds"]
            ).replace(0, float("nan"))
            * 100
        ).fillna(0)

        weekly_summary["focus_minutes"] = (
            weekly_summary["focus_seconds"] / 60
        )

        weekly_chart = px.bar(
            weekly_summary,
            x="week",
            y="focus_percentage",
            title="Weekly Average Focus Percentage",
            labels={
                "week": "Week",
                "focus_percentage": "Focus (%)"
            }
        )

        weekly_chart.update_yaxes(
            range=[0, 100]
        )

        st.plotly_chart(
            weekly_chart,
            use_container_width=True
        )

        st.dataframe(
            weekly_summary[
                [
                    "week",
                    "focus_minutes",
                    "focus_percentage",
                    "interruptions"
                ]
            ].round(2),
            use_container_width=True
        )


# ==========================================
# WEBCAM & FOCUS MONITOR
# ==========================================

elif page == "Webcam":

    st.header("Live Focus Monitoring")

    st.caption(
        "Real-time face presence detection "
        "and study session analytics."
    )

    st.info(
        "Camera processing runs locally through Python. "
        "Face presence is an availability indicator, "
        "not proof of concentration."
    )

    ctx = webrtc_streamer(
        key="focus-mirror-camera",

        video_processor_factory=FocusVideoProcessor,

        media_stream_constraints={
            "video": True,
            "audio": False
        },

        async_processing=True
    )

    # Keep processor reference
    if ctx.video_processor is not None:

        st.session_state.focus_processor = (
            ctx.video_processor
        )

    # Refresh while camera is running
    if ctx.state.playing:

        st_autorefresh(
            interval=1000,
            key="focus_monitor_refresh"
        )

    processor = st.session_state.focus_processor

    if processor is not None:

        stats = processor.get_stats()

        st.divider()

        st.subheader("Live Session Statistics")

        col1, col2, col3 = st.columns(3)

        col1.metric(
            "Focus Time",
            f"{stats['focus_time']:.1f} sec"
        )

        col2.metric(
            "Away Time",
            f"{stats['away_time']:.1f} sec"
        )

        col3.metric(
            "Interruptions",
            stats["interruptions"]
        )

        st.divider()

        st.subheader("Focus Performance")

        col1, col2 = st.columns(2)

        col1.metric(
            "Focus Percentage",
            f"{stats['focus_percentage']:.1f}%"
        )

        col2.metric(
            "Total Monitored Time",
            f"{stats['total_time']:.1f} sec"
        )

        st.progress(
            min(
                max(stats["focus_percentage"] / 100, 0),
                1.0
            )
        )

        if stats["is_away"]:

            st.warning("Currently marked away.")

        else:

            st.success("Currently present.")

        st.divider()

        st.subheader("Save Your Session")

        if not processor.session_saved:

            st.warning(
                "Save your session before stopping the webcam."
            )

            if st.button(
                "SAVE & END SESSION",
                type="primary",
                use_container_width=True
            ):

                try:

                    session_id = processor.finish_session()

                    if session_id is not None:

                        st.success(
                            f"Session saved successfully! "
                            f"Database ID: {session_id}"
                        )

                        st.rerun()

                    else:

                        st.error(
                            "Could not save the session. "
                            "Check the tracker timestamps."
                        )

                except Exception as error:

                    st.error(
                        f"Session save failed: {error}"
                    )

        else:

            st.success(
                f"Session saved successfully! "
                f"Database ID: {processor.saved_session_id}"
            )

            st.caption(
                "You can now stop the webcam."
            )

    else:

        st.info(
            "Start the camera above to begin monitoring."
        )

    st.divider()

    with st.expander("Manual Snapshot"):

        st.caption(
            "Stop live monitoring before opening the "
            "manual camera to avoid camera conflicts."
        )

        photo = st.camera_input(
            "Take a snapshot manually"
        )

        if photo is not None:

            st.image(
                photo,
                caption="User-triggered snapshot"
            )

            if st.button("SAVE SNAPSHOT"):

                path = save_snapshot(
                    photo.getvalue()
                )

                st.success(
                    f"Snapshot saved: {path.name}"
                )


# ==========================================
# ABOUT
# ==========================================

elif page == "About":

    st.header("About Focus Mirror")

    st.write(
        """
        **Focus Mirror 1.1** is a local-first study monitoring
        and environmental analytics prototype.

        Its purpose is to help users understand their study
        sessions and their surrounding study environment.
        """
    )

    st.subheader("Core Features")

    st.markdown("""
    - Study session tracking
    - Webcam-based face presence monitoring
    - Focus and away-time estimation
    - Interruption tracking
    - Daily and weekly focus trends
    - Environmental light monitoring
    - SQLite database storage
    - CSV report exports
    """)

    st.subheader("Technology Stack")

    st.markdown("""
    - Python
    - Streamlit
    - OpenCV
    - Streamlit WebRTC
    - SQLite
    - Pandas
    - Plotly
    - ESP32 integration (planned)
    """)
