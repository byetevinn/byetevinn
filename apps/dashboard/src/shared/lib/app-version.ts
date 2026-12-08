declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_SHA__: string | undefined;

/** Returns the canonical dashboard software version injected from root `package.json`. */
export function getAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim() !== ''
    ? __APP_VERSION__
    : '0.0.0';
}

/** Returns the short commit SHA injected at build time, if available. */
export function getAppBuildSha(): string {
  return typeof __APP_BUILD_SHA__ === 'string' ? __APP_BUILD_SHA__ : '';
}

/** Formats software version and optional short build SHA for discreet footer/methodology display. */
export function formatAppVersion(version = getAppVersion(), sha = getAppBuildSha()): string {
  return sha ? `v${version} · ${sha}` : `v${version}`;
}
