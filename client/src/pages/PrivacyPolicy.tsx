import { Shield, ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import CookieChoiceButton from '@/components/CookieChoiceButton'

export default function PrivacyPolicy() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-gray-50 pt-[calc(env(safe-area-inset-top)+3rem)] pb-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        {/* Back Button */}
        <button
          onClick={() => navigate(-1)}
          className="flex min-h-[44px] items-center gap-2 text-gray-600 hover:text-gray-900 mb-4 transition-colors group"
        >
          <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
          <span className="font-medium">Back</span>
        </button>
        {/* Header Card */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 mb-8">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 bg-hockia-soft rounded-xl flex items-center justify-center flex-shrink-0">
              <Shield className="w-6 h-6 text-hockia-primary" />
            </div>
            <div>
              <h1 className="mb-2 text-title text-ink-1">Privacy Policy</h1>
              <p className="text-gray-600">Effective date: December 2026</p>
            </div>
          </div>
        </div>

        {/* Content Card */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 space-y-8">
          {/* Section 1 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">1. Introduction</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Welcome to Hockia ("we", "us", "our"). We respect your privacy and are committed to protecting your personal data. This Privacy Policy explains how we collect, use, store, and safeguard your information when you use our platform, available at inhockia.com, as a Progressive Web App (PWA), and through our native mobile applications for iOS and Android (collectively, "the Platform").
              </p>
              <p>
                By creating an account or using any part of the Platform, you agree to the collection and use of information as described in this Privacy Policy. If you do not agree, please do not use Hockia.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 2 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">2. Information We Collect</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>We collect the following categories of information:</p>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">2.1 Account Information</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Email address</li>
                <li>Password (securely hashed; never stored in plain text)</li>
                <li>Selected role (player, coach, club, brand, or umpire)</li>
                <li>Authentication provider (email, Google, Apple, or Facebook)</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">2.1.1 Information From Sign-In Providers</h3>
              <p>
                If you sign in with Google, Apple, or Facebook, the provider shares your email address, your name, an account identifier for that provider and, for Google and Facebook, the address of your profile picture. We store this with your account only to sign you in and to contact you about your account. We do not copy your name or picture from the provider into your Hockia profile, we never post to your accounts, and we do not request your friends list or any other data from these providers.
              </p>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">2.2 Profile Information</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Full name</li>
                <li>Date of birth (players and coaches)</li>
                <li>Gender</li>
                <li>Nationality (primary and secondary)</li>
                <li>Visas or work permits you choose to add, with their country, type and dates (players)</li>
                <li>Location (city, country)</li>
                <li>Profile photo / avatar</li>
                <li>Bio and personal description</li>
                <li>Playing position (players)</li>
                <li>Current club affiliation</li>
                <li>Contact email (may differ from account email)</li>
                <li>Social media links (Instagram, TikTok, Twitter/X, LinkedIn, YouTube, personal website)</li>
                <li>Availability status</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">2.3 User-Generated Content</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Career history and journey entries (including images)</li>
                <li>Media gallery photos and videos</li>
                <li>Highlight video links</li>
                <li>Messages sent to other users</li>
                <li>Profile comments</li>
                <li>References and endorsements</li>
                <li>Opportunity listings. If you add an email address or a phone number to an opportunity, anyone can see it, including people without an account.</li>
                <li>Applications to opportunities (including cover letters)</li>
                <li>Community questions and answers</li>
                <li>Brand posts and product listings</li>
                <li>Conversations with Hockia AI, kept for up to 90 days after their last message unless you delete them earlier</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">2.4 Usage and Device Data</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Device type and platform (iOS, Android, desktop)</li>
                <li>Browser type and version</li>
                <li>Pages visited and features used</li>
                <li>Search queries and filters applied</li>
                <li>Session duration and interaction patterns</li>
                <li>PWA installation status</li>
                <li>Push notification subscription status</li>
                <li>Profile view analytics (who viewed your profile)</li>
                <li>Error and crash reports</li>
                <li>Approximate country of your connection, read from your IP address. It is part of the usage statistics described in section 6. When your profile has no country, it is also used to suggest one on the Home screen, and your profile changes only if you confirm it.</li>
              </ul>

              <p className="font-medium mt-4">
                We do not collect precise geolocation data from your device. Location information is what you provide in your profile (city, country) and the approximate country of your connection, as described in section 6.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 3 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">3. How We Use Your Information</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>We use your information for the following purposes:</p>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">3.1 Platform Operation</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Create and manage your account and profile.</li>
                <li>Authenticate your identity and maintain session security.</li>
                <li>Enable communication between users via messaging.</li>
                <li>Process opportunity listings and applications.</li>
                <li>Facilitate friend connections, references, and endorsements.</li>
                <li>Display your profile to other users of the Platform.</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">3.2 Communications</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Send transactional emails (verification, password reset, security alerts).</li>
                <li>Send notification emails for Platform activity (messages, friend requests, applications, references, profile views).</li>
                <li>Send email digests summarizing your notifications and activity.</li>
                <li>Deliver push notifications for real-time updates.</li>
                <li>Send Platform announcements and service updates.</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">3.3 Analytics and Improvement</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Understand how users interact with the Platform.</li>
                <li>Identify and fix bugs, errors, and performance issues.</li>
                <li>Improve features, user experience, and Platform reliability.</li>
                <li>Track aggregate trends and usage patterns.</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">3.4 Hockia AI</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>When you use Hockia AI, what you send and the profile and opportunity information it needs to answer are processed by our AI model provider to generate the reply.</li>
                <li>Hockia AI uses what you send it, including text, links, photos and a CV if you attach one, together with information already on the Platform. Current versions of the Hockia app and website ask for your permission before anything is sent. Hockia does not keep your CV file: it is used to prepare a draft of your profile, and only what you confirm is saved. Hockia AI does not use data received from sign-in providers.</li>
                <li>We keep a separate copy of what you ask Hockia AI, to check and improve its answers. An authorised person at Hockia can read it. We delete it within 90 days, or sooner if you delete the chat or your account.</li>
              </ul>

              <h3 className="text-lg font-semibold text-gray-800 mt-4">3.5 Safety and Compliance</h3>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Detect and prevent fraud, abuse, and violations of our Terms.</li>
                <li>Enforce our community standards and content policies.</li>
                <li>Comply with legal obligations and respond to lawful requests.</li>
              </ul>
              <p>
                Authorised Hockia staff can see activity counts for each member, such as how often they use Hockia or how many people they contact, to run the service and keep it safe. These lists do not show message text.
              </p>
              <p>
                To stop spam, we automatically detect when the same first message is sent to many people. We keep a sample of that text for up to 90 days, and an authorised person at Hockia can review it. If it was not spam, we delete it sooner.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 4 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">4. Third-Party Services and Data Sharing</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                We use trusted third-party services to operate and improve the Platform. These services process data on our behalf and are contractually obligated to protect your information:
              </p>
              <ul className="list-disc space-y-3 pl-5 ml-4">
                <li><strong>Supabase:</strong> Database hosting, user authentication, and file storage. Your data is stored in encrypted databases hosted in the European Union (Sweden).</li>
                <li><strong>Vercel:</strong> Hosting of the website and web app. Vercel processes technical request data, such as IP addresses, to serve the Platform.</li>
                <li><strong>Google Analytics (GA4):</strong> Usage analytics on the website. It runs only after you accept cookies, never in the mobile apps. We measure page views and feature usage. If you are signed in, a scrambled version of your Hockia user ID and your role are associated with that data, so it is not anonymous.</li>
                <li><strong>PostHog:</strong> Product analytics on the website, hosted in the European Union. It runs only after you accept cookies, never in the mobile apps, and does not record the text you type or read on the Platform. Your Hockia user ID is associated with analytics data.</li>
                <li><strong>Sentry:</strong> Error monitoring and crash reporting. When errors occur, diagnostic data (including device type, browser, and error details) is sent to Sentry to help us identify and fix issues. On the website, and only after you accept cookies, Sentry may also record some visits, with text and images hidden, so we can see what led to an error.</li>
                <li><strong>Resend:</strong> Transactional and notification email delivery. Your email address and name are shared with Resend solely for the purpose of delivering emails from Hockia.</li>
                <li><strong>Cloudflare Turnstile:</strong> Bot protection on email sign-in, sign-up, and password reset. It receives technical data from your browser to tell people from automated traffic.</li>
                <li><strong>Cloudflare Stream:</strong> Stores and plays the videos members upload. When you watch a video, Cloudflare receives technical request data, such as your IP address.</li>
                <li><strong>Google Maps Platform (Places):</strong> Suggests places when you search for a location. What you type in that field is sent to Google, with technical request data such as your IP address.</li>
                <li><strong>AI model provider (Anthropic, Claude):</strong> Generates Hockia AI replies from what you send and the Platform information needed to answer. Under its commercial terms, the provider does not use this data to train its models. By default it deletes the data within 30 days, and it may keep some of it longer for safety or legal reasons.</li>
                <li><strong>Sign-in providers (Google, Apple, Meta):</strong> Authenticate you when you choose to sign in with them, as described in section 2.1.1.</li>
                <li><strong>Web Push Services:</strong> Push notification delivery through browser APIs. Your push subscription token is stored to deliver notifications.</li>
                <li><strong>Apple Push Notification service and Firebase Cloud Messaging (Google):</strong> Deliver notifications to the iOS and Android apps, if you allow them. They receive an identifier for your device and the title and text of the notification.</li>
              </ul>
              <p className="font-medium mt-4">
                We do not sell, rent, or trade your personal data to any third party. We do not share your data with advertisers.
              </p>
              <p>
                We may disclose your information if required by law, legal process, or government request, or if necessary to protect the rights, safety, or property of Hockia, its users, or the public. When a public authority asks for user data, we review whether the request is lawful before answering, disclose only the minimum information the request legally requires, and keep a record of each request, our response, and the legal reasoning behind it.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 5 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">5. Data Storage and Security</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Your data is stored securely using industry-standard encryption and security practices. All data in transit is encrypted using HTTPS/TLS. Passwords are cryptographically hashed and never stored in plain text.
              </p>
              <p>
                Files (profile photos, gallery images, career history media) are stored in secure cloud storage buckets with access controls.
              </p>
              <p>
                While we implement reasonable security measures to protect your data, no system is completely secure. We cannot guarantee absolute security of your information and encourage you to use strong, unique passwords for your account.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 6 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">6. Cookies, Local Storage, and Tracking</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Hockia uses browser local storage (not traditional cookies) to maintain your session, store preferences, and improve your experience. The following data is stored locally on your device:
              </p>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Authentication session tokens (to keep you signed in).</li>
                <li>Draft messages and form data (to prevent data loss).</li>
                <li>Recent search queries (for convenience).</li>
                <li>UI preferences and navigation state.</li>
                <li>Device tracking session flag (to avoid duplicate tracking).</li>
              </ul>
              <p>
                <strong>What needs your permission.</strong> On the website we ask once if you accept cookies. Only if you accept, we use:
              </p>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Google Analytics and PostHog, which may set their own cookies.</li>
                <li>Hockia's own usage statistics, kept in our database: pages visited, features used, time in the app, type of device and browser, country, how you found us, a random identifier stored in your browser, and a scrambled version of your IP address. If you are signed in, they are linked to your account.</li>
                <li>Recordings of some visits by Sentry, described in section 4.</li>
              </ul>
              <p>
                If you decline, none of this is used and everything in Hockia still works. Until you answer, nothing is sent and no identifier is stored for these purposes.
              </p>
              <p>
                <strong>What does not depend on that answer.</strong> Some features need a record of what signed-in members do: who viewed your profile, how many members saw an opportunity, and how a brand's campaigns and products are doing. Those records include your country and a scrambled version of your IP address, which also helps us recognise people we have blocked. While you are signed in we also keep the last time you were active, replaced each time and deleted within a few hours, so we do not email you about messages you are already reading. We also keep what is needed for security, such as limiting sign-in attempts, and for error and speed reports, and we count how often our short links are opened.
              </p>
              <p>
                <strong>Changing your mind.</strong> You can change your answer at any time, here, with the "Cookies" link at the bottom of our public pages, or in Settings. If you decline after having accepted, measurement stops at once and we delete its cookies and identifiers from your browser. Data already collected is not deleted automatically; you can ask us to delete it.
              </p>
              <CookieChoiceButton className="flex min-h-11 items-center font-medium text-ink-1 underline underline-offset-2">Change my cookie answer</CookieChoiceButton>
              <p>
                <strong>Mobile apps.</strong> The iOS and Android apps do not show this question and do not use Google Analytics, PostHog or recordings. They do keep Hockia's own usage statistics, with an identifier that is cleared when the app closes.
              </p>
              <p>
                We do not use advertising cookies or third-party tracking pixels.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 7 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">7. Your Rights and Choices</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>You have the following rights regarding your personal data:</p>
              <ul className="list-disc space-y-3 pl-5 ml-4">
                <li><strong>Access:</strong> You can view and access all your personal data through your profile and Settings page at any time.</li>
                <li><strong>Correction:</strong> You can edit and update your profile information, career history, and other personal data directly on the Platform.</li>
                <li><strong>Deletion:</strong> You can permanently delete your account and all associated data through the Settings page. Upon deletion, we remove your profile, messages, applications, media files, career history, notifications, connections, references, push subscriptions, and stored files. <Link to="/delete-account" className="font-medium text-brand-text underline underline-offset-2">How to delete your account</Link>.</li>
                <li><strong>Notification preferences:</strong> You can control which notifications you receive (opportunities, applications, friend requests, references, messages, profile views) and how you receive them (email, push) through the Settings page.</li>
                <li><strong>Withdrawing permission:</strong> You can change your cookie answer at any time, as described in section 6.</li>
                <li><strong>Browse anonymously:</strong> You can enable anonymous browsing in Settings to hide your profile visits from other users' analytics.</li>
                <li><strong>Sign-in providers:</strong> If you signed in with Facebook, you can remove Hockia from your Facebook settings (Settings &amp; privacy &gt; Apps and websites). This stops future sharing; to delete the data Hockia already holds, delete your account in Settings or email us.</li>
                <li><strong>Data portability:</strong> You may request a copy of your personal data by contacting us at team@inhockia.com.</li>
              </ul>
              <p>
                To exercise any of these rights, visit your Settings page or contact us at team@inhockia.com. We will respond to your request within 30 days.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 8 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">8. Data Retention</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                We retain your personal data for as long as your account is active and as needed to provide our services. When you delete your account, your personal data is permanently removed from our servers.
              </p>
              <p>
                Some data may be retained beyond account deletion in the following cases:
              </p>
              <ul className="list-disc space-y-2 pl-5 ml-4">
                <li>Our record of the emails we sent you, with your address.</li>
                <li>Anonymized, aggregated data that cannot identify you may be retained for analytics purposes.</li>
                <li>If an account that was reported is deleted, we keep the report and the minimum information needed to identify that account for up to 12 months, to protect members and to handle complaints. After that we delete it, unless the law requires us to keep it longer.</li>
                <li>If the person who made a report deletes their account, we keep the report for the same period without their name or account details.</li>
                <li>If a report may involve a serious crime, we may keep the report and the files involved, out of view, until the authorities tell us what to do, even if the account is deleted. We keep a record of the case for up to 12 months after that.</li>
                <li>If a post, video or profile photo that was reported is deleted, we may keep its files while we review the report and for up to 10 days after we close it. If we remove a post, photo or video ourselves, we keep its files for about 30 days, in case we need to undo it, or longer if you ask us to review the decision. Other members do not see it during that time. A deleted video can no longer be opened by new viewers, but someone who already opened it may be able to keep watching for up to an hour.</li>
                <li>If we review an opportunity before it is published, or remove one that is already published, we keep a copy, our decision and the reason for up to 12 months, even if you delete your account, to handle complaints and prevent abuse.</li>
                <li>If we block an account for breaking our rules, we keep its email address for as long as it stays blocked, even if the account is deleted, to stop that person from opening another one. We also keep the reason for the block for up to 12 months after the account is deleted or the block is lifted, to handle complaints.</li>
                <li>Data required to be retained by law or for legal proceedings.</li>
              </ul>
              <p>
                Copies kept by our database and email providers, such as backups and sending logs, are deleted on their own schedule, normally within 40 days.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 9 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">9. Children's Privacy</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Hockia is for adults and is not directed at anyone under 18. If we learn that a member is under 18, we freeze the account so that it is hidden from other members and cannot be contacted, and we contact the member about closing the account.
              </p>
              <p>
                If we ask you to confirm your date of birth and you do not, we hide your profile. We may then delete your account, after warning you by email.
              </p>
              <p>
                If you are a parent or guardian and believe your child has provided personal data to Hockia without your consent, please contact us at team@inhockia.com.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 10 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">10. International Data Transfers</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Hockia serves users worldwide. Your data may be transferred to and processed in countries other than your own, including countries within the European Union where our primary database is hosted. We ensure that any international data transfers comply with applicable data protection laws and that appropriate safeguards are in place.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 11 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">11. Changes to This Policy</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                We may update this Privacy Policy from time to time to reflect changes in our practices, technology, legal requirements, or Platform features. When we make material changes, we will notify you through the Platform or via email before the changes take effect.
              </p>
              <p>
                We encourage you to review this Privacy Policy periodically. Your continued use of Hockia after the effective date of an updated policy constitutes your acceptance of the changes.
              </p>
            </div>
          </section>

          <hr className="border-gray-200" />

          {/* Section 12 */}
          <section>
            <h2 className="mb-3 font-display text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1">12. Contact</h2>
            <div className="max-w-[70ch] space-y-4 text-[16px] leading-[1.6] text-ink-2">
              <p>
                Hockia is operated by its founder, an individual based in Argentina, who is responsible for your personal data (the data controller). Hockia is not a registered company.
              </p>
              <p>If you have any questions, concerns, or requests regarding your privacy or this policy, please contact us at:</p>
              <p className="flex items-center gap-2">
                <span>📧</span>
                <a
                  href="mailto:team@inhockia.com"
                  className="text-brand-text transition-colors hover:opacity-80"
                >
                  team@inhockia.com
                </a>
              </p>
            </div>
          </section>

          {/* Last Updated */}
          <div className="pt-8 border-t border-gray-200">
            <p className="text-sm text-gray-500 text-center">Last updated: December 28, 2026</p>
          </div>
        </div>
      </div>
    </div>
  )
}
