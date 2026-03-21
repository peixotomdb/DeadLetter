"use client"

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react"

type SoundContextType = {
  soundEnabled: boolean
  setSoundEnabled: (value: boolean | ((prev: boolean) => boolean)) => void
}

const SoundContext = createContext<SoundContextType>({
  soundEnabled: false,
  setSoundEnabled: () => {},
})

export function SoundProvider({ children }: { children: ReactNode }) {
  const [soundEnabled, setSoundEnabled] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    const stored = window.localStorage.getItem("deadletter:sounds")
    if (stored) setSoundEnabled(stored === "on")
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    window.localStorage.setItem("deadletter:sounds", soundEnabled ? "on" : "off")
  }, [soundEnabled])

  return (
    <SoundContext.Provider value={{ soundEnabled, setSoundEnabled }}>
      {children}
    </SoundContext.Provider>
  )
}

export function useSoundSetting() {
  return useContext(SoundContext)
}
