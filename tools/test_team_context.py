import contextlib
import io
import unittest
from unittest import mock

import team_context


class TeamContextCliTest(unittest.TestCase):
    def test_prints_body_on_200(self):
        body = b"# Plans\n"
        fake = mock.Mock(status=200, read=mock.Mock(return_value=body), __enter__=mock.Mock(return_value=mock.Mock(status=200, read=mock.Mock(return_value=body))),
                     __exit__=mock.Mock(return_value=False))
        with mock.patch("urllib.request.urlopen", return_value=fake):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(team_context.main(), 0)
            self.assertEqual(out.getvalue().strip(), "# Plans")

    def test_silent_on_error(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("refused")):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(team_context.main(), 0)
            self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
