/**
 * The message field's own frame, shared by the composer and its loading shape
 * so the field never moves when a chat finishes loading. It clears the home
 * bar itself: whoever frames it must not add the bottom safe area again.
 */
export const COMPOSER_FRAME =
  'relative flex-shrink-0 border-t border-line bg-white px-4 pt-2 pb-[calc(0.5rem+max(0px,calc(env(safe-area-inset-bottom)_-_var(--chat-keyboard-inset,0px))))] md:px-5'
