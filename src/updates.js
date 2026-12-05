export function extensionFolder(moduleUrl) {
  try {
    const match = new URL(moduleUrl).pathname.match(/\/scripts\/extensions\/third-party\/([^/]+)\/(?:src\/)?[^/]+\.js$/);
    const folder = match && decodeURIComponent(match[1]);
    return folder && folder !== '.' && folder !== '..' && !/[\/\\\x00-\x1f]/.test(folder) ? folder : null;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    run: promise(controller.signal).finally(() => clearTimeout(timer)),
  };
}

export async function checkAndUpdateExtension({ moduleUrl, getContext, onStatus = () => {} }) {
  const ctx = getContext?.();
  const folder = extensionFolder(moduleUrl);
  if (!folder || typeof ctx?.getRequestHeaders !== 'function') {
    const message = '当前环境不支持内置更新，请在酒馆扩展管理中更新。';
    onStatus(message);
    return { updated: false, message };
  }

  onStatus('正在检查更新…');
  const { run } = withTimeout(async signal => {
    const discovered = await fetch('/api/extensions/discover', { credentials: 'same-origin', signal });
    if (!discovered.ok) throw new Error(`无法读取扩展信息（${discovered.status}）`);
    const entries = await discovered.json();
    const entry = Array.isArray(entries) && entries.find(
      item => (item.name === `third-party/${folder}` || item.name === folder) && ['local', 'global'].includes(item.type),
    );
    if (!entry) throw new Error('未找到插件安装目录，请在扩展管理中更新。');

    const payload = JSON.stringify({ extensionName: folder, global: entry.type === 'global' });
    const headers = { ...ctx.getRequestHeaders(), 'Content-Type': 'application/json' };

    const versionRes = await fetch('/api/extensions/version', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: payload,
      signal,
    });
    if (!versionRes.ok) throw new Error(`检查更新失败（${versionRes.status}）`);
    const version = await versionRes.json();
    if (typeof version.isUpToDate !== 'boolean' || !version.currentCommitHash) {
      throw new Error('安装目录不是可更新的 Git 仓库，请在扩展管理中更新。');
    }

    if (version.isUpToDate) {
      const message = '当前已是最新版本。';
      onStatus(message);
      globalThis.toastr?.info?.(message, 'Blue Room');
      return { updated: false, message };
    }

    onStatus('发现新版本，正在拉取更新…');
    const updateRes = await fetch('/api/extensions/update', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: payload,
      signal,
    });
    if (!updateRes.ok) throw new Error(`更新失败（${updateRes.status}）`);
    const updated = await updateRes.json();
    if (typeof updated.isUpToDate !== 'boolean') {
      throw new Error('酒馆未返回更新结果，请在扩展管理中确认。');
    }
    if (!updated.isUpToDate && typeof updated.shortCommitHash === 'string' &&
        version.currentCommitHash.startsWith(updated.shortCommitHash)) {
      throw new Error('酒馆尚未拉取新版本，请在扩展管理中重试。');
    }

    const message = '已更新到最新版，正在刷新酒馆…';
    onStatus(message);
    globalThis.toastr?.success?.(message, 'Blue Room');
    setTimeout(() => globalThis.location?.reload(), 1000);
    return { updated: true, message };
  });

  try {
    return await run;
  } catch (error) {
    const message = error?.name === 'AbortError' ? '检查更新超时，请稍后再试。' : (error?.message || '检查更新失败。');
    onStatus(message);
    globalThis.toastr?.error?.(message, 'Blue Room');
    return { updated: false, message };
  }
}
