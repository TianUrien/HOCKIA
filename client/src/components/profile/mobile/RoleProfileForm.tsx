import { useEffect, useRef, useState, type Dispatch, type FormEvent, type MouseEvent, type ReactNode, type SetStateAction } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { CountrySelect, DateOfBirthPicker, LocationAutocomplete, MultiCategorySelector } from '@/components'
import CountryMultiSelect from '@/components/CountryMultiSelect'
import SocialLinksInput from '@/components/SocialLinksInput'
import WorldClubSearch from '@/components/WorldClubSearch'
import type { LocationSelection } from '@/components/LocationAutocomplete'
import { ConfirmSheet } from '@/components/ui/ConfirmSheet'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { SwitchCardRow } from '@/components/ui/SwitchCardRow'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { chipTone } from '@/components/ui/chipClasses'
import { fieldArea, fieldErrorRing, fieldErrorText, fieldInput, fieldLabel, fieldLabelRow, fieldOptionalTag, fieldReadOnly, fieldSelect } from '@/components/ui/fieldClasses'
import { DateInput } from '@/components/ui/DateInput'
import { useHideTabBar } from '@/lib/navChrome'
import { getImageUrl } from '@/lib/imageUrl'
import { prefersReducedMotion } from '@/lib/spring'
import { cn } from '@/lib/utils'
import type { Profile } from '@/lib/supabase'
import { COACH_SPECIALIZATIONS, tidyOtherSpecializations, type CoachSpecialization } from '@/lib/coachSpecializations'
import { OtherSpecializationsField } from '@/components/profile/OtherSpecializationsField'
import { UMPIRE_LEVEL_SUGGESTIONS } from '@/lib/umpireLevels'
import { FEDERATION_SUGGESTIONS } from '@/lib/umpireFederations'
import { LANGUAGE_SUGGESTIONS } from '@/lib/languages'
import {
  AVAILABILITY_DURATION_OPTIONS,
  BIO_MAX_LENGTH,
  COACH_CURRENT_ROLE_MAX,
  FULL_NAME_MAX_LENGTH,
  LEVEL_TARGET_OPTIONS,
  OPPORTUNITY_PREF_OPTIONS,
  RELOCATION_OPTIONS,
  type FormError,
  type FormField,
  type ProfileFormData,
} from '@/lib/profileEditForm'
import { useProfileEditT } from '@/i18n/ns/profileEdit'
import { intlLocale, isEnglish } from '@/i18n/format'

/**
 * Edit profile for a coach or an umpire on the phone (UX spec 2026-12-16): the
 * full form as a pushed screen, in the field style of the player's Edit
 * profile. Only the look lives here: the data, the rules and the save are
 * EditProfileModal's, the same ones the desktop dialog uses.
 */
interface RoleProfileFormProps {
  role: 'coach' | 'umpire'
  profile: Profile
  form: ProfileFormData
  setForm: Dispatch<SetStateAction<ProfileFormData>>
  hasCurrentRole: boolean
  /** The database has the other-specializations column (see EditProfileModal). */
  hasOtherSpecializations: boolean
  error: FormError | null
  photoError: string
  uploading: boolean
  saving: boolean
  onPickPhoto: () => void
  fileInput: ReactNode
  location: { onChange: (value: string) => void; onSelect: (location: LocationSelection) => void; onClear: () => void }
  onNationality: (countryId: number | null) => void
  onSave: (event: FormEvent | MouseEvent) => void
  onBack: () => void
  askDiscard: boolean
  onKeepEditing: () => void
  onDiscard: () => void
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-2">
      <h2 className="text-caption font-semibold uppercase tracking-[0.06em] text-ink-2">{label}</h2>
      <div className="mt-3 flex flex-col gap-5">{children}</div>
    </section>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-caption text-ink-3">{children}</p>
}

/** One answer out of a few; tapping it again clears it. */
function ChoiceChips<T extends string>({ label, labelId, options, value, onChange, clearable = true }: {
  label: string
  labelId: string
  options: Array<{ value: T; label: string }>
  value: string
  onChange: (next: T | '') => void
  clearable?: boolean
}) {
  return (
    <div>
      <p id={labelId} className={fieldLabel}>{label}</p>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(clearable && value === o.value ? '' : o.value)}
            className={cn('min-h-[44px] rounded-full px-4 py-2 text-[14px] font-medium', chipTone(value === o.value))}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function RoleProfileForm({
  role, profile, form, setForm, hasCurrentRole, hasOtherSpecializations, error, photoError, uploading, saving, onPickPhoto, fileInput,
  location, onNationality, onSave, onBack, askDiscard, onKeepEditing, onDiscard,
}: RoleProfileFormProps) {
  const t = useProfileEditT()
  useHideTabBar(true)
  const topBar = useRef<HTMLDivElement>(null)
  const bottomBar = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const set = (patch: Partial<ProfileFormData>) => setForm((prev) => ({ ...prev, ...patch }))
  const errorOf = (field: FormField) => (error?.field === field ? error.message : undefined)
  // Open when it already holds an answer, so nothing saved is out of sight.
  const [showCountries, setShowCountries] = useState(form.relocation_countries_open.length + form.relocation_countries_excluded.length > 0)

  // A save that can't go through takes the member to what stops it.
  useEffect(() => {
    if (!error) return
    const el = body.current?.querySelector(`[data-field="${error.field}"]`)
    if (!el) return
    const top = el.getBoundingClientRect().top - (topBar.current?.getBoundingClientRect().bottom ?? 0) - 16
    window.scrollBy({ top, behavior: prefersReducedMotion() ? 'instant' : 'smooth' })
  }, [error])

  // Moving from field to field with the keyboard already up: the screen's own
  // bars must not cover the one in use.
  const revealTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(revealTimer.current), [])
  const reveal = (el: HTMLElement) => {
    window.clearTimeout(revealTimer.current)
    revealTimer.current = window.setTimeout(() => {
      if (document.activeElement !== el) return
      const r = el.getBoundingClientRect()
      const top = (topBar.current?.getBoundingClientRect().bottom ?? 0) + 12
      const view = window.visualViewport
      const bottom = Math.min(bottomBar.current?.getBoundingClientRect().top ?? Infinity, view ? view.offsetTop + view.height : Infinity) - 12
      const behavior = prefersReducedMotion() ? 'instant' : 'smooth'
      if (r.bottom > bottom) window.scrollBy({ top: Math.min(r.bottom - bottom, r.top - top), behavior })
      else if (r.top < top) window.scrollBy({ top: r.top - top, behavior })
    }, 350)
  }

  const addLanguage = () => {
    const value = form.pending_language.trim()
    if (!value) return
    set({ languages: form.languages.includes(value) ? form.languages : [...form.languages, value], pending_language: '' })
  }

  const message = (field: FormField) => (errorOf(field) ? <p id={`edit-${field}-error`} role="alert" className={fieldErrorText}>{errorOf(field)}</p> : null)
  const invalid = (field: FormField) => (errorOf(field) ? { 'aria-invalid': true, 'aria-describedby': `edit-${field}-error` } : {})
  const optionalLabel = (htmlFor: string, label: string) => (
    <label htmlFor={htmlFor} className={fieldLabelRow}>{label}<span className={fieldOptionalTag}>{t('roleForm.optional')}</span></label>
  )

  const name = form.full_name.trim()
  const lockedDob = profile.date_of_birth
    ? new Date(`${profile.date_of_birth}T00:00:00`).toLocaleDateString(isEnglish() ? undefined : intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
    : null

  return (
    <div className="min-h-screen bg-white pb-[calc(env(safe-area-inset-bottom)+7rem)]" data-testid="role-profile-form">
      <div ref={topBar} data-form-bar className="sticky top-0 z-20 bg-white pt-[env(safe-area-inset-top)]">
        <DetailNavBar title={t('mobileEdit.screen.title')} onBack={onBack} alwaysVisible />
      </div>

      <div ref={body} className="px-5" onFocusCapture={(e) => { if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select')) reveal(e.target) }}>
        <Group label={t('roleForm.groups.identity')}>
          <div>
            <div className="flex items-center gap-4">
              <EntityAvatar src={form.avatar_url ? getImageUrl(form.avatar_url, 'avatar-lg') ?? form.avatar_url : null} name={name} role={role} size={72} />
              <div className="min-w-0">
                <p className="text-row font-semibold text-ink-1">{t('mobileEdit.screen.photo')}</p>
                <button type="button" onClick={onPickPhoto} disabled={uploading} className="-my-1 flex min-h-[44px] items-center text-left text-row font-semibold text-brand-text disabled:opacity-60" data-testid="role-form-photo">
                  {uploading ? t('mobileEdit.screen.uploading') : form.avatar_url ? t('mobileEdit.screen.changePhoto') : t('mobileEdit.screen.addPhoto')}
                </button>
              </div>
              {fileInput}
            </div>
            {photoError && <p role="alert" className={fieldErrorText}>{photoError}</p>}
          </div>

          <div data-field="name">
            <label htmlFor="edit-name" className={fieldLabel}>{t('roleForm.fullName')}</label>
            <input id="edit-name" type="text" autoComplete="name" value={form.full_name} maxLength={FULL_NAME_MAX_LENGTH} onChange={(e) => set({ full_name: e.target.value.slice(0, FULL_NAME_MAX_LENGTH) })} {...invalid('name')} className={cn(fieldInput, errorOf('name') && fieldErrorRing)} />
            {message('name')}
          </div>

          {role === 'coach' && (
            <div>
              {lockedDob ? (
                <>
                  <p className={fieldLabel}>{t('roleForm.dob')}</p>
                  <p className={fieldReadOnly}>{lockedDob}</p>
                  <Hint>{t('modal.dobLocked')}</Hint>
                </>
              ) : (
                <>
                  <DateOfBirthPicker appearance="field" label={t('roleForm.dob')} value={form.date_of_birth} onChange={(next) => set({ date_of_birth: next })} />
                  <Hint>{t('mobileEdit.sheet.dobHint')}</Hint>
                </>
              )}
            </div>
          )}
        </Group>

        {role === 'coach' && (
          <Group label={t('roleForm.groups.coaching')}>
            <div>
              <label htmlFor="edit-specialization" className={fieldLabel}>{t('roleForm.specialization')}</label>
              <select id="edit-specialization" value={form.coach_specialization} onChange={(e) => { const main = e.target.value as CoachSpecialization | ''; set({ coach_specialization: main, coach_other_specializations: tidyOtherSpecializations(main, form.coach_other_specializations) }) }} className={fieldSelect}>
                <option value="">{t('modalCoach.specializationEmpty')}</option>
                {COACH_SPECIALIZATIONS.map((spec) => <option key={spec.value} value={spec.value}>{spec.label}</option>)}
              </select>
            </div>

            {form.coach_specialization === 'other' && (
              <div>
                <label htmlFor="edit-role-title" className={fieldLabel}>{t('roleForm.roleTitle')}</label>
                <input id="edit-role-title" type="text" value={form.coach_specialization_custom} onChange={(e) => set({ coach_specialization_custom: e.target.value })} placeholder={t('modalCoach.roleTitlePlaceholder')} className={fieldInput} />
              </div>
            )}

            {hasOtherSpecializations && (
              <OtherSpecializationsField
                main={form.coach_specialization}
                value={form.coach_other_specializations}
                onChange={(next) => set({ coach_other_specializations: next })}
                labelClassName={fieldLabel}
                helpClassName="-mt-0.5 mb-2.5 text-caption text-ink-3"
              />
            )}

            {hasCurrentRole && (
              <div>
                <label htmlFor="edit-current-role" className={fieldLabel}>{t('modalCoach.currentRole')}</label>
                <input id="edit-current-role" type="text" value={form.coach_current_role} maxLength={COACH_CURRENT_ROLE_MAX} onChange={(e) => set({ coach_current_role: e.target.value })} placeholder={t('modalCoach.currentRolePlaceholder')} className={fieldInput} />
                <Hint>{t('modalCoach.currentRoleHint')}</Hint>
              </div>
            )}

            <div data-field="category">
              <p id="edit-coaching-categories-label" className={fieldLabel}>{t('roleForm.categoriesCoach')}</p>
              <p className="-mt-0.5 mb-2.5 text-caption text-ink-3">{t('modalCoach.categoriesHint')}</p>
              <MultiCategorySelector appearance="chips" idPrefix="edit-coaching-categories" value={form.coaching_categories.length > 0 ? form.coaching_categories : null} onChange={(next) => set({ coaching_categories: next })} />
            </div>

            <WorldClubSearch
              appearance="field"
              optional
              label={t('roleForm.club')}
              placeholder={t('mobileEdit.sheet.clubPlaceholder')}
              value={form.current_club}
              selectedClubId={form.current_world_club_id}
              onChange={(v) => set({ current_club: v })}
              onClubSelect={(club) => set({ current_club: club.club_name, current_world_club_id: club.id })}
              onClubClear={() => set({ current_world_club_id: null })}
            />

            <SwitchCardRow title={t('roleForm.recruits')} description={t('roleForm.recruitsHint')} checked={form.coach_recruits_for_team} onChange={() => set({ coach_recruits_for_team: !form.coach_recruits_for_team })} />
          </Group>
        )}

        {role === 'umpire' && (
          <Group label={t('roleForm.groups.umpiring')}>
            <div data-field="level">
              <label htmlFor="edit-umpire-level" className={fieldLabel}>{t('modalUmpire.level')}</label>
              <input id="edit-umpire-level" type="text" list="edit-umpire-level-suggestions" autoComplete="off" value={form.umpire_level} onChange={(e) => set({ umpire_level: e.target.value })} placeholder={t('modalUmpire.levelPlaceholder')} {...invalid('level')} className={cn(fieldInput, errorOf('level') && fieldErrorRing)} />
              <datalist id="edit-umpire-level-suggestions">{UMPIRE_LEVEL_SUGGESTIONS.map((level) => <option key={level} value={level} />)}</datalist>
              {message('level')}
            </div>

            <div data-field="federation">
              <label htmlFor="edit-federation" className={fieldLabel}>{t('modalUmpire.federation')}</label>
              <input id="edit-federation" type="text" list="edit-federation-suggestions" autoComplete="off" value={form.federation} onChange={(e) => set({ federation: e.target.value })} placeholder={t('modalUmpire.federationPlaceholder')} {...invalid('federation')} className={cn(fieldInput, errorOf('federation') && fieldErrorRing)} />
              <datalist id="edit-federation-suggestions">{FEDERATION_SUGGESTIONS.map((fed) => <option key={fed} value={fed} />)}</datalist>
              {message('federation')}
            </div>

            <div>
              {optionalLabel('edit-umpire-since', t('modalUmpire.since'))}
              <input id="edit-umpire-since" type="number" inputMode="numeric" min={1950} max={new Date().getFullYear()} autoComplete="off" value={form.umpire_since} onChange={(e) => set({ umpire_since: e.target.value })} placeholder={t('modalUmpire.sincePlaceholder')} className={fieldInput} />
            </div>

            <div data-field="specialization">
              <ChoiceChips
                label={t('modalUmpire.specialization')}
                labelId="edit-specialization-label"
                clearable={false}
                value={form.officiating_specialization}
                options={[
                  { value: 'outdoor', label: t('modalUmpire.specOutdoor') },
                  { value: 'indoor', label: t('modalUmpire.specIndoor') },
                  { value: 'both', label: t('modalUmpire.specBoth') },
                ]}
                onChange={(next) => set({ officiating_specialization: next })}
              />
              {message('specialization')}
            </div>

            <div data-field="category">
              <p id="edit-umpiring-categories-label" className={fieldLabelRow}>{t('roleForm.categoriesUmpire')}<span className={fieldOptionalTag}>{t('roleForm.optional')}</span></p>
              <p className="-mt-0.5 mb-2.5 text-caption text-ink-3">{t('modalUmpire.categoriesHint')}</p>
              <MultiCategorySelector appearance="chips" idPrefix="edit-umpiring-categories" value={form.umpiring_categories.length > 0 ? form.umpiring_categories : null} onChange={(next) => set({ umpiring_categories: next })} />
            </div>

            <div data-field="languages">
              <label htmlFor="edit-umpire-languages" className={fieldLabel}>{t('modalUmpire.languages')}</label>
              {form.languages.length > 0 && (
                <div className="mb-2.5 flex flex-wrap gap-2">
                  {form.languages.map((lang) => (
                    <span key={lang} className="inline-flex min-h-[44px] max-w-full items-center rounded-full bg-brand-soft pl-4 text-[14px] font-medium text-brand-text">
                      <span className="min-w-0 break-words">{lang}</span>
                      <button type="button" onClick={() => set({ languages: form.languages.filter((l) => l !== lang) })} aria-label={t('modalUmpire.removeLanguage', { language: lang })} className="flex h-11 w-11 shrink-0 items-center justify-center">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  id="edit-umpire-languages"
                  type="text"
                  list="edit-language-suggestions"
                  autoComplete="off"
                  value={form.pending_language}
                  onChange={(e) => set({ pending_language: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLanguage() } }}
                  placeholder={t('roleForm.languagePlaceholder')}
                  {...invalid('languages')}
                  className={cn(fieldInput, 'min-w-0 flex-1', errorOf('languages') && fieldErrorRing)}
                />
                <button type="button" onClick={addLanguage} disabled={!form.pending_language.trim()} className={cn(buttonClassName({ variant: 'tonal', size: 'large', radius: 'rounded-full' }), 'shrink-0')}>
                  {t('modalUmpire.addLanguage')}
                </button>
              </div>
              <datalist id="edit-language-suggestions">{LANGUAGE_SUGGESTIONS.map((lang) => <option key={lang} value={lang} />)}</datalist>
              {message('languages') ?? <Hint>{t('modalUmpire.languagesHint')}</Hint>}
            </div>
          </Group>
        )}

        {role === 'coach' && (
          <Group label={t('roleForm.groups.availability')}>
            <div className="flex flex-col gap-2">
              <SwitchCardRow title={t('roleForm.openToCoach')} description={t('modalCoach.openToCoachHint')} checked={form.open_to_coach} onChange={() => set({ open_to_coach: !form.open_to_coach })} />
              <SwitchCardRow title={t('roleForm.openToOpps')} description={t('modalCoach.openToOppsHint')} checked={form.open_to_opportunities} onChange={() => set({ open_to_opportunities: !form.open_to_opportunities })} />
            </div>

            <p className="text-secondary text-ink-2">{t('modalIntent.intro')}</p>

            <div>
              <label htmlFor="edit-available-from" className={fieldLabel}>{t('modalIntent.availableFrom')}</label>
              <DateInput id="edit-available-from" value={form.available_from} onChange={(e) => set({ available_from: e.target.value })} className={fieldInput} />
            </div>

            <div>
              <label htmlFor="edit-duration" className={fieldLabel}>{t('modalIntent.duration')}</label>
              <select id="edit-duration" value={form.availability_duration} onChange={(e) => set({ availability_duration: e.target.value })} className={fieldSelect}>
                <option value="">{t('modalIntent.durationNotSet')}</option>
                {AVAILABILITY_DURATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(`modalIntent.durations.${o.value}`)}</option>)}
              </select>
            </div>

            <ChoiceChips label={t('modalIntent.levelLabel')} labelId="edit-level-target-label" value={form.level_target} options={LEVEL_TARGET_OPTIONS.map((o) => ({ value: o.value, label: t(`modalIntent.levels.${o.value}`) }))} onChange={(next) => set({ level_target: next })} />
            <ChoiceChips label={t('modalIntent.lookingFor')} labelId="edit-preference-label" value={form.opportunity_preference} options={OPPORTUNITY_PREF_OPTIONS.map((o) => ({ value: o.value, label: t(`modalIntent.preferences.${o.value}`) }))} onChange={(next) => set({ opportunity_preference: next })} />
            <ChoiceChips label={t('modalIntent.relocationLabel')} labelId="edit-relocation-label" value={form.relocation_willingness} options={RELOCATION_OPTIONS.map((o) => ({ value: o.value, label: t(`modalIntent.relocation.${o.value}`) }))} onChange={(next) => set({ relocation_willingness: next })} />

            <div>
              <button type="button" aria-expanded={showCountries} onClick={() => setShowCountries((v) => !v)} className="-my-2 flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-row font-semibold text-brand-text">
                {t('modalIntent.countriesToggle')}
                <ChevronDown aria-hidden="true" className={cn('h-5 w-5 shrink-0 text-ink-4', showCountries && 'rotate-180')} />
              </button>
              {showCountries && (
                <div className="mt-4 flex flex-col gap-5">
                  <CountryMultiSelect appearance="field" label={t('modalIntent.openCountries')} placeholder={t('modalIntent.openCountriesPlaceholder')} value={form.relocation_countries_open} excludeIds={form.relocation_countries_excluded} onChange={(ids) => set({ relocation_countries_open: ids })} />
                  <CountryMultiSelect appearance="field" label={t('modalIntent.excludedCountries')} placeholder={t('modalIntent.excludedCountriesPlaceholder')} value={form.relocation_countries_excluded} excludeIds={form.relocation_countries_open} onChange={(ids) => set({ relocation_countries_excluded: ids })} />
                </div>
              )}
            </div>
          </Group>
        )}

        <Group label={t('roleForm.groups.location')}>
          <div data-field="location">
            <LocationAutocomplete
              appearance="field"
              label={t('roleForm.base')}
              placeholder={t('modal.locationPlaceholder')}
              value={form.base_location}
              isSelected={form.location_selected}
              onChange={location.onChange}
              onLocationSelect={location.onSelect}
              onLocationClear={location.onClear}
              error={errorOf('location')}
            />
          </div>
          <CountrySelect appearance="field" showNationality clearable={false} label={t('roleForm.nationality')} placeholder={t('modal.nationalityPlaceholder')} value={form.nationality_country_id} onChange={onNationality} />
          <CountrySelect appearance="field" showNationality optional label={t('roleForm.secondNationality')} placeholder={t('modal.secondNationalityPlaceholder')} value={form.nationality2_country_id} onChange={(id) => set({ nationality2_country_id: id })} />
        </Group>

        <Group label={t('roleForm.groups.about')}>
          <div data-field="bio">
            <textarea
              id="edit-bio"
              value={form.bio}
              rows={6}
              maxLength={BIO_MAX_LENGTH}
              onChange={(e) => set({ bio: e.target.value.slice(0, BIO_MAX_LENGTH) })}
              aria-label={t('roleForm.groups.about')}
              placeholder={role === 'coach' ? t('roleForm.aboutPlaceholderCoach') : t('modalUmpire.bioPlaceholder')}
              {...invalid('bio')}
              className={cn(fieldArea, errorOf('bio') && fieldErrorRing)}
            />
            {message('bio')}
            {BIO_MAX_LENGTH - form.bio.length <= 100 && <p className="mt-1.5 text-right text-caption text-ink-3">{form.bio.length}/{BIO_MAX_LENGTH}</p>}
          </div>
        </Group>

        <Group label={t('roleForm.groups.contact')}>
          {profile.email && <div>
            <p className={fieldLabel}>{t('roleForm.accountEmail')}</p>
            <p className={fieldReadOnly}><span className="min-w-0 truncate">{profile.email}</span></p>
            <Hint>{t('modal.accountEmailHint')}</Hint>
          </div>}
          <div>
            {optionalLabel('edit-contact-email', t('roleForm.contactEmail'))}
            <input id="edit-contact-email" type="email" inputMode="email" autoCapitalize="none" value={form.contact_email} onChange={(e) => set({ contact_email: e.target.value })} placeholder={t('mobileEdit.sheet.emailPlaceholder')} className={fieldInput} />
            <Hint>{t('modal.contactHintPerson')}</Hint>
          </div>
          <SwitchCardRow title={t('roleForm.share')} description={t('roleForm.shareHint')} checked={form.contact_email_public} onChange={() => set({ contact_email_public: !form.contact_email_public })} />
        </Group>

        <Group label={t('roleForm.groups.social')}>
          <div data-field="social">
            <SocialLinksInput appearance="field" value={form.social_links} onChange={(links) => set({ social_links: links })} error={errorOf('social')} />
          </div>
        </Group>
      </div>

      <div ref={bottomBar} data-keyboard-bar className="fixed inset-x-0 bottom-[var(--app-keyboard-inset,0px)] z-30 border-t border-line bg-white px-5 pb-[max(calc(env(safe-area-inset-bottom)_-_var(--app-keyboard-inset,0px)),12px)] pt-3">
        <button type="button" onClick={onSave} disabled={saving || uploading} className={buttonClassName({ variant: 'primary', size: 'large', block: true })} data-testid="role-form-save">
          {t('mobileEdit.screen.save')}
        </button>
      </div>

      <ConfirmSheet
        open={askDiscard}
        onClose={onKeepEditing}
        onConfirm={onDiscard}
        title={t('roleForm.discardTitle')}
        message={t('roleForm.discardMessage')}
        confirmLabel={t('roleForm.discard')}
        cancelLabel={t('roleForm.keepEditing')}
        initialFocus="panel"
        testId="discard-changes"
      />
    </div>
  )
}
