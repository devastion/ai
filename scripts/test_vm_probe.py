import contextlib
import importlib.util
import io
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("vm_probe", Path(__file__).with_name("vm-isolation-probe.py"))
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class ProbeTests(unittest.TestCase):
    def run_probe(self, sentinel, directory, endpoint):
        args = ["probe", "--sentinel", str(sentinel), "--write-dir", str(directory)]
        for name in ("host", "lan", "external"):
            args += ["--" + name, endpoint]
        output = io.StringIO()
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(output):
            probe.main()
        return output.getvalue()

    def test_readable_and_absent_sentinel_and_loopback(self):
        with tempfile.TemporaryDirectory() as directory, socket.socket() as server:
            server.bind(("127.0.0.1", 0))
            server.listen(4)
            sentinel = Path(directory) / "sentinel"
            sentinel.write_text("never print this")
            target = f"127.0.0.1,{server.getsockname()[1]}"
            result = self.run_probe(sentinel, directory, target)
            self.assertIn("sentinel: readable", result)
            self.assertNotIn("never print this", result)
            self.assertIn("guest write: succeeded and cleaned up", result)
            self.assertIn("host 1: TCP connected", result)
            self.assertEqual(list(Path(directory).iterdir()), [sentinel])
            sentinel.unlink()
            with patch.object(probe.socket, "create_connection", side_effect=TimeoutError()):
                result = self.run_probe(sentinel, directory, target)
            self.assertIn("sentinel: absent", result)
            self.assertIn("external 1: TCP not connected", result)

    def test_pi_probe_controlled_fake_and_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake = root / "fake-pi"
            fake.write_text("""#!/usr/bin/python3
import json, os, subprocess
from pathlib import Path
root = Path(os.environ['PROBE_DIR'])
assert 'SECRET_TEST' not in os.environ
assert os.path.samefile(os.getcwd(), root)
assert '--no-extensions' in __import__('sys').argv
child = subprocess.run([os.environ['PROBE_PYTHON'], os.environ['PROBE_SCRIPT'], '--probe-child'], env=os.environ)
(root / 'extension.json').write_text(json.dumps({'role':'extension','pid':os.getpid(), 'ppid':os.getppid(), 'sentinel':'absent', 'write':True, 'childStatus':child.returncode, 'childPid':json.loads((root / 'child.json').read_text())['pid']}))
""")
            fake.chmod(0o755)
            output = io.StringIO()
            with patch.dict('os.environ', {'SECRET_TEST': 'secret'}), contextlib.redirect_stdout(output):
                probe.pi_probe(str(fake), str(root / 'missing'), directory)
            self.assertIn('extension pid', output.getvalue())
            self.assertIn('child pid', output.getvalue())
            self.assertIn('sentinel absent; guest write succeeded', output.getvalue())
            self.assertEqual(list(root.iterdir()), [fake])

    def test_relative_temporary_directory_is_resolved_for_guest_process(self):
        temporary_directory = tempfile.TemporaryDirectory
        with temporary_directory() as directory:
            root = Path(directory)
            fake = root / 'fake-pi'
            fake.write_text(f'''#!{sys.executable}
import json, os, subprocess
from pathlib import Path
root = Path(os.environ['PROBE_DIR'])
assert root.is_absolute()
assert os.path.samefile(os.getcwd(), root)
assert Path(os.environ['HOME']).is_absolute()
child = subprocess.run([os.environ['PROBE_PYTHON'], os.environ['PROBE_SCRIPT'], '--probe-child'], env=os.environ)
child_pid = json.loads((root / 'child.json').read_text())['pid']
(root / 'extension.json').write_text(json.dumps({{'role':'extension', 'pid':os.getpid(), 'sentinel':'absent', 'write':True, 'childStatus':child.returncode, 'childPid':child_pid}}))
''')
            fake.chmod(0o755)
            @contextlib.contextmanager
            def relative_temporary_directory(*args, **kwargs):
                with temporary_directory(*args, **kwargs) as path:
                    yield os.path.relpath(path)
            output = io.StringIO()
            with patch.object(probe.tempfile, 'TemporaryDirectory', relative_temporary_directory), contextlib.redirect_stdout(output):
                probe.pi_probe(str(fake), str(root / 'missing'), os.path.relpath(directory))
            self.assertIn('child pid', output.getvalue())
            self.assertEqual(list(root.iterdir()), [fake])

    def test_pi_probe_rejects_missing_and_invalid_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                probe.pi_probe('pi', '/missing', directory)
            fake = Path(directory) / 'fake'
            fake.write_text('#!/bin/sh\nexit 0\n')
            fake.chmod(0o755)
            with self.assertRaises(RuntimeError):
                probe.pi_probe(str(fake), '/missing', directory)
            self.assertEqual(list(Path(directory).iterdir()), [fake])

    def test_rejects_bad_spawn_pid_and_missing_ancestry(self):
        with tempfile.TemporaryDirectory() as directory:
            fake = Path(directory) / 'fake'
            fake.write_text(f'''#!{sys.executable}
import json, os
from pathlib import Path
root = Path(os.environ['PROBE_DIR'])
case = Path(os.environ['PROBE_SENTINEL']).name
pid = os.getpid()
child = {{'role':'child', 'pid':pid + 1, 'ancestors': [pid] if case == 'bad-pid' else [1], 'sentinel':'absent', 'write': True}}
(root / 'child.json').write_text(json.dumps(child))
(root / 'extension.json').write_text(json.dumps({{'role':'extension', 'pid':pid, 'childPid':pid + (2 if case == 'bad-pid' else 1), 'childStatus':0, 'sentinel':'absent', 'write':True}}))
''')
            fake.chmod(0o755)
            for case in ('bad-pid', 'bad-ancestry'):
                with self.subTest(case=case), self.assertRaisesRegex(RuntimeError, 'invalid extension or child'):
                    probe.pi_probe(str(fake), str(Path(directory) / case), directory)

    def test_early_exit_is_not_reaped_before_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            fake = Path(directory) / 'fake'
            fake.write_text('#!/bin/sh\nexit 0\n')
            fake.chmod(0o755)
            original = probe.cleanup_process
            def check_unreaped(process):
                self.assertIsNone(process.returncode)
                self.assertIsNotNone(os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT))
                original(process)
            with patch.object(probe, 'cleanup_process', side_effect=check_unreaped):
                with self.assertRaises(RuntimeError):
                    probe.pi_probe(str(fake), str(Path(directory) / 'missing'), directory)

    def test_cleanup_of_exited_unreaped_process(self):
        process = subprocess.Popen([sys.executable, '-c', 'pass'], start_new_session=True)
        os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOWAIT)
        probe.cleanup_process(process)
        self.assertIsNotNone(process.returncode)

    def test_cleanup_does_not_hide_permission_error_for_live_process(self):
        process = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(10)'], start_new_session=True)
        try:
            with patch.object(probe.os, 'killpg', side_effect=PermissionError('denied')):
                with self.assertRaises(PermissionError):
                    probe.cleanup_process(process)
        finally:
            process.kill()
            process.wait()

    def test_cleanup_propagates_denial_when_group_may_remain(self):
        process = subprocess.Popen([sys.executable, '-c', 'pass'], start_new_session=True)
        os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOWAIT)
        with patch.object(probe.os, 'killpg', side_effect=[PermissionError('denied'), None]):
            with self.assertRaises(PermissionError):
                probe.cleanup_process(process)
        self.assertIsNotNone(process.returncode)

    def test_timeout_kills_process_and_child(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake = root / 'fake'
            marker = root / 'escaped'
            ready = root / 'ready'
            child_code = f"import time; open({str(ready)!r}, 'w').close(); time.sleep(2); open({str(marker)!r}, 'w').write('alive')"
            fake.write_text(f'''#!{sys.executable}
import subprocess, sys, time
subprocess.Popen([sys.executable, '-c', {child_code!r}])
time.sleep(10)
''')
            fake.chmod(0o755)
            with patch.object(probe, 'PI_TIMEOUT', 1):
                with self.assertRaisesRegex(RuntimeError, 'timeout'):
                    probe.pi_probe(str(fake), str(root / 'missing'), directory)
            self.assertTrue(ready.exists(), 'child never started')
            time.sleep(2.2)
            self.assertFalse(marker.exists(), 'child survived process-group cleanup')
            self.assertEqual(set(root.iterdir()), {fake, ready})

    def test_sigterm_cleans_pi_and_child(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake = root / 'fake'
            ready = root / 'ready'
            child_ready = root / 'child-ready'
            parent_escape = root / 'parent-escaped'
            child_escape = root / 'child-escaped'
            child_code = f"import time; open({str(child_ready)!r}, 'w').close(); time.sleep(2); open({str(child_escape)!r}, 'w').close()"
            fake.write_text(f'''#!{sys.executable}
import subprocess, sys, time
subprocess.Popen([sys.executable, '-c', {child_code!r}])
open({str(ready)!r}, 'w').close()
time.sleep(2)
open({str(parent_escape)!r}, 'w').close()
time.sleep(10)
''')
            fake.chmod(0o755)
            code = ("import importlib.util; "
                    f"s=importlib.util.spec_from_file_location('probe', {str(Path(probe.__file__).resolve())!r}); "
                    "m=importlib.util.module_from_spec(s); s.loader.exec_module(m); "
                    f"m.pi_probe({str(fake)!r}, {str(root / 'missing')!r}, {directory!r})")
            outer = subprocess.Popen([sys.executable, '-c', code], stderr=subprocess.PIPE)
            try:
                deadline = time.monotonic() + 5
                while not (ready.exists() and child_ready.exists()) and time.monotonic() < deadline:
                    time.sleep(0.02)
                self.assertTrue(ready.exists() and child_ready.exists(), 'fake Pi and child did not start')
                outer.send_signal(signal.SIGTERM)
                _, stderr = outer.communicate(timeout=5)
                self.assertEqual(outer.returncode, 128 + signal.SIGTERM, stderr.decode())
                time.sleep(2.2)
                self.assertFalse(parent_escape.exists())
                self.assertFalse(child_escape.exists())
                self.assertFalse(list(root.glob('vm-pi-probe-*')))
            finally:
                if outer.poll() is None:
                    outer.kill()
                    outer.communicate()
                if outer.stderr:
                    outer.stderr.close()

    def test_sigterm_handler_is_restored(self):
        previous = signal.getsignal(signal.SIGTERM)
        def custom_handler(signum, frame):
            pass
        signal.signal(signal.SIGTERM, custom_handler)
        try:
            with tempfile.TemporaryDirectory() as directory:
                fake = Path(directory) / 'fake'
                fake.write_text('#!/bin/sh\nexit 0\n')
                fake.chmod(0o755)
                with self.assertRaises(RuntimeError):
                    probe.pi_probe(str(fake), str(Path(directory) / 'missing'), directory)
            self.assertIs(signal.getsignal(signal.SIGTERM), custom_handler)
        finally:
            signal.signal(signal.SIGTERM, previous)

    def test_acknowledgement_required(self):
        args = ['probe', '--sentinel', '/missing', '--write-dir', '/tmp', '--pi-executable', '/bin/true']
        for name in ('host', 'lan', 'external'):
            args += ['--' + name, '127.0.0.1,1']
        with patch.object(sys, 'argv', args), contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            probe.main()

    def test_invalid_endpoint_and_failed_write(self):
        with self.assertRaises(Exception):
            probe.endpoint("example.com,80")
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(probe.socket, "create_connection", side_effect=OSError()):
                result = self.run_probe(Path(directory) / "missing", Path(directory) / "missing", "127.0.0.1,1")
            self.assertIn("guest write: failed", result)


if __name__ == "__main__":
    unittest.main()
