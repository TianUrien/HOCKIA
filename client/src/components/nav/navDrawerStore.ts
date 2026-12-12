import { create } from 'zustand'

/** Open state of the phone drawer (opened by the root top bar's avatar or the own Profile's menu icon). */
export const useNavDrawer = create<{ open: boolean; show: () => void; close: () => void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}))
