// Version label shown in the header. Injected at build time through
// NEXT_PUBLIC_DEADLETTER_VERSION (see Dockerfile and Makefile).
const FALLBACK_APP_VERSION = "dev"

export function getAppVersion(): string {
  const version = process.env.NEXT_PUBLIC_DEADLETTER_VERSION?.trim()
  if (version) {
    return version
  }
  return FALLBACK_APP_VERSION
}
