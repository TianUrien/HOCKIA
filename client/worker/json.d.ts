/** vercel.json is bundled into the Worker; the app's TypeScript project does not turn JSON imports on. */
declare module '*/vercel.json' {
  const config: unknown
  export default config
}
