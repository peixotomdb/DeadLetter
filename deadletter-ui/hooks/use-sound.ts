"use client"
// Plays a short notification sound on new captures when the user enabled it.

import { useCallback, useRef } from "react"

type ToneConfig = {
  frequency: number
  duration: number
  type?: OscillatorType
  gain?: number
}

export function useSound(enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null)

  const ensureContext = useCallback(async () => {
    if (typeof window === "undefined") {
      return null
    }
    if (!ctxRef.current) {
      const AudioContextCls = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextCls) {
        return null
      }
      ctxRef.current = new AudioContextCls()
    }
    if (ctxRef.current.state === "suspended") {
      try {
        await ctxRef.current.resume()
      } catch {
        // ignore resume errors on browsers that block autoplay
      }
    }
    return ctxRef.current
  }, [])

  const playTone = useCallback(
    async ({ frequency, duration, type = "sine", gain = 0.05 }: ToneConfig) => {
      if (!enabled) {
        return
      }
      const ctx = await ensureContext()
      if (!ctx) {
        return
      }
      const oscillator = ctx.createOscillator()
      const gainNode = ctx.createGain()
      oscillator.type = type
      oscillator.frequency.value = frequency
      gainNode.gain.value = gain
      oscillator.connect(gainNode)
      gainNode.connect(ctx.destination)

      const now = ctx.currentTime
      const stopTime = now + duration
      gainNode.gain.setValueAtTime(gain, now)
      gainNode.gain.exponentialRampToValueAtTime(0.001, stopTime)
      oscillator.start(now)
      oscillator.stop(stopTime)
    },
    [enabled, ensureContext],
  )

  const playTick = useCallback(() => {
    void playTone({ frequency: 880, duration: 0.08, type: "square", gain: 0.03 })
  }, [playTone])

  const playPop = useCallback(() => {
    void playTone({ frequency: 520, duration: 0.14, type: "triangle", gain: 0.04 })
  }, [playTone])

  const playThud = useCallback(() => {
    void playTone({ frequency: 180, duration: 0.2, type: "sine", gain: 0.06 })
  }, [playTone])

  return { playTick, playPop, playThud }
}
