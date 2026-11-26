import unittest

from ctc_decoder import StreamingGreedyCTC


class StreamingGreedyCTCTests(unittest.TestCase):
    def setUp(self):
        self.tokens = [f"t{i}" for i in range(1025)]
        self.tokens[1] = "▁سلام"
        self.tokens[2] = "دنیا"
        self.tokens[3] = "▁قطار"
        self.decoder = StreamingGreedyCTC(self.tokens)

    def test_repeat_collapses_across_chunk_boundary(self):
        self.decoder.accept_ids([1, 1])
        self.decoder.accept_ids([1, 2, 1024, 2, 3])
        self.assertEqual(self.decoder.text, "سلامدنیادنیا قطار")

    def test_blank_resets_repeat_state(self):
        self.decoder.accept_ids([1])
        self.decoder.accept_ids([1024, 1])
        self.assertEqual(self.decoder.text, "سلام سلام")

    def test_reset_clears_stream_state(self):
        self.decoder.accept_ids([1, 2])
        self.decoder.reset()
        self.decoder.accept_ids([3])
        self.assertEqual(self.decoder.text, "قطار")


if __name__ == "__main__":
    unittest.main()
