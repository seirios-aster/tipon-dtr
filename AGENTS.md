# Tipon DTR design and development

Follow [design.md](design.md) for dialog, confirmation and navigation patterns.

- Keep the `/demo/` app and offline copy in memory. Process one client's files at a time, provide an explicit way to clear the session, and keep attendance and client information out of browser storage, URLs, network requests and logs.
- Run `npm run pages` to publish the staff portal at the root and at `/staff/`, and the demo at `/demo/`. Only that build can connect to the designated Tipon Supabase project. Use a publishable key, verified staff accounts and database-enforced client access. Keep pay data and overtime decisions under admin control. Test both roles, isolation, revocation, save conflicts and cutoff round trips. Keep original files, browser sessions and unsaved edits local. Never commit actual employee data, passwords, privileged keys, generated reports or local databases.
- Lead with biometric file processing, schedule validation and OT review. Keep completed workbook comparison optional. Do not add employee punch controls.
- Use the Tipon wordmark, illustrated Manila skyline and jeepney, deep blue and warm gold accents. Preserve a focused import flow and legible data tables. Avoid generic dashboard templates and decorative metrics.
- Use Tailwind CSS with the Vite plugin for styling, including the offline build. Use modern, maintained libraries for forms, icons and interactive components. Use React Hook Form with Zod for validation, Lucide React for icons and Radix UI for accessible dialogs and menus.
- Use locally bundled Inter, tabular time values, visible focus, labeled controls, concise inline errors and text alongside status colors. Make all actions keyboard accessible.
- Preserve scan timestamps and employee IDs. Use Philippine time regardless of browser timezone. Validate inputs and exclude unapproved overtime from payable hours.
- Verify the build and tests, both import paths, employee schedule overrides, cutoff boundaries, OT review, downloads and session clearing on narrow and wide screens. Use fictional data for fixtures. Recheck the standalone offline build whenever assets or paths change.

## Independent review

- After completing a change, spawn a separate agent to review the finished diff before pushing or reporting completion. Give the reviewer the task requirements and verification results. Ask it to check correctness, regressions, privacy, accessibility and test coverage. Review-only agents do not need to spawn another reviewer.
- Resolve actionable findings, rerun the affected checks and have the reviewer recheck substantive fixes. Report any remaining risks.
