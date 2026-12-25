# Security policy

## Scope

deadletter is a local development tool. It binds to localhost by default, has no authentication and
is not designed to be exposed to untrusted networks. Reports that amount to "an attacker on the same
network can read captured messages" are expected behaviour and documented in the README.

Reports we do want to hear about:

- Anything that lets a captured message (email, webhook, Kafka record) execute code or escape the
  sandboxed HTML preview in the UI.
- Path traversal or arbitrary file writes through the storage layer, `--data-dir` or `--ui-dir`.
- Replay or forward features sending data somewhere other than the configured target.
- Problems in the self-updater (checksum bypass, downgrade, unverified downloads).
- Supply-chain issues in the release pipeline, Docker image or install script.

## Reporting

Email **luis.peixoto@ceiia.com** with a description, steps to reproduce and the version
(`deadletter version`). Please do not file a public GitHub issue for security problems.

You will get an acknowledgement within a few days. Fixes ship as a normal release; credit is given
in the release notes unless you prefer otherwise.

## Supported versions

Only the latest release receives fixes. Upgrade with `deadletter update` or `brew upgrade deadletter`.
