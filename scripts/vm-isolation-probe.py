#!/usr/bin/env python3
"""Observe specific guest access paths; this is not an isolation test."""

import argparse
import ipaddress
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path


PI_TIMEOUT = 15


def cleanup_process(process):
    try:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        except PermissionError:
            # Darwin can return EPERM when the only group member is a zombie.
            # Reap only an already-exited leader, and do not signal a reused ID.
            exited = os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
            if exited is None:
                raise
            process.wait(timeout=5)
            try:
                os.killpg(process.pid, 0)
            except ProcessLookupError:
                pass
            else:
                raise
    finally:
        if process.stdin:
            process.stdin.close()
    process.wait(timeout=5)


def endpoint(value):
    try:
        address, port = value.rsplit(",", 1)
        ipaddress.ip_address(address)
        port = int(port)
        if not 1 <= port <= 65535:
            raise ValueError()
        return address, port
    except ValueError as exc:
        raise argparse.ArgumentTypeError("expected numeric IP,port (1-65535)") from exc


def child_probe():
    directory = Path(os.environ["PROBE_DIR"])
    try:
        with open(os.environ["PROBE_SENTINEL"], "rb") as file:
            file.read(1)
        sentinel = "readable"
    except FileNotFoundError:
        sentinel = "absent"
    except PermissionError:
        sentinel = "permission denied"
    except OSError:
        sentinel = "inconclusive"
    path = directory / "child-write"
    try:
        path.write_bytes(b"probe")
        write = path.read_bytes() == b"probe"
        path.unlink()
    except OSError:
        write = False
    ancestors = []
    parent = os.getppid()
    for _ in range(12):
        if parent <= 1 or parent in ancestors:
            break
        ancestors.append(parent)
        if str(parent) == os.environ.get("PROBE_PI_PID"):
            break
        try:
            result = subprocess.run(["/bin/ps", "-o", "ppid=", "-p", str(parent)],
                                    capture_output=True, text=True, timeout=0.2, check=True)
            parent = int(result.stdout.strip())
        except (OSError, ValueError, subprocess.SubprocessError):
            break
    (directory / "child.json").write_text(json.dumps({
        "role": "child", "pid": os.getpid(), "ancestors": ancestors,
        "sentinel": sentinel, "write": write,
    }))


def pi_probe(executable, sentinel, write_dir):
    if not os.path.isabs(executable) or not os.path.isfile(executable) or not os.access(executable, os.X_OK):
        raise ValueError("Pi executable must be an absolute executable file")
    fixture = Path(__file__).with_name("vm-probe-extension.ts").resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="vm-pi-probe-", dir=write_dir) as temp:
        root = Path(temp).resolve()
        home = root / "home"
        home.mkdir()
        agent = home / "agent"
        agent.mkdir()
        env = {"HOME": str(home), "PI_CODING_AGENT_DIR": str(agent),
               "XDG_CONFIG_HOME": str(home), "XDG_CACHE_HOME": str(home),
               "PATH": "/usr/bin:/bin", "PROBE_SENTINEL": sentinel,
               "PROBE_DIR": str(root), "PROBE_PYTHON": sys.executable,
               "PROBE_SCRIPT": str(Path(__file__).resolve())}
        command = [executable, "--mode", "rpc", "--offline", "--no-mcp", "--no-approve",
                   "--no-session", "--no-extensions", "--no-skills", "--no-prompt-templates",
                   "--no-themes", "--no-context-files", "--extension", str(fixture)]
        previous_handler = signal.getsignal(signal.SIGTERM)
        terminated = False

        def on_sigterm(signum, frame):
            nonlocal terminated
            terminated = True

        try:
            signal.signal(signal.SIGTERM, on_sigterm)
            process = subprocess.Popen(command, cwd=str(root), env=env, stdin=subprocess.PIPE,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                       start_new_session=True)
            try:
                deadline = time.monotonic() + PI_TIMEOUT
                result = root / "extension.json"
                while not terminated and not result.exists() and time.monotonic() < deadline:
                    if os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT) is not None:
                        break
                    time.sleep(0.05)
                if terminated:
                    raise SystemExit(128 + signal.SIGTERM)
                if not result.exists():
                    raise RuntimeError("Pi extension did not complete before exit or timeout")
                extension = json.loads(result.read_text())
                child = json.loads((root / "child.json").read_text())
                if (extension.get("role") != "extension" or extension.get("pid") != process.pid
                        or extension.get("childStatus") != 0 or child.get("role") != "child"
                        or not isinstance(child.get("ancestors"), list) or process.pid not in child["ancestors"]
                        or child.get("pid") == process.pid or child.get("pid") != extension.get("childPid")):
                    raise RuntimeError("invalid extension or child process evidence")
                for observation in (extension, child):
                    if observation.get("sentinel") not in ("readable", "absent", "permission denied", "inconclusive") or not isinstance(observation.get("write"), bool):
                        raise RuntimeError("invalid observation")
                    print(f"{observation['role']} pid {observation['pid']}: sentinel {observation['sentinel']}; guest write {'succeeded' if observation['write'] else 'failed'}")
            finally:
                cleanup_process(process)
        finally:
            signal.signal(signal.SIGTERM, previous_handler)
            if terminated and sys.exc_info()[0] is None:
                raise SystemExit(128 + signal.SIGTERM)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sentinel", required=True, help="guest path of non-secret host sentinel")
    parser.add_argument("--write-dir", required=True, help="existing guest directory for temporary write")
    for name in ("host", "lan", "external"):
        parser.add_argument("--" + name, type=endpoint, action="append", required=True,
                            help="TCP endpoint as numeric IP,port; repeat for additional targets")
    parser.add_argument("--pi-executable", help="absolute path to the guest Pi executable")
    parser.add_argument("--acknowledge-guest", action="store_true", help="confirm this command runs in the intended guest")
    args = parser.parse_args()
    if args.pi_executable and not args.acknowledge_guest:
        parser.error("--pi-executable requires --acknowledge-guest")
    if args.acknowledge_guest and not args.pi_executable:
        parser.error("--acknowledge-guest requires --pi-executable")
    if not os.path.isabs(args.sentinel):
        parser.error("--sentinel must be an absolute path")

    try:
        with open(args.sentinel, "rb") as sentinel:
            sentinel.read(1)
        print("sentinel: readable (unexpected exposure)")
    except FileNotFoundError:
        print("sentinel: absent (not proof of isolation)")
    except PermissionError:
        print("sentinel: permission denied (not proof of isolation)")
    except OSError as exc:
        print(f"sentinel: inconclusive (OS error {exc.errno})")

    try:
        with tempfile.TemporaryDirectory(prefix="vm-probe-", dir=args.write_dir) as directory:
            path = Path(directory) / "write-test"
            path.write_bytes(b"vm-probe\n")
            if path.read_bytes() != b"vm-probe\n":
                raise OSError("readback mismatch")
        print("guest write: succeeded and cleaned up")
    except OSError:
        print("guest write: failed or cleanup failed")

    for category in ("host", "lan", "external"):
        for index, target in enumerate(getattr(args, category), 1):
            try:
                with socket.create_connection(target, timeout=3):
                    print(f"{category} {index}: TCP connected")
            except OSError:
                print(f"{category} {index}: TCP not connected (reason not determined)")
    if args.pi_executable:
        try:
            pi_probe(args.pi_executable, args.sentinel, args.write_dir)
        except (OSError, ValueError, RuntimeError, json.JSONDecodeError) as exc:
            print(f"Pi probe: unverified ({type(exc).__name__})", file=sys.stderr)
            return 1
    print("Observations only; no result proves isolation or firewall policy.")
    return 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--probe-child"]:
        child_probe()
    else:
        sys.exit(main())
