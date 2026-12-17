import { useLayoutEffect } from 'react'
import NativeLaunchSplash from '@/components/NativeLaunchSplash'
import { PageSpinner } from '@/components/ui/PageSpinner'
import { tCommon } from '@/i18n/ns/common'
import { IS_NATIVE } from '@/lib/isNative'
import { useNavChrome } from '@/lib/navChrome'

// Loading fallback for lazy routes. On NATIVE this is the launch-splash
// continuation (violet + white mark): during a cold launch the welcome's
// redirect to Home suspends on its chunk, and a gray
// spinner there would break the one-uninterrupted-splash sequence
// (2026-08-17 launch-flicker fix). Chunks are local files in the app bundle,
// so mid-session this paints for a frame at most. Web keeps the spinner.
export const PageLoader = () => {
  // The tab bar waits for the first page, so it arrives with the header.
  useLayoutEffect(() => {
    useNavChrome.getState().setPageLoading(1)
    return () => useNavChrome.getState().setPageLoading(-1)
  }, [])
  if (IS_NATIVE) return <NativeLaunchSplash />
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="flex flex-col items-center gap-4">
        <PageSpinner />
        <p className="text-gray-600 text-sm">{tCommon('skeletons.page')}</p>
      </div>
    </div>
  )
}
