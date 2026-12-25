import { createClient } from '@supabase/supabase-js'; import fs from 'node:fs'
const [step, dir] = process.argv.slice(2)
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n').filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
if (!env.VITE_SUPABASE_URL.includes('ivjkdaylalhsteyyclvl')) throw new Error('not staging')
const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const f = `${dir}/state.json`, st = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {}
const save = () => fs.writeFileSync(f, JSON.stringify(st), { mode: 0o600 })
const captchaToken = 'XXXX.DUMMY.TOKEN.XXXX'
if (step === 'signup') { st.email = `${process.argv[4]}`; st.pw = crypto.randomUUID() + 'Aa1'; const r = await sb.auth.signUp({ email: st.email, password: st.pw, options: { captchaToken } }); st.id = r.data.user?.id; save(); console.log('signup', r.error?.code ?? 'ok', st.id) }
if (step === 'signin') { const r = await sb.auth.signInWithPassword({ email: st.email, password: st.pw, options: { captchaToken } }); st.session = r.data.session; save(); console.log('signin', r.error?.code ?? 'ok') }
if (step === 'send') { const s = await sb.auth.setSession(st.session); if (s.error) throw s.error; st.session = s.data.session; save()
  const r = await sb.auth.updateUser({ email: `${process.argv[4]}`, data: { ui_language: process.argv[5] } }); console.log('send', process.argv[4], r.error ? `${r.error.status} ${r.error.code}` : 'sent', 'waiting:', r.data?.user?.new_email ?? '-') }
if (step === 'verify') { const r = await sb.auth.verifyOtp({ type: 'email_change', token_hash: process.argv[4] }); console.log('verify', r.error ? `REFUSED ${r.error.code}` : `ACCEPTED ${r.data.user?.email}`) }
