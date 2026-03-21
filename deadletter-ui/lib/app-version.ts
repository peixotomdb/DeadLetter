const FALLBACK_APP_VERSION = "v1.2.0"

export function getAppVersion(): string {
  const version = process.env.NEXT_PUBLIC_DEADLETTER_VERSION?.trim()
  if (version) {
    return version
  }
  return FALLBACK_APP_VERSION
}
