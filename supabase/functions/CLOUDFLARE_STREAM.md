# Cloudflare Stream — staging/prod isolation

## The video pipeline
Native player videos (`player_videos`, Cloudflare Stream) use three edge functions:

| Function | Secret(s) | verify_jwt |
|---|---|---|
| `video-create-upload` | `CF_ACCOUNT_ID`, `CF_STREAM_API_TOKEN` | false (verifies JWT in-handler; player-only) |
| `video-webhook` | `CF_STREAM_WEBHOOK_SECRET` | false (called by Cloudflare, verifies HMAC signature) |
| `video-playback-token` | `CF_ACCOUNT_ID`, `CF_STREAM_API_TOKEN` | false (optional auth; anon allowed for public) |

Flow: create-upload mints a Cloudflare tus upload + inserts `player_videos` at `pending_upload` (tagging the Cloudflare asset with `meta.hockiaVideoId = <row id>`) → client uploads the bytes straight to Cloudflare → Cloudflare transcodes → **the account's ONE webhook URL** fires → `video-webhook` flips the row to `ready` (+ `playback_id`, `thumbnail_url`, `duration`). Playback URLs/posters are minted per-view by `video-playback-token` against `requireSignedURLs` assets — no URL is ever stored.

## Storage is prepaid and shared (2026-12-28)
Source: Cloudflare's Stream pricing page, read 2026-12-28, and SUPABASE-EDGE-FUNCTIONS-Q.
- An upload link sets `maxDurationSeconds` aside until the upload completes or the link expires. When the storage is full, Cloudflare refuses **every** new upload and `video-create-upload` answers 502.
- `_shared/stream-upload-plan.ts` decides what each upload holds: the video's length when the app sends `durationSeconds`, otherwise an estimate from the file's size (the installed apps), never above the kind's limit. The link lasts two hours, longer for a large file, six at most.
- A video whose file never arrives is hidden after eight hours (the longest link, and two to prepare it) and removed at night two days after it was started: `storage-cleanup`, `uploads: { due, removed, arrived, failed }`, `_shared/unfinished-uploads.ts`. Cloudflare is asked first, and `arrived` ones stay (their notice was lost and their owner cannot see them: repair them the same day). `{"only":"uploads"}` runs just this. The counts are kept in `unfinished_uploads`, per day and kind. Migration 20270110100000 goes before the function.
- Sentry now says why Cloudflare refused: "Cloudflare refused a new video: <status> <code> <message>".
- Look at the minutes used and bought: Cloudflare dashboard, Images & Stream, Hosted videos. More is bought there, by the founder.
- Staging uploads use the same storage (below).

## ⚠ KNOWN ISSUE (found 2026-07-09): staging shares PROD's Cloudflare account

Staging (`ivjkdaylalhsteyyclvl`) and prod (`xtertgftujnebubxgqit`) have **byte-identical** `CF_ACCOUNT_ID`, `CF_STREAM_API_TOKEN`, and `CF_STREAM_WEBHOOK_SECRET` — i.e. **staging is pointed at prod's Cloudflare Stream account**.

Cloudflare Stream allows **one webhook URL per account**, and it points at **prod's** `video-webhook` (prod is live). Consequences of a **staging** upload:

1. It creates a Cloudflare asset **in prod's account** (consumes prod Stream storage/delivery minutes + clutter).
2. Its transcode-`ready` webhook fires to **prod's** `video-webhook`, which looks up the row by `meta.hockiaVideoId` in the **prod** DB → not found → 0 rows updated.
3. The **staging** `player_videos` row stays `pending_upload` forever → never `ready` → no `video_added` Home/Pulse card → no playback.

So staging video uploads are **orphaned** *and* **bill into prod**. This is why staging shows zero videos and video playback is untestable there. The `video_added` render/playback code itself is correct (same `NativeVideoPlayer` proven on prod).

### Tier 1 — QA workaround (no infra change)
Do one native upload on staging (as a **public** video), then manually simulate the webhook on the staging row:
`UPDATE player_videos SET status='ready', playback_id=cf_uid WHERE id=<row>;`
The `video_added` trigger fires → card generates → `video-playback-token` mints a signed token for the real `cf_uid` (which exists in the shared account) → the card plays. Proves the chain without fixing the webhook.

### Tier 2 — Proper fix (separate staging Cloudflare account)
Give staging its **own** Cloudflare Stream account/token/webhook, then set staging's three CF secrets to that account:
```
supabase secrets set CF_ACCOUNT_ID=<staging> CF_STREAM_API_TOKEN=<staging> \
  CF_STREAM_WEBHOOK_SECRET=<staging> --project-ref ivjkdaylalhsteyyclvl
```
Point the new account's Stream webhook at `https://ivjkdaylalhsteyyclvl.supabase.co/functions/v1/video-webhook`.

**Never repoint the PROD Cloudflare webhook to staging** — it would orphan live prod uploads.

## How the app sends a video (2026-12-28)

`client/src/lib/resumableUpload.ts` is the one piece for profile, gallery and Home videos.

- Pieces of 5 MiB (10 MiB above 250 MiB): Cloudflare wants at least 5 MiB and a multiple of 256 KiB.
- It pauses when the app is hidden and goes on when it is back. After a lost connection it asks
  Cloudflare what arrived and continues from there: on a tap, when the phone is online again, or when
  the app is opened again with a connection.
- The link lasts two hours, or longer for a large file (`_shared/stream-upload-plan.ts`: six hours at most).
- After "Done" the phone's media list shows the video as processing until it is ready (`ManageMediaScreen`).
- When the link ends Cloudflare refuses the next piece (400, code 10017) and forgets what had arrived. The app
  asks for a new link once (profile videos), says it had to start again, and removes the unfinished row.
- `VideoUploadSheet` asks before it stops. An overlay that answers Back or Escape with a question calls
  `noteBackAnswered()` (`lib/nativeBack.ts`); without it Android's Back would leave the screen.
- Steps are counted in `events` as `profile_video_upload` (`started`, `left`, `cut`, `resumed`, `restarted`,
  `stopped`, `finished`, `failed`), only with the member's consent, never with titles or file names. `started` and `finished` carry the size in MB.
- A local build must run on port 5173 or 3000 to upload: `_shared/cors.ts` accepts no other local port.
