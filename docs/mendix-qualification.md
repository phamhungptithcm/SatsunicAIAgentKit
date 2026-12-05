# Mendix qualification

The harness creates a clean Mendix 11.13 app with the official model tooling.
It needs no user application, cloud account, production database, or model API key.
The tested scope is Linux x64 file-based editing. Studio Pro GUI reopening and
native MCP editing are separate acceptance checks.

## What the harness proves

1. A newly created app passes the matching official validator.
2. A valid model contains an intentionally incorrect calculation: quantity plus
   price. Two runtime assertions fail with actual values of 13 and 10.
3. The installed kit rejects an unbound session. A real task and session authorize
   a preview on a copy, a semantic diff, and official candidate validation.
4. The one-use trusted receipt applies the exact candidate. Replaying it fails.
   The supplied baseline fixture remains unchanged.
5. The same runtime assertions pass with the corrected multiplication: 30 and 0.
6. The official CLI reloads and validates the changed model after the regression.
   This is CLI evidence, not a claim that Studio Pro reopened it.

The harness grants a process-local test qualification for its disposable copy.
It never adds a target to the shipped compatibility manifest. An executable,
format, architecture or OS change cannot inherit another target's qualification.

## Repeat the Linux journey

These are maintainer qualification commands, not commands kit users need for
normal work. Run from an implementation checkout on a machine with Docker:

```sh
docker build --platform linux/amd64 -f scripts/reference/mendix-qualification.Dockerfile -t aak-mendix-qualification .
docker run --rm --platform linux/amd64 --memory 6g --cpus 3 \
  --mount type=bind,src="$(pwd)/qualification-results",dst=/results \
  aak-mendix-qualification
```

Create the empty `qualification-results` directory before the second command.
The container publishes no ports. Its app and scratch database are disposable;
only reports and logs are written to the selected results directory. The first
run downloads a matching MxBuild distribution and can take several minutes.
Docker is not required merely to install the integration or inspect a user app.

The recipe pins the Node base image, mxcli artifacts and JDK archive checksum.
It includes ICU, SSL, fontconfig, FreeType, Git and process inspection support.
The JDK and graphics libraries were necessary for a real runtime build; a model
consistency check alone did not reveal those dependencies. The standalone harness
was executed in the isolated container used for development. The Dockerfile is a
repeatability recipe; a separate clean image build has not yet been recorded.

For an already prepared Linux environment, the same journey is
`scripts/reference/mendix-qualification.mjs`. `mendix-write.mjs` is the narrower
write-only harness for a supplied disposable fixture. Both retain explicit
failure status and never treat a build error or missing test as a reproduced bug.

## Acceptance boundary

A Linux microflow regression does not qualify every Mendix construct or platform.
The production write manifest remains empty until the remaining acceptance work
is complete. Native Studio Pro endpoint discovery, exact project binding and live
editing are not implemented. Windows and native macOS write runs, Studio Pro
reopening, broader model changes, and managed runtime dependency provisioning in
the product installer remain open. No Studio Pro or Windows test host is currently
available, and the user confirmed they do not have one to provide.

See [implementation status](mendix-implementation-status.md) and the
[scenario matrix](mendix-integration-scenarios.md) for the distinction between
executed component tests, real model evidence and unexecuted acceptance work.
