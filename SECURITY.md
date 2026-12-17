# Security

## What this plugin changes

- **Authentication plugin patch (opt-in).** Enabling the pinned login token modifies the installed
  `@deepseek-ai/dsh-host-authentication-token/lib/index.js` file so its launch-token function reads
  `$DSH_HOME/server-control.fixed-token`. The original file is backed up as
  `index.js.dsh-server-control.bak` and can be restored from the settings page. The plugin never
  patches this file on activation or while the pinned token is off.
- **Files under `$DSH_HOME`.** `web-token.env`, `server-control.fixed-token`,
  `server-control.running.json`, `server-control.last-restart.json`, `server-control.log` and
  `server-control.restart-ack.json`. Files containing the token are written with mode 0600 where the
  platform supports it. The pinned-token state is shared by every profile using the same `DSH_HOME`.
- **Process termination.** The restart action ends the current `dsh web` process (exit code, signal,
  or `systemctl restart` depending on the supervisor) so that the supervisor or detached helper
  starts it again. In-progress generations, tasks and terminals are interrupted.

## HTTP routes

All routes live under `/api/dsh-server-control/` and rely on the host's authenticated route
admission (a valid browser session is required). They accept POST only, enforce an Origin check when
an Origin header is present, and reject request bodies larger than 8 KiB. No shell is used; the
systemd unit name is taken from `/proc/self/cgroup` and passed as an argument to `systemctl`.

## Reporting a vulnerability

Please use the repository's private vulnerability reporting (GitHub Security Advisories) or open an
issue without exploit details.
