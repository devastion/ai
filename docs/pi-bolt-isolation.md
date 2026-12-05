# Run Pi-Bolt in a disposable guest

This guide applies to an already provisioned disposable VM with a compatible guest OS and CPU. The guest must already have Python 3 and a compatible Pi or Pi-Bolt executable and extensions. This guide does not provision, install or launch a VM. Use your VM platform's console and documentation for those operations.

## Security boundary

The entire Pi process, its extensions and their child processes must run inside the guest. Do not mount the host workspace, home directory, agent configuration, sockets, SSH agent or credential store. Disable shared folders, clipboard, host integration and device passthrough where the platform allows. Copy only reviewed workspace files into guest-owned storage. Do not copy host agent configuration or secrets with the workspace. Check the copied tree for symlinks or other references to host resources.

A VM is not automatically isolated. Configure and enforce network restrictions outside the guest, using the VM platform, host firewall or upstream network. Block host and LAN access and allow only the external destinations required by your policy. Account for IPv4, IPv6, DNS, proxies, NAT, metadata services and alternate interfaces. Verify the policy from both sides with platform-specific tools. The guest administrator can change guest-local firewall rules, so do not rely on those rules alone.

Real credentials supplied to Pi are exposed to the guest, its extensions, child processes and potentially the model provider. A compromised guest can steal or transmit them through any permitted channel. Use scoped, short-lived credentials and revoke them after use. Never put credentials in command arguments, probe endpoints, test files, logs or screenshots. Do not use valuable host files as sentinels. Destroy the guest and its disks after use, and handle copied outputs as untrusted.

## Prepare and observe

1. On the host, create a non-secret sentinel file outside the copied workspace. Record its absolute path. Do not share or copy it into the guest. The path alone is the probe target; the probe never prints its contents.
2. Start the existing VM using its platform interface. Confirm its identity through the platform console. If it is unavailable or incompatible, stop. Never run Pi on the host as a fallback.
3. Copy the reviewed workspace and `scripts/vm-isolation-probe.py` plus `scripts/vm-probe-extension.ts` into guest-owned storage using your platform's file-copy mechanism, not a mount. Verify that no host directories or agents are shared. Check the guest workspace and Python availability in the guest console.
4. From the guest, run the following command after replacing every placeholder. Supply a numeric IP and TCP port for each category. Use an actual listening service for a meaningful reachability observation. Repeat an option to test additional endpoints, including IPv6 where applicable. These probes open TCP connections but send no application data or credentials. Obtain authorization before probing endpoints.

```sh
python3 scripts/vm-isolation-probe.py --sentinel /absolute/host/sentinel/path --write-dir /guest/workspace --host 192.0.2.1,1234 --lan 192.0.2.2,1234 --external 192.0.2.3,1234
```

The addresses above are documentation placeholders, not actual test targets. The sentinel result reports readability, absence, permission denial or an inconclusive OS error. A missing path or permission denial does not prove that other host files are inaccessible. The write check creates, reads and removes a temporary file in the specified guest directory. Check for cleanup failures. Each endpoint reports a TCP connection or a failure without diagnosing its cause. A refusal, timeout, DNS issue, stopped service or firewall can all make a connection fail. Numeric IPs avoid DNS during this check. The program exits successfully even when observations are unfavorable; inspect every line rather than treating exit status as an isolation verdict.

## Verify the Pi process tree without inference

In the guest console, with credentials absent and guest egress blocked, add `--pi-executable /absolute/guest/path/to/pi-bolt --acknowledge-guest` to the command above. The acknowledgement is an operator assertion, not VM detection. Never supply a host executable or run this on the host as a fallback. Confirm the path, the guest identity and that the write directory is guest-owned, not shared, before running. If the executable or fixture is missing, stop; do not install anything.

The optional probe starts only that executable in a fresh temporary directory, with an empty temporary agent configuration and a minimal environment. It uses Pi-Bolt's documented RPC mode, `--no-session`, `--no-extensions` plus explicit `--extension`, and the extension's `session_start` event; it sends no prompt or inference request. The fixture samples the sentinel and a temporary write, then starts a Python child which independently does the same. Both report PIDs and observations; the probe checks the spawned PID and the child's ancestry using `/bin/ps` (up to 12 ancestors), then cleans up. If ancestry cannot be read, the probe is unverified. An unverified probe exits nonzero; a successful probe is still only an observation. Verify the installed version supports these options; incompatible versions may fail. Compiled-in or malicious executables are not made safe by these options. Never use an untrusted executable.

Cleanup targets Pi's original process group, including on SIGTERM to the probe. Descendants that detach into other process groups are not covered and may survive; no PID scanning is attempted. SIGKILL or a host crash can also prevent cleanup. Use the VM platform to inspect and destroy the disposable guest.

The reported PIDs are guest namespace observations, not proof of VM placement. Independently verify the guest and its processes using the VM platform's host-side inspection tools, and inspect sharing and network policy on the host. A short-lived child may need separate platform tracing to observe externally. If independent evidence is unavailable, report placement unverified. These checks do not prove every future extension or child remains confined.

Only after independent policy and process verification should an authorized user supply credentials inside the guest and run their intended workload. This guide does not perform live inference. Repeat verification after changes to the VM, network policy or Pi configuration.

## Local probe tests

From the repository root, run `python3 -m unittest discover -s scripts -p 'test_vm_probe.py'`. The tests use loopback and controlled fake processes, not external network access. They do not test a VM, a real firewall, a real Pi executable, the extension runtime or credentials. These probes sample selected paths and TCP endpoints only. Passing observations cannot prove isolation, prevent exfiltration or establish complete network coverage.
