window.__ModuleLoader__.load({
  id: 'dsh-server-control',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useId, useRef, useState } = React;

    const NS = 'dsh-server-control';
    const ROUTE = 'api/dsh-server-control/';
    const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

    const zh = {
      nav: 'DSH 服务器',
      title: 'DSH 服务器',
      intro: '管理当前 DSH 服务：重启 dsh web 应用进程，以及固定登录 Token。此页面只影响当前 DSH 服务，不会重启设备或系统。',
      serverSection: '服务控制',
      serverDesc: '重启当前 dsh web 应用进程，沿用现有命令行与端口。会话记录会保留，正在进行的生成、任务与终端会中断。',
      version: '版本',
      address: '监听地址',
      pid: '进程 PID',
      logFile: '日志文件',
      restartVia: '重启方式',
      viaSystemd: 'systemd 服务',
      viaProcess: '独立进程（内置助手）',
      viaHelper: '独立助手',
      viaContainer: '容器（退出码 1）',
      viaProcessManager: '进程管理器（退出码）',
      viaUnsupported: '不支持的运行环境',
      unknown: '未知',
      restart: '重启 DSH 服务',
      refresh: '刷新状态',
      restartingBadge: '重启中',
      restarting: '正在重启 DSH 服务…',
      restartingHint: '等待服务恢复，恢复后页面会自动刷新。',
      systemdHint: '若长时间未恢复，请检查 systemd 单元状态；必要时在终端执行 systemctl reset-failed <unit> 后重试。',
      restartTimeout: '重启超时：服务未在预期时间内恢复。请查看日志文件：',
      restartFailed: '重启失败：',
      restartDone: 'DSH 服务已恢复。',
      reloadPage: '刷新页面',
      restartDialogTitle: '重启 DSH 服务？',
      restartDialogBody: '将重启当前 dsh web 应用进程（不是重启设备或系统）。正在进行的生成、任务与终端会中断，会话记录会保留；服务恢复后页面会自动刷新。',
      cancel: '取消',
      confirmRestart: '确认重启',
      tokenSection: '固定登录 Token',
      tokenDesc: '开启后，dsh web 登录链接里的 token 固定为下面的值，重启后仍保持不变；关闭后，下次重启恢复为每次启动随机生成的 token。',
      tokenScopeNote: '固定 Token 状态对整个 DSH_HOME 生效（同一 home 下的多个 profile 共用）。',
      fixedTokenLabel: '固定登录 Token',
      fixedTokenHint: '启用后需要重启 DSH 服务才会生效。',
      tokenLabel: '登录 Token',
      tokenPlaceholder: '43 位 base64url Token',
      show: '显示',
      hide: '隐藏',
      copy: '复制',
      copied: '已复制',
      regenerate: '重新生成',
      save: '保存',
      saving: '保存中…',
      restartNow: '立即重启',
      badgeActive: '已生效',
      badgePending: '待重启生效',
      badgeOff: '未启用',
      badgeOffPending: '已关闭，重启后恢复随机 Token',
      loginLink: '固定登录链接',
      copyLink: '复制登录链接',
      patchFailed: '固定 Token 不可用：无法修改 DSH 认证插件。',
      patchTitle: '认证插件补丁',
      patchApplied: '已应用',
      patchNotApplied: '未应用（启用固定 Token 时自动应用）',
      patchUnavailable: '不可用',
      patchRepair: '修复补丁',
      patchRepairing: '应用中…',
      patchRestore: '恢复原始认证插件',
      patchRestoring: '恢复中…',
      patchRestoreHint: '恢复后，固定 Token 将在下次重启后失效。',
      patchRepaired: '补丁已应用。',
      patchRestored: '已恢复原始认证插件。',
      lastRestart: '上次重启',
      lastRestartNone: '无',
      lastRestartOk: '成功',
      lastRestartFailed: '失败',
      errInvalidToken: 'Token 必须是 43 位字母、数字、- 或 _。',
      errPatchFailed: '固定 Token 不可用：无法修改 DSH 认证插件。',
      errPatchAnchor: '认证插件的代码结构与预期不一致（DSH 版本可能已变化）。',
      errPatchPackage: '未找到已安装的 DSH 认证插件。',
      errPatchWrite: '无法读取或写入 DSH 认证插件文件。',
      errAlreadyRestarting: '重启已在进行中。',
      errBadRequest: '请求无效。',
      errForbidden: '请求来源不被允许。',
      errWriteFailed: '写入设置失败。',
      errStatusFailed: '读取状态失败。',
      errRestartFailed: '无法启动重启助手。',
      errSystemdRestart: '无法通过 systemd 重启服务：请检查该单元的 Restart 策略或重启权限。',
      errUnsupported: '当前环境（例如 DSH Desktop）不支持从页面重启服务，请使用原来的启动方式。',
      errNotSystemd: '未检测到 systemd 单元，无法按 systemd 方式重启。',
      errPatchRestoreFailed: '恢复原始认证插件失败。',
      errNotPatched: '认证插件当前未被修改，无需恢复。',
      errNoBackup: '未找到原始认证插件的备份。',
      errHelperFailed: '重启助手未能启动，服务保持运行。',
      errUnauthorized: '需要登录。',
      errNetwork: '与 DSH 服务的连接中断。',
      runningRecordMissing: '无法确认当前进程是否已使用固定 Token（缺少运行记录）。如果重启后仍显示待生效，请检查认证插件补丁是否被 DSH 升级覆盖。',
      copyLogPath: '复制日志路径',
      loadFailed: '无法读取服务器状态：',
      retry: '重试',
      loading: '加载中…',
      saved: '已保存。',
      savedRestart: '已保存，需要重启 DSH 服务后生效。',
      saveFailed: '保存失败：',
      copyFailed: '复制失败，请手动选择文本复制。',
    };

    const en = {
      nav: 'DSH server',
      title: 'DSH server',
      intro: 'Manage the current DSH service: restart the dsh web app process and pin the login token. This page only affects the running DSH service, not the device or operating system.',
      serverSection: 'Service control',
      serverDesc: 'Restarts the current dsh web app process with its existing command line and port. Session history is kept; in-progress generations, tasks and terminals are interrupted.',
      version: 'Version',
      address: 'Address',
      pid: 'Process PID',
      logFile: 'Log file',
      restartVia: 'Restart method',
      viaSystemd: 'systemd service',
      viaProcess: 'Standalone process (built-in helper)',
      viaHelper: 'Detached helper',
      viaContainer: 'Container (exit code 1)',
      viaProcessManager: 'Process manager (exit code)',
      viaUnsupported: 'Unsupported environment',
      unknown: 'Unknown',
      restart: 'Restart DSH service',
      refresh: 'Refresh status',
      restartingBadge: 'Restarting',
      restarting: 'Restarting the DSH service…',
      restartingHint: 'Waiting for the service to come back; the page reloads automatically when it does.',
      systemdHint: 'If it does not come back, check the systemd unit; if needed run systemctl reset-failed <unit> in a terminal and try again.',
      restartTimeout: 'Restart timed out: the service did not come back in time. Check the log file:',
      restartFailed: 'Restart failed: ',
      restartDone: 'The DSH service is back.',
      reloadPage: 'Reload page',
      restartDialogTitle: 'Restart the DSH service?',
      restartDialogBody: 'This restarts the current dsh web app process (not the device or operating system). In-progress generations, tasks and terminals are interrupted and session history is kept; the page reloads automatically when the service is back.',
      cancel: 'Cancel',
      confirmRestart: 'Restart',
      tokenSection: 'Pinned login token',
      tokenDesc: 'When on, the token in the dsh web sign-in link stays fixed to the value below across restarts. When off, the next restart returns to a random token generated at each launch.',
      tokenScopeNote: 'The pinned-token state is shared across the whole DSH_HOME (all profiles in the same home).',
      fixedTokenLabel: 'Pin login token',
      fixedTokenHint: 'Takes effect after the DSH service restarts.',
      tokenLabel: 'Login token',
      tokenPlaceholder: '43-character base64url token',
      show: 'Show',
      hide: 'Hide',
      copy: 'Copy',
      copied: 'Copied',
      regenerate: 'Regenerate',
      save: 'Save',
      saving: 'Saving…',
      restartNow: 'Restart now',
      badgeActive: 'Active',
      badgePending: 'Restart to apply',
      badgeOff: 'Off',
      badgeOffPending: 'Off — restart to restore a random token',
      loginLink: 'Pinned sign-in link',
      copyLink: 'Copy sign-in link',
      patchFailed: 'Pinned token unavailable: the DSH authentication plugin could not be patched.',
      patchTitle: 'Authentication plugin patch',
      patchApplied: 'Applied',
      patchNotApplied: 'Not applied (applied automatically when the pinned token is enabled)',
      patchUnavailable: 'Unavailable',
      patchRepair: 'Repair patch',
      patchRepairing: 'Applying…',
      patchRestore: 'Restore original plugin',
      patchRestoring: 'Restoring…',
      patchRestoreHint: 'After restoring, the pinned token stops working on the next restart.',
      patchRepaired: 'Patch applied.',
      patchRestored: 'Original authentication plugin restored.',
      lastRestart: 'Last restart',
      lastRestartNone: 'None',
      lastRestartOk: 'OK',
      lastRestartFailed: 'Failed',
      errInvalidToken: 'The token must be 43 characters: letters, digits, - or _.',
      errPatchFailed: 'Pinned token unavailable: the DSH authentication plugin could not be patched.',
      errPatchAnchor: 'The authentication plugin code does not match the expected structure (the DSH version may have changed).',
      errPatchPackage: 'The installed DSH authentication plugin could not be found.',
      errPatchWrite: 'The DSH authentication plugin file could not be read or written.',
      errAlreadyRestarting: 'A restart is already in progress.',
      errBadRequest: 'The request is invalid.',
      errForbidden: 'The request origin is not allowed.',
      errWriteFailed: 'Could not write the setting.',
      errStatusFailed: 'Could not read the status.',
      errRestartFailed: 'Could not start the restart helper.',
      errSystemdRestart: 'Could not restart through systemd: check the unit\'s Restart policy or restart permissions.',
      errUnsupported: 'Restarting from the page is not supported in this environment (for example DSH Desktop); use the original launch method.',
      errNotSystemd: 'No systemd unit was detected; the systemd restart method is unavailable.',
      errPatchRestoreFailed: 'Could not restore the original authentication plugin.',
      errNotPatched: 'The authentication plugin is not patched; there is nothing to restore.',
      errNoBackup: 'The backup of the original authentication plugin was not found.',
      errHelperFailed: 'The restart helper could not start; the service is still running.',
      errUnauthorized: 'Authentication required.',
      errNetwork: 'The connection to the DSH service was interrupted.',
      runningRecordMissing: 'Cannot confirm whether this process uses the pinned token (the running record is missing). If it still says restart to apply after a restart, check whether a DSH upgrade replaced the authentication patch.',
      copyLogPath: 'Copy log path',
      loadFailed: 'Cannot read server status: ',
      retry: 'Retry',
      loading: 'Loading…',
      saved: 'Saved.',
      savedRestart: 'Saved. Restart the DSH service to apply.',
      saveFailed: 'Save failed: ',
      copyFailed: 'Copy failed; select the text and copy it manually.',
    };

    const CSS = `
.dsc-section{display:flex;flex-direction:column;gap:20px;max-width:720px;color:var(--dsw-alias-label-primary)}
.dsc-head{display:flex;flex-direction:column;gap:4px}
.dsc-title{margin:0;font-size:16px;font-weight:500;line-height:24px}
.dsc-intro{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-tertiary)}
.dsc-card{display:flex;flex-direction:column;gap:14px;padding:14px 16px;border:.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl)}
.dsc-cardHead{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dsc-cardTitle{margin:0;font-size:14px;font-weight:500;line-height:22px}
.dsc-desc{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsc-rows{display:flex;flex-direction:column;gap:6px;margin:0}
.dsc-row{display:flex;align-items:baseline;gap:12px;font-size:12px;line-height:18px}
.dsc-rowLabel{flex:none;min-width:88px;margin:0;color:var(--dsw-alias-label-tertiary)}
.dsc-rowValue{margin:0;min-width:0;color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,monospace);word-break:break-all}
.dsc-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dsc-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;cursor:pointer}
@media (hover:hover){.dsc-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.dsc-button:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dsc-button:disabled{opacity:.4;cursor:default}
.dsc-primary{border:none;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
@media (hover:hover){.dsc-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}
.dsc-danger{border:.5px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dsc-linkButton{padding:0 2px;border:none;background:none;color:var(--dsw-alias-link);font:inherit;font-size:12px;line-height:18px;text-decoration:underline;cursor:pointer}
.dsc-confirm{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:.5px solid var(--dsw-alias-state-warn-label);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-module-platform)}
.dsc-confirmTitle{margin:0;font-size:14px;font-weight:500;line-height:22px}
.dsc-progressWrap{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-module-platform)}
.dsc-progress{position:relative;height:4px;overflow:hidden;border-radius:999px;background:var(--dsw-alias-border-l2)}
.dsc-progressBar{position:absolute;top:0;bottom:0;width:35%;border-radius:999px;background:var(--dsw-alias-state-business-primary);animation:dsc-slide 1.1s ease-in-out infinite}
@keyframes dsc-slide{0%{left:-35%}100%{left:100%}}
@media (prefers-reduced-motion:reduce){.dsc-progressBar{left:0;width:100%;opacity:.6;animation:none}}
.dsc-inline{display:flex;align-items:center;gap:8px}
.dsc-label{font-size:13px;line-height:20px}
.dsc-switch{box-sizing:border-box;position:relative;display:inline-flex;align-items:center;flex:none;width:36px;height:20px;padding:2px;border:none;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer}
.dsc-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsc-switch:disabled{cursor:default;opacity:.5}
.dsc-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dsc-switchThumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb);transition:transform .12s}
.dsc-switch[aria-checked="true"] .dsc-switchThumb{background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}
@media (prefers-reduced-motion:reduce){.dsc-switchThumb{transition:none}}
.dsc-badge{flex:none;padding:1px 6px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xs);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.dsc-badgeOk{border-color:transparent;color:var(--dsw-alias-state-success-primary)}
.dsc-badgeWarn{border-color:transparent;color:var(--dsw-alias-state-warn-label)}
.dsc-field{display:flex;flex-direction:column;gap:6px}
.dsc-fieldLabel{font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsc-tokenRow{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dsc-tokenRow .dsc-button{height:32px;padding:0 10px;font-size:12px;line-height:18px}
.dsc-input{box-sizing:border-box;flex:1 1 220px;min-width:0;height:36px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;font-family:var(--ds-font-family-code,ui-monospace,monospace)}
.dsc-input:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-1px;border-color:var(--dsw-alias-state-business-primary)}
.dsc-notice{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsc-noticeBlock{display:flex;flex-direction:column;gap:4px}
.dsc-noticeError{color:var(--dsw-alias-state-error-primary)}
.dsc-noticeOk{color:var(--dsw-alias-state-success-primary)}
.dsc-noticeInfo{color:var(--dsw-alias-label-secondary)}
.dsc-linkRow{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dsc-link{min-width:0;color:var(--dsw-alias-link);font-size:12px;line-height:18px;word-break:break-all}
.dsc-mono{font-family:var(--ds-font-family-code,ui-monospace,monospace)}
`;

    const ERROR_KEYS = {
      'invalid-token': 'errInvalidToken',
      'patch-failed': 'errPatchFailed',
      'already-restarting': 'errAlreadyRestarting',
      'method-not-allowed': 'errBadRequest',
      'origin-not-allowed': 'errForbidden',
      'bad-request': 'errBadRequest',
      'write-failed': 'errWriteFailed',
      'status-failed': 'errStatusFailed',
      'restart-failed': 'errRestartFailed',
      'restart-helper-failed': 'errHelperFailed',
      'systemd-restart-failed': 'errSystemdRestart',
      'unsupported-environment': 'errUnsupported',
      'not-systemd': 'errNotSystemd',
      'unauthorized': 'errUnauthorized',
      'not-patched': 'errNotPatched',
      'no-backup': 'errNoBackup',
      'invalid-backup': 'errPatchRestoreFailed',
      'patch-restore-failed': 'errPatchRestoreFailed',
      'auth-package-not-found': 'errPatchPackage',
      'anchor-missing': 'errPatchAnchor',
      'read-failed': 'errPatchWrite',
    };

    function errorText(t, error, fallbackKey) {
      const code = error && error.code;
      const detail = error && error.detail;
      if (code === 'patch-failed' && detail && ERROR_KEYS[detail]) {
        return t('errPatchFailed') + ' ' + t(ERROR_KEYS[detail]);
      }
      const key = ERROR_KEYS[code] || (detail && ERROR_KEYS[detail]);
      if (key) return t(key);
      return t(fallbackKey) + ' ' + String((error && error.message) || error);
    }

    function delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function bridgeUrl(endpoint) {
      try {
        return new URL(ROUTE + endpoint, document.baseURI).toString();
      } catch {
        return '/' + ROUTE + endpoint;
      }
    }

    async function callHost(endpoint, body) {
      let response;
      try {
        response = await fetch(bridgeUrl(endpoint), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        });
      } catch (error) {
        const wrapped = new Error(String((error && error.message) || error));
        wrapped.network = true;
        throw wrapped;
      }
      let data = null;
      try {
        data = await response.json();
      } catch {}
      if (!response.ok || !data || data.ok === false) {
        const error = new Error((data && (data.message || data.error)) || ('HTTP ' + response.status));
        if (data && typeof data.code === 'string') error.code = data.code;
        if (data && typeof data.detail === 'string') error.detail = data.detail;
        throw error;
      }
      return data.value;
    }

    function randomToken() {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
      } catch {
        return false;
      }
    }

    function loginLink(status) {
      const base = status.advertisedUrl || status.origin;
      const token = status.fixedToken && status.fixedToken.token;
      if (!base || !token) return '';
      try {
        const url = new URL(base);
        url.searchParams.set('token', token);
        return url.toString();
      } catch {
        return '';
      }
    }

    function maskLink(link) {
      try {
        const url = new URL(link);
        if (url.searchParams.has('token')) url.searchParams.set('token', '••••••••••••');
        return url.toString();
      } catch {
        return link;
      }
    }

    function tokenBadge(fixed, t) {
      if (!fixed.enabled) {
        return fixed.restartRequired
          ? { label: t('badgeOffPending'), className: ' dsc-badgeWarn' }
          : { label: t('badgeOff'), className: '' };
      }
      return fixed.active
        ? { label: t('badgeActive'), className: ' dsc-badgeOk' }
        : { label: t('badgePending'), className: ' dsc-badgeWarn' };
    }

    function supervisorLabel(supervisor, t) {
      if (!supervisor) return t('unknown');
      switch (supervisor.kind) {
        case 'systemd':
          return t('viaSystemd') + ' · ' + supervisor.unit + (supervisor.mode ? ' · ' + supervisor.mode : '');
        case 'helper':
          return t('viaHelper');
        case 'container':
          return t('viaContainer');
        case 'pm2':
          return 'pm2';
        case 'supervisord':
          return 'supervisord';
        case 'process-manager':
          return t('viaProcessManager') + ' · ' + supervisor.strategy;
        case 'unsupported':
          return t('viaUnsupported');
        default:
          return String(supervisor.kind || t('unknown'));
      }
    }

    function formatTime(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '';
      try {
        return new Date(value).toLocaleString();
      } catch {
        return new Date(value).toISOString();
      }
    }

    const NOTICE_CLASS = {
      error: ' dsc-noticeError',
      ok: ' dsc-noticeOk',
      info: ' dsc-noticeInfo',
    };

    function InfoRow({ label, value }) {
      return h('div', { className: 'dsc-row' },
        h('dt', { className: 'dsc-rowLabel' }, label),
        h('dd', { className: 'dsc-rowValue' }, value)
      );
    }

    function Switch({ checked, onChange, label, disabled }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        'aria-label': label,
        disabled: !!disabled,
        className: 'dsc-switch',
        onClick: () => onChange(!checked),
      }, h('span', { className: 'dsc-switchThumb' }));
    }

    function ServerIcon({ size, active }) {
      const px = Number(size) || 16;
      return h('svg', {
        width: px,
        height: px,
        viewBox: '0 0 64 64',
        'aria-hidden': true,
        style: { display: 'block', color: 'currentColor', opacity: active ? 1 : 0.8 },
      },
        h('path', {
          d: 'M45.5 22.5a17 17 0 1 0 2.6 15.8',
          fill: 'none', stroke: 'currentColor', strokeWidth: 5, strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M46.5 15.5v8.2h-8.2',
          fill: 'none', stroke: 'currentColor', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
        h('circle', {
          cx: 27.5, cy: 37, r: 5.2, fill: 'none', stroke: 'currentColor', strokeWidth: 4,
        }),
        h('path', {
          d: 'M32.7 37H44M38.6 37v4.4M43 37v3.2',
          fill: 'none', stroke: 'currentColor', strokeWidth: 4, strokeLinecap: 'round',
        })
      );
    }

    function ServerSection(props) {
      const t = props.t;
      const [status, setStatus] = useState(null);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [busy, setBusy] = useState('');
      const [draftEnabled, setDraftEnabled] = useState(false);
      const [draftToken, setDraftToken] = useState('');
      const [showToken, setShowToken] = useState(false);
      const [confirming, setConfirming] = useState(false);
      const [restarting, setRestarting] = useState(false);
      const [notice, setNotice] = useState({ kind: '', text: '', logPath: '' });
      const [copied, setCopied] = useState('');
      const alive = useRef(true);
      const statusRef = useRef(null);
      const dirtyRef = useRef(false);
      const restartBtnRef = useRef(null);
      const confirmTitleId = useId();
      const confirmDescId = useId();
      const tokenInputId = useId();

      const applyStatus = useCallback((value) => {
        setStatus(value);
        setDraftEnabled(!!value.fixedToken.enabled);
        setDraftToken(value.fixedToken.token || value.fixedToken.storedToken || '');
      }, []);

      const dirty = status
        ? (draftEnabled !== !!status.fixedToken.enabled
          || draftToken.trim() !== (status.fixedToken.storedToken || ''))
        : false;
      dirtyRef.current = dirty;
      statusRef.current = status;

      const refresh = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
          const value = await callHost('status', {});
          if (!alive.current) return;
          if (!statusRef.current || !dirtyRef.current) applyStatus(value);
          else setStatus(value);
        } catch (e) {
          if (alive.current) setError(errorText(t, e, 'loadFailed'));
        } finally {
          if (alive.current) setLoading(false);
        }
      }, [applyStatus, t]);

      useEffect(() => {
        alive.current = true;
        refresh();
        return () => { alive.current = false; };
      }, [refresh]);

      const cancelConfirm = useCallback(() => {
        setConfirming(false);
        const button = restartBtnRef.current;
        if (button && typeof button.focus === 'function') button.focus();
      }, []);

      const startRestart = useCallback(async () => {
        setConfirming(false);
        if (restarting) return;
        setRestarting(true);
        setBusy('restart');
        setNotice({ kind: '', text: '', logPath: '' });
        let networkFailure = null;
        try {
          await callHost('restart', {});
        } catch (e) {
          if (e && e.network) {
            networkFailure = e;
          } else {
            if (!alive.current) return;
            setRestarting(false);
            setBusy('');
            setNotice({ kind: 'error', text: errorText(t, e, 'restartFailed'), logPath: '' });
            return;
          }
        }
        if (!alive.current) return;
        setBusy('');
        const current = statusRef.current;
        const base = current && Number(current.pollTimeoutMs) > 0 ? Number(current.pollTimeoutMs) : 90000;
        const restartSec = current && current.supervisor && Number(current.supervisor.restartSecMs) > 0
          ? Number(current.supervisor.restartSecMs)
          : 0;
        const deadline = Date.now() + Math.max(base, restartSec + 45000);
        while (alive.current && Date.now() < deadline) {
          await delay(1000);
          try {
            await callHost('status', {});
            if (!alive.current) return;
            setRestarting(false);
            setBusy('');
            await refresh();
            if (!alive.current) return;
            setNotice({ kind: 'ok', text: t('restartDone'), logPath: '', reload: true });
            return;
          } catch {}
        }
        if (alive.current) {
          setRestarting(false);
          const log = current && current.logPath ? current.logPath : '';
          const systemd = current && current.supervisor && current.supervisor.kind === 'systemd';
          setNotice({
            kind: 'error',
            text: t('restartTimeout') + (networkFailure ? ' ' + t('errNetwork') : ''),
            logPath: log,
            hint: systemd ? t('systemdHint') : '',
          });
        }
      }, [restarting, refresh, t]);

      const save = useCallback(async () => {
        const token = draftToken.trim();
        if (token && !TOKEN_PATTERN.test(token)) {
          setNotice({ kind: 'error', text: t('errInvalidToken'), logPath: '' });
          return;
        }
        if (draftEnabled && !token) {
          setNotice({ kind: 'error', text: t('errInvalidToken'), logPath: '' });
          return;
        }
        setBusy('save');
        setNotice({ kind: '', text: '', logPath: '' });
        try {
          const value = await callHost('token', { enabled: draftEnabled, token });
          if (!alive.current) return;
          applyStatus(value);
          if (value.fixedToken.restartRequired) {
            setNotice({ kind: 'info', text: t('savedRestart'), logPath: '' });
          } else {
            setNotice({ kind: 'ok', text: t('saved'), logPath: '' });
          }
        } catch (e) {
          if (alive.current) setNotice({ kind: 'error', text: errorText(t, e, 'saveFailed'), logPath: '' });
        } finally {
          if (alive.current) setBusy('');
        }
      }, [draftEnabled, draftToken, applyStatus, t]);

      const copy = useCallback(async (kind, text) => {
        const ok = await copyText(text);
        if (!ok) {
          setNotice({ kind: 'error', text: t('copyFailed'), logPath: '' });
          return;
        }
        setCopied(kind);
        setTimeout(() => {
          if (alive.current) setCopied((current) => (current === kind ? '' : current));
        }, 1600);
      }, [t]);

      const toggleEnabled = useCallback((next) => {
        setDraftEnabled(next);
        if (next && !draftToken.trim()) setDraftToken(randomToken());
        setNotice({ kind: '', text: '', logPath: '' });
      }, [draftToken]);

      const regenerate = useCallback(() => {
        setDraftEnabled(true);
        setDraftToken(randomToken());
        setShowToken(true);
        setNotice({ kind: '', text: '', logPath: '' });
      }, []);

      const patchAction = useCallback(async (action) => {
        setBusy(action === 'restore' ? 'restore' : 'repair');
        setNotice({ kind: '', text: '', logPath: '' });
        try {
          const value = await callHost('patch', { action });
          if (!alive.current) return;
          applyStatus(value);
          setNotice({ kind: 'ok', text: t(action === 'restore' ? 'patchRestored' : 'patchRepaired'), logPath: '' });
        } catch (e) {
          if (alive.current) {
            setNotice({
              kind: 'error',
              text: errorText(t, e, action === 'restore' ? 'errPatchRestoreFailed' : 'errPatchFailed'),
              logPath: '',
            });
          }
        } finally {
          if (alive.current) setBusy('');
        }
      }, [applyStatus, t]);

      const patch = status ? status.patch : null;
      const patchAvailable = !!(patch && patch.ok);
      const patchLabel = !patch
        ? ''
        : patch.patched
          ? t('patchApplied')
          : (patch.canPatch ? t('patchNotApplied') : t('patchUnavailable'));
      const supervisor = status ? status.supervisor : null;
      const supported = !supervisor || supervisor.supported !== false;
      const badge = status ? tokenBadge(status.fixedToken, t) : { label: '', className: '' };
      const link = status && status.fixedToken.active ? loginLink(status) : '';
      const tokenInvalid = draftToken.trim().length > 0 && !TOKEN_PATTERN.test(draftToken.trim());
      const runningRecordMissing = !!(status
        && status.fixedToken.enabled
        && !status.fixedToken.active
        && status.fixedToken.runningRecordMissing);

      return h('div', { className: 'dsc-section' },
        h('style', null, CSS),
        h('div', { className: 'dsc-head' },
          h('h2', { className: 'dsc-title' }, t('title')),
          h('p', { className: 'dsc-intro' }, t('intro'))
        ),
        error
          ? h('p', { className: 'dsc-notice dsc-noticeError', role: 'alert' },
              error + ' ',
              h('button', { type: 'button', className: 'dsc-linkButton', disabled: loading, onClick: refresh },
                loading ? t('loading') : t('retry')))
          : null,
        confirming
          ? h('div', {
              className: 'dsc-confirm',
              role: 'alertdialog',
              'aria-modal': 'false',
              'aria-labelledby': confirmTitleId,
              'aria-describedby': confirmDescId,
              onKeyDown: (event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelConfirm();
                }
              },
            },
              h('h3', { id: confirmTitleId, className: 'dsc-confirmTitle' }, t('restartDialogTitle')),
              h('p', { id: confirmDescId, className: 'dsc-desc' }, t('restartDialogBody')),
              h('div', { className: 'dsc-actions' },
                h('button', {
                  type: 'button', className: 'dsc-button', autoFocus: true,
                  onClick: cancelConfirm,
                }, t('cancel')),
                h('button', {
                  type: 'button', className: 'dsc-button dsc-danger',
                  onClick: startRestart,
                }, t('confirmRestart'))))
          : null,
        restarting
          ? h('div', { className: 'dsc-progressWrap', role: 'status', 'aria-live': 'polite' },
              h('p', { className: 'dsc-desc' }, t('restarting')),
              h('div', { className: 'dsc-progress', role: 'progressbar', 'aria-label': t('restarting') },
                h('span', { className: 'dsc-progressBar' })),
              h('p', { className: 'dsc-desc' }, t('restartingHint')))
          : null,
        !status && loading ? h('p', { className: 'dsc-desc' }, t('loading')) : null,
        status
          ? h(React.Fragment, null,
              h('section', { className: 'dsc-card' },
                h('div', { className: 'dsc-cardHead' },
                  h('h3', { className: 'dsc-cardTitle' }, t('serverSection')),
                  restarting ? h('span', { className: 'dsc-badge dsc-badgeWarn' }, t('restartingBadge')) : null),
                h('p', { className: 'dsc-desc' }, t('serverDesc')),
                h('dl', { className: 'dsc-rows' },
                  h(InfoRow, { label: t('version'), value: status.version || t('unknown') }),
                  h(InfoRow, { label: t('address'), value: status.origin || t('unknown') }),
                  h(InfoRow, { label: t('pid'), value: String(status.pid) }),
                  h(InfoRow, { label: t('restartVia'), value: supervisorLabel(supervisor, t) }),
                  status.lastRestart
                    ? h(InfoRow, {
                        label: t('lastRestart'),
                        value: (status.lastRestart.ok ? t('lastRestartOk') : t('lastRestartFailed'))
                          + ' · ' + (formatTime(status.lastRestart.at) || t('unknown'))
                          + (status.lastRestart.reason ? ' · ' + status.lastRestart.reason : ''),
                      })
                    : null,
                  h(InfoRow, { label: t('logFile'), value: status.logPath || t('unknown') })),
                !supported
                  ? h('p', { className: 'dsc-notice dsc-noticeError', role: 'alert' }, t('errUnsupported'))
                  : null,
                h('div', { className: 'dsc-actions' },
                  h('button', {
                    ref: restartBtnRef,
                    type: 'button', className: 'dsc-button dsc-primary',
                    disabled: !!busy || restarting || loading || !supported,
                    onClick: () => {
                      if (!supported) return;
                      setNotice({ kind: '', text: '', logPath: '' });
                      setConfirming(true);
                    },
                  }, t('restart')),
                  h('button', {
                    type: 'button', className: 'dsc-button',
                    disabled: loading || !!busy || restarting,
                    onClick: refresh,
                  }, t('refresh')))),
              h('section', { className: 'dsc-card' },
                h('div', { className: 'dsc-cardHead' },
                  h('h3', { className: 'dsc-cardTitle' }, t('tokenSection')),
                  h('span', { className: 'dsc-badge' + badge.className }, badge.label)),
                h('p', { className: 'dsc-desc' }, t('tokenDesc')),
                h('p', { className: 'dsc-desc' }, t('tokenScopeNote')),
                h('div', { className: 'dsc-field' },
                  h('span', { className: 'dsc-fieldLabel' }, t('patchTitle')),
                  h('div', { className: 'dsc-linkRow' },
                    h('span', {
                      className: 'dsc-notice' + (patch && patch.patched
                        ? ' dsc-noticeOk'
                        : patch && patch.canPatch ? ' dsc-noticeInfo' : ' dsc-noticeError'),
                    }, patchLabel),
                    patch && !patch.patched && patch.canPatch
                      ? h('button', {
                          type: 'button', className: 'dsc-button',
                          disabled: !!busy || restarting,
                          onClick: () => patchAction('repair'),
                        }, busy === 'repair' ? t('patchRepairing') : t('patchRepair'))
                      : null,
                    patch && patch.patched && patch.canRestore
                      ? h('button', {
                          type: 'button', className: 'dsc-button',
                          disabled: !!busy || restarting,
                          onClick: () => patchAction('restore'),
                        }, busy === 'restore' ? t('patchRestoring') : t('patchRestore'))
                      : null),
                  patch && !patch.ok && patch.code
                    ? h('p', { className: 'dsc-notice dsc-noticeError', role: 'alert' },
                        errorText(t, {
                          code: 'patch-failed',
                          detail: patch.code,
                          message: patch.message,
                        }, 'errPatchFailed'))
                    : null,
                  patch && patch.patched && patch.canRestore
                    ? h('p', { className: 'dsc-desc' }, t('patchRestoreHint'))
                    : null),
                runningRecordMissing
                  ? h('p', { className: 'dsc-notice dsc-noticeInfo', role: 'status' }, t('runningRecordMissing'))
                  : null,
                h('div', { className: 'dsc-inline' },
                  h(Switch, {
                    checked: draftEnabled,
                    label: t('fixedTokenLabel'),
                    disabled: !!busy || restarting || (!patchAvailable && !draftEnabled),
                    onChange: toggleEnabled,
                  }),
                  h('span', { className: 'dsc-label' }, t('fixedTokenLabel'))),
                h('p', { className: 'dsc-desc' }, t('fixedTokenHint')),
                h('div', { className: 'dsc-field' },
                  h('label', { className: 'dsc-fieldLabel', htmlFor: tokenInputId }, t('tokenLabel')),
                  h('div', { className: 'dsc-tokenRow' },
                    h('input', {
                      id: tokenInputId,
                      className: 'dsc-input',
                      type: showToken ? 'text' : 'password',
                      value: draftToken,
                      spellCheck: false,
                      autoComplete: 'off',
                      placeholder: t('tokenPlaceholder'),
                      'aria-invalid': tokenInvalid,
                      onChange: (event) => {
                        setDraftToken(event.target.value);
                        setNotice({ kind: '', text: '', logPath: '' });
                      },
                    }),
                    h('button', {
                      type: 'button', className: 'dsc-button',
                      onClick: () => setShowToken((value) => !value),
                    }, showToken ? t('hide') : t('show')),
                    h('button', {
                      type: 'button', className: 'dsc-button',
                      disabled: !draftToken.trim(),
                      onClick: () => copy('token', draftToken.trim()),
                    }, copied === 'token' ? t('copied') : t('copy')),
                    h('button', {
                      type: 'button', className: 'dsc-button',
                      disabled: !!busy || restarting,
                      onClick: regenerate,
                    }, t('regenerate'))),
                  tokenInvalid
                    ? h('p', { className: 'dsc-notice dsc-noticeError', role: 'alert' }, t('errInvalidToken'))
                    : null),
                h('div', { className: 'dsc-actions' },
                  h('button', {
                    type: 'button', className: 'dsc-button dsc-primary',
                    disabled: !!busy || restarting || !dirty || (draftEnabled && !patchAvailable),
                    onClick: save,
                  }, busy === 'save' ? t('saving') : t('save')),
                  status.fixedToken.restartRequired
                    ? h('button', {
                        type: 'button', className: 'dsc-button',
                        disabled: !!busy || restarting,
                        onClick: () => { setNotice({ kind: '', text: '', logPath: '' }); setConfirming(true); },
                      }, t('restartNow'))
                    : null),
                link
                  ? h('div', { className: 'dsc-field' },
                      h('span', { className: 'dsc-fieldLabel' }, t('loginLink')),
                      h('div', { className: 'dsc-linkRow' },
                        h('a', {
                          className: 'dsc-link dsc-mono',
                          href: link, target: '_blank', rel: 'noreferrer',
                        }, showToken ? link : maskLink(link)),
                        h('button', {
                          type: 'button', className: 'dsc-button',
                          onClick: () => copy('link', link),
                        }, copied === 'link' ? t('copied') : t('copyLink'))))
                  : null))
          : null,
        notice.text
          ? h('div', { className: 'dsc-noticeBlock' },
              h('p', {
                className: 'dsc-notice' + (NOTICE_CLASS[notice.kind] || ''),
                role: notice.kind === 'error' ? 'alert' : 'status',
              },
                notice.text,
                notice.logPath
                  ? h('button', {
                      type: 'button', className: 'dsc-linkButton',
                      onClick: () => copy('log', notice.logPath),
                    }, copied === 'log' ? t('copied') : t('copyLogPath'))
                  : null,
                notice.reload
                  ? h('button', {
                      type: 'button', className: 'dsc-linkButton',
                      onClick: () => window.location.reload(),
                    }, t('reloadPage'))
                  : null),
              notice.hint ? h('p', { className: 'dsc-desc' }, notice.hint) : null)
          : null
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-server-control: locale');
      const t = ctx.locale.bind(NS);
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-server-control',
        order: 45,
        label: () => t('nav'),
        inject: () => ({ t }),
      }, ServerSection));
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'dsh-server-control',
      }, ServerIcon));
    }

    return { inject: ['slots', 'locale'], apply };
  },
});
