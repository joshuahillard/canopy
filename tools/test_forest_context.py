import contextlib
import io
import os
import unittest
from unittest import mock

import forest_context


class TeamContextCliTest(unittest.TestCase):
    def test_prints_body_on_200_markdown(self):
        body = b"# Plans\n"
        res = mock.Mock(status=200, getheader=mock.Mock(return_value="text/markdown; charset=utf-8"),
                        read=mock.Mock(return_value=body))
        fake = mock.Mock(__enter__=mock.Mock(return_value=res), __exit__=mock.Mock(return_value=False))
        with mock.patch("urllib.request.urlopen", return_value=fake) as open_:
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(forest_context.main([]), 0)
            self.assertEqual(out.getvalue().strip(), "# Plans")
            open_.assert_called_once()
            self.assertEqual(open_.call_args[0][0], "http://127.0.0.1:8790/api/forest/context")

    def test_writes_utf8_bytes_when_stdout_is_cp1252(self):
        body = "café → plan".encode("utf-8")
        res = mock.Mock(status=200, getheader=mock.Mock(return_value="text/markdown"), read=mock.Mock(return_value=body))
        fake = mock.Mock(__enter__=mock.Mock(return_value=res), __exit__=mock.Mock(return_value=False))
        raw = io.BytesIO()
        stdout = io.TextIOWrapper(raw, encoding="cp1252", write_through=True)
        with mock.patch("urllib.request.urlopen", return_value=fake), mock.patch("sys.stdout", stdout):
            self.assertEqual(forest_context.main([]), 0)
        self.assertEqual(raw.getvalue().decode("utf-8"), "café → plan")

    def test_cli_base_url_argument(self):
        res = mock.Mock(status=200, getheader=mock.Mock(return_value="text/plain"), read=mock.Mock(return_value=b"ok"))
        fake = mock.Mock(__enter__=mock.Mock(return_value=res), __exit__=mock.Mock(return_value=False))
        with mock.patch("urllib.request.urlopen", return_value=fake) as open_:
            forest_context.main(["http://canopy.test:9000"])
            self.assertEqual(open_.call_args[0][0], "http://canopy.test:9000/api/forest/context")

    def test_canopy_url_env_fallback(self):
        res = mock.Mock(status=200, getheader=mock.Mock(return_value="text/plain"), read=mock.Mock(return_value=b"x"))
        fake = mock.Mock(__enter__=mock.Mock(return_value=res), __exit__=mock.Mock(return_value=False))
        with mock.patch.dict(os.environ, {"CANOPY_URL": "http://env:1"}, clear=False):
            with mock.patch("urllib.request.urlopen", return_value=fake) as open_:
                forest_context.main([])
                self.assertEqual(open_.call_args[0][0], "http://env:1/api/forest/context")

    def test_silent_on_non_text_content_type(self):
        res = mock.Mock(status=200, getheader=mock.Mock(return_value="application/json"), read=mock.Mock(return_value=b"{}"))
        fake = mock.Mock(__enter__=mock.Mock(return_value=res), __exit__=mock.Mock(return_value=False))
        with mock.patch("urllib.request.urlopen", return_value=fake):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(forest_context.main([]), 0)
            self.assertEqual(out.getvalue(), "")

    def test_silent_on_error(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("refused")):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(forest_context.main([]), 0)
            self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
