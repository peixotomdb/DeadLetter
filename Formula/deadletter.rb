# Homebrew formula for deadletter.
#
# Lives in this repo for reference. The published tap repo should mirror it:
#   brew tap peixotomdb/deadletter
#   brew install deadletter
#
# On each release, bump `version`, `url`, and the SHA256s. The GitHub Actions
# release workflow publishes the matching tarballs and checksums.txt.
class Deadletter < Formula
  desc "Local-first message observability — SMTP, Kafka, Redis, webhooks in one binary"
  homepage "https://github.com/peixotomdb/deadletter"
  version "1.2.0"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/peixotomdb/deadletter/releases/download/v#{version}/deadletter_#{version}_darwin_arm64.tar.gz"
      sha256 "REPLACE_WITH_DARWIN_ARM64_SHA256"
    end
    on_intel do
      url "https://github.com/peixotomdb/deadletter/releases/download/v#{version}/deadletter_#{version}_darwin_amd64.tar.gz"
      sha256 "REPLACE_WITH_DARWIN_AMD64_SHA256"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/peixotomdb/deadletter/releases/download/v#{version}/deadletter_#{version}_linux_arm64.tar.gz"
      sha256 "REPLACE_WITH_LINUX_ARM64_SHA256"
    end
    on_intel do
      url "https://github.com/peixotomdb/deadletter/releases/download/v#{version}/deadletter_#{version}_linux_amd64.tar.gz"
      sha256 "REPLACE_WITH_LINUX_AMD64_SHA256"
    end
  end

  def install
    bin.install "deadletter"
    bin.install "deadletterctl" if File.exist?("deadletterctl")
  end

  service do
    run [opt_bin/"deadletter", "up", "--smtp", ":1025", "--http", ":8025"]
    keep_alive true
    working_dir var/"deadletter"
    log_path var/"log/deadletter.log"
    error_log_path var/"log/deadletter.err.log"
  end

  test do
    assert_match(/deadletter v?\d+\.\d+\.\d+/, shell_output("#{bin}/deadletter version"))
  end
end
