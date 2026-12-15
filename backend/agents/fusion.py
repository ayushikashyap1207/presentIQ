from schemas.metrics import MetricsBase
from utils.logger import get_logger

logger = get_logger(__name__)


def _visual_value(video_metrics: dict, keys, default: float = -1.0) -> float:
    """Read a visual metric, using -1.0 when the client could not measure it."""
    for key in keys:
        if key in video_metrics and video_metrics[key] is not None:
            try:
                value = float(video_metrics[key])
            except (TypeError, ValueError):
                continue
            if value >= 0:
                return value
    return default


class MetricFusionAgent:
    @staticmethod
    def fuse_metrics(
        video_metrics: dict,
        audio_metrics: dict,
        speech_metrics: dict
    ) -> MetricsBase:
        """
        Combines client-side visual metrics with server-side acoustic/linguistic metrics
        to form the unified Metrics schema.

        Visual metrics are stored as -1 when tracking was unavailable, so the analysis
        layer can mark them as "not measured" instead of inventing values.
        """
        logger.info("Fusing visual, audio, and speech metrics.")

        video_metrics = video_metrics or {}

        eye_contact = _visual_value(video_metrics, ["eyeContact", "eye_contact_percentage"])
        posture = _visual_value(video_metrics, ["postureScore", "posture_score"])
        head_stability = _visual_value(video_metrics, ["headStability", "head_stability_score"])
        fidget = _visual_value(video_metrics, ["fidgetScore", "fidget_score"])

        # Extract acoustic metrics (from librosa)
        pitch_variance = float(audio_metrics.get("pitch_variance", -1.0))
        pitch_label = str(audio_metrics.get("pitch_label", "Not measured"))
        volume_consistency = float(audio_metrics.get("volume_consistency", -1.0))

        # Extract speech metrics (from whisper timestamps)
        average_wpm = float(speech_metrics.get("average_wpm", -1.0))
        filler_words = float(speech_metrics.get("filler_words_count", -1.0))
        pauses = float(speech_metrics.get("pauses_count", -1.0))

        return MetricsBase(
            eye_contact_percentage=eye_contact,
            posture_score=posture,
            head_stability_score=head_stability,
            fidget_score=fidget,
            pitch_variance=pitch_variance,
            pitch_label=pitch_label,
            volume_consistency=volume_consistency,
            average_wpm=average_wpm,
            filler_words_count=filler_words,
            pauses_count=pauses,
        )
