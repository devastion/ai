# Pi-Bolt release design (proposal; not approved for publication)

The repo-local build produces a runtime, not a verified release artifact. There is no release CLI or approved artifact-preparation tool. Keep both `package.json` and `agent/package.json` private. This proposal does not authorize tagging, pushing, npm publishing or GitHub release creation.

`transpile --publish` only generates a runtime configuration tree on disk. Its exclusions do not establish release provenance or replace a file-by-file review.

## Proposed artifacts

- A small npm dispatcher package and one optional dependency per supported OS/architecture, each
  with an explicit `os` and `cpu` restriction. The dispatcher must select only an exact match and
  give an actionable error when no supported package is installed. Names, entry points, versioning
  and package location are unresolved; do not remove `private` until ownership, metadata, license
  and the `files` allowlist are agreed.
- A GitHub archive per validated native platform containing the executable runtime, required
  runtime assets, generated configuration and third-party notices. Include executable modes and
  an explicit launcher/configuration layout; do not include a mutable profile, credentials, test
  fixtures, dependency caches or build workspace. The actual required runtime files, license
  notices and their provenance must be audited before deciding the final allowlist.
- A `SHA256SUMS` file covering each final archive and npm tarball by filename. Checksums detect
  accidental changes but are not proof of provenance; distribute verification information through
  an independently trusted channel. Record source and runtime digests, build inputs, version,
  platform and validation results in a release manifest.

[Shared build metadata](scripts/pi-bolt-release.json) pins the upstream release, source revision and runtime hash. Darwin ARM64 is the only platform with a pinned runtime. Do not advertise Linux support until its pinned inputs, native build and installed artifacts pass validation on Linux. A Nix flake system entry alone does not establish runtime support.

## Gates before preparing artifacts

1. Establish trusted provenance and complete file-by-file manifest and secret review for runtime
   and generated config; reconcile every shipped file against approved inputs. Account for
   executable modes, symlinks and third-party licenses. A filename denylist alone cannot prove
   that contents contain no secrets.
2. Build and test with isolated, credential-free inputs. Verify built-in extension names and startup after relocation without relying on an installed Pi or its profile. Confirm config refresh on relaunch and changed extension behavior after rebuilding, without a system switch. The proposed `pi:local` launcher is not implemented. Direct executable startup does not provide profile isolation. Remove the dangling package script until the launcher is implemented and verified.
3. A future preparation tool must fail closed until it verifies runtime provenance and the complete release manifest. Stage only in a new local directory with an explicit allowlist. Reject unexpected inputs and unsafe links. Preserve the last verified build on failure. Inspect archive contents and checksums before considering any distribution.
4. Verify the final npm tarball layout and test installed packages and extracted GitHub archives outside the checkout. Test every claimed platform with no inherited model credentials. Check executable modes, assets, notices, supported startup and unsupported-platform errors.

## Version and recovery policy

Choose a project release version and record the upstream Pi-Bolt version independently; define
compatibility and synchronized npm package versions before the first release. Preserve the
verified build and reviewed artifacts until replacement artifacts pass the same checks. If local
preparation fails, discard only its isolated staging output, investigate the failure, and retry
from verified inputs. If an eventual published release is defective, follow an explicitly approved
incident and rollback plan; this proposal does not authorize deleting or replacing published
artifacts.

Publication commands, registry ownership, signing/attestation, GitHub release permissions and
package names require separate review and approval. Existing dependencies such as `execa` are
suitable for local subprocess boundaries; no new release dependency is selected without a concrete
need and review.
