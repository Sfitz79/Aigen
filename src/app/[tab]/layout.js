import StudioShell from '@/components/studio/StudioShell';

/**
 * Persistent studio chrome.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * The shell used to be rendered by page.js -> StudioTabClient, which meant every
 * tab click was a full unmount/remount of StudioProvider, Sidebar and TopBar.
 * The cost was measured, not assumed: the health poll (/api/health) and the
 * social-status poll both live in the provider, so each tab change threw the
 * dots back to "Checking" (amber), re-fetched both endpoints, and reset the
 * clock - a visible flicker plus two wasted requests per click, on all 42 tabs.
 *
 * A layout is shared between pages of the same segment and, per the shipped
 * Next docs, "layouts preserve state, remain interactive, and do not rerender"
 * on navigation. That is exactly what the chrome needs: the provider stays
 * mounted, the polls keep their state, and the status strip stops flickering.
 *
 * THE ONE THING A LAYOUT DOES NOT DO
 * ----------------------------------
 * It does not re-render, so nothing inside it may depend on the route changing.
 * StudioProvider therefore derives `activeTab` from usePathname() rather than
 * useParams() - useParams() inside a non-rerendering layout would stay pinned
 * to the first tab ever loaded and freeze the header title and arrow-key
 * switching. See the comment in StudioContext.js.
 *
 * The panel itself still lives in page.js, so switching tabs still mounts a
 * fresh panel (and re-keys the error boundary per tab) - which is the behaviour
 * panels want for their own fetch-on-mount logic.
 */
export default function StudioTabLayout({ children }) {
  return <StudioShell>{children}</StudioShell>;
}
