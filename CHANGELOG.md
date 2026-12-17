# Changelog

## 1.0.0

- Settings page "DSH 服务器" (Settings → DSH server) with a restart action and a pinned login token toggle.
- Restart strategies: systemd (unit detection from `/proc/self/cgroup`, policy-aware exit or `systemctl restart`), container PID 1 (exit 1), pm2/supervisord (exit 0), and a detached helper.
- Detached helper acknowledges readiness before the old process exits, waits for the port to be released, retries when the replacement exits during startup, verifies the listener, and writes a result file. It does not capture the replacement's stdout/stderr.
- `--port 0` is rewritten to the current listening port; `process.execArgv` is preserved; shell wrapper entries are executed directly.
- Pinned token is opt-in: the installed authentication plugin is patched only when the user enables the token, with a versioned marker, a backup of the original file, and a restore action. The token state is shared across the whole `DSH_HOME`.
- Host errors use stable codes with English messages; the client localizes them (zh/en).
- Config options for strategy, timeouts, log size, and systemd detection cache.
- Tests (node --test) and GitHub Actions CI across Linux, macOS and Windows.
