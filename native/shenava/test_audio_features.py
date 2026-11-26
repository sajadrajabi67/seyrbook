import unittest
import numpy as np

from audio_features import log_mel_spectrogram, preemphasize, load_mel_filters


class AudioFeatureTests(unittest.TestCase):
    def test_preemphasis(self):
        actual = preemphasize(np.array([1.0, 0.5, 0.25], dtype=np.float32))
        expected = np.array([1.0, -0.47, -0.235], dtype=np.float32)
        np.testing.assert_allclose(actual, expected, rtol=1e-6, atol=1e-6)

    def test_log_mel_shape_and_finite_values(self):
        audio = np.sin(np.arange(1600, dtype=np.float32) * 0.03)
        filters = np.ones((80, 257), dtype=np.float32) / 257.0
        features = log_mel_spectrogram(audio, filters)
        self.assertEqual(features.shape, (80, 11))
        self.assertEqual(features.dtype, np.float32)
        self.assertTrue(np.isfinite(features).all())

    def test_publisher_filterbank_processes_audio_when_available(self):
        from pathlib import Path
        sidecar = Path("mel_filters_slaney_80x257.json")
        if not sidecar.exists():
            self.skipTest("Publisher filterbank is downloaded by CI, not stored in source")
        filters = load_mel_filters(sidecar)
        audio = np.sin(np.arange(3200, dtype=np.float32) * 0.025)
        features = log_mel_spectrogram(audio, filters)
        self.assertEqual(features.shape, (80, 21))
        self.assertTrue(np.isfinite(features).all())

    def test_rejects_wrong_filter_shape(self):
        with self.assertRaises(ValueError):
            log_mel_spectrogram(np.ones(1600, dtype=np.float32), np.ones((80, 256), dtype=np.float32))


if __name__ == "__main__":
    unittest.main()
