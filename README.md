# Tipon DTR

The [main app](https://seirios-aster.github.io/tipon-dtr/) opens staff sign-in. The [demo](https://seirios-aster.github.io/tipon-dtr/demo/) runs without a login and keeps records in memory. Import biometric timestamps, check work against individual shifts, review overtime and download an Excel report. All times use Philippine time (UTC+8).

## Staff portal

The root and [existing staff link](https://seirios-aster.github.io/tipon-dtr/staff/) load the same staff build. Only this build connects to the Tipon Supabase project. The demo and offline copy stay in memory. All instructions below the staff section refer to the demo.

On **Cutoffs**, select a client to see its **Employees**, **Schedules** and **Saved cutoffs**. Admins can hover over a client in the list or use Tab to reveal **Client settings**. On touchscreens the settings icon stays visible. Use this dialog to rename a client. To delete an unused client, enter its exact saved name, including capitalization, and confirm. The client ID, staff assignments and saved records stay linked. Check the client label in older files before importing them again.

Select a column heading to cycle through ascending, descending and original order. Use the funnel to filter values or set a range. Filters combine across columns. Remove a filter chip or clear all filters to restore rows. Table filters leave the scope of imports and downloads unchanged. In daily shift review, **Apply visible suggestions** applies only the suggestions shown by the current filters.

1. An operator provisions a verified account in **Supabase → Authentication → Users**. Verify the staff member’s identity first. Never commit addresses, passwords or service keys. For the first admin only, the database owner runs the following once with the verified email in the SQL editor of the dedicated Tipon project.

   ```sql
   insert into public.tipon_staff(email,is_admin)
   values (lower('replace-with-verified-work-email'),true);
   ```

2. Sign in. In **Access → Add timekeeper**, enter at least two characters of the email, select a verified account and confirm. Search excludes existing staff, suspended and deleted accounts. Assign each client separately. Unassigning removes database access for that client. **Remove staff** revokes all staff grants. Also revoke Auth sessions and disable the account when offboarding. Records already downloaded or open on another device cannot be recalled.
   - Under **Access → Permissions**, choose rights for one assigned timekeeper on one client. Submission and tracking their own requests start enabled. Reviewing other staff requests, applying or undoing changes directly, and reading the full correction history start disabled. Unassigning removes those grants. Only admins manage staff and permissions, configure shifts, see rates and decide OT.
3. Under **Employees**, add employees individually or use **Import employees → Download template** for a team. The **Pay Group Members** sheet follows the New Hope masterlist. Enter **Biometric No.**, **Member ID** and **Member Name** as separate fields. **Position** and **Daily Rate** are optional. Timekeepers must leave rates empty. Use text for IDs to preserve leading zeros. Both IDs must be unique per client. Biometric No. links scans and shifts. Member ID is carried separately into new reports. A conflicting link blocks the import. An admin can correct a Member ID in the employee editor after checking the mapping. Older Employees sheets still import and preserve existing links. Older cutoffs keep their original IDs. Choose the completed Excel list, review the client and matching IDs, then select **Save employees**. This list leaves dated shifts untouched. Existing two-sheet workbooks are supported through the same dialog. Review the warning before applying one because its schedule rows replace matching shifts, including blank times.
   - Under **Schedules → Shifts**, admins can download the Excel template or import an existing single-sheet .xlsx with Code, Time In, Time Out and Shift name. Fill the Shifts sheet and leave Examples for reference. Use 0600 or 06:00. An earlier end means next day. Preview up to 1,000 rows per file. Fix flagged rows before importing. Identical records are skipped and assignments are unchanged.
   - Admins can create named shifts in **Schedules → Shifts**. In **Schedules → Assignments → Assign shift**, choose the shift, dates, weekdays and employees, then preview the exact changes. The default skips existing shifts. Dates with remarks are skipped unless you opt into worked rest days marked RD. Enter the receiving system’s numeric **Shift code** on each shift. Names may repeat, for example **Day shift (35)** and **Day shift (36)**. Codes are unique per client. Each name can have one uncoded shift, shown as **Day shift (No code)**. Manually entered hours match a single shift with those hours. Select a shift explicitly if multiple shifts share hours. A processed cutoff keeps its original IDs. Shift edits preserve assigned hours.
   - To mark several days at once, open **Assign shift → Assign remark**. Clients without reusable shifts show **Assign remark** directly. Choose RD, SH, RH, Leave or a custom remark and select the dates, weekdays and employees. Existing shift times, departments and codes stay intact. Existing remarks are protected unless you select **Replace existing remarks**. Review the current and proposed values before choosing **Apply remarks**. A remark on a blank date leaves it unscheduled. Only RD populates the off-day field in the Schedule upload. Other remarks stay in Tipon.
   - **Schedules → Assignments** opens on the current Monday–Sunday week in Philippine time. Use the arrows to browse weeks or **Custom range** to pick one day or a span. Longer ranges page through seven dates at a time. **Assign shift** starts with the full selected range. **Today** returns to the current week. Browsing leaves the DTR cutoff unchanged. A saved cutoff shows its own dates.
   - Click a date in **Assignments** to change one shift, enter custom hours or mark a rest day. Edit employee details under **Employees**.
4. Choose **Import biometric logs** to use that client’s directory. Pick the period, select the device file and review any mapping. **Review daily shifts** opens each employee’s punches by workday. A fixed schedule is optional. **Process DTR** saves normalized scans with a copy of the relevant roster, shifts, rates and attendance rules. Selected files and incomplete mappings stay local until processing. Review the confirmation for scans outside the selected dates. Client rule edits set future defaults.
   - The supported DAT export has six tab-separated fields and no header. The first two are Biometric No. and local YYYY-MM-DD HH:MM:SS. Confirm column four (default 0 IN, 1 OUT) or choose reversed codes or inference. Device metadata stays in the original file. Select explicit cutoff dates to include next-day exits without extending the work period. All dates in file uses the first through last punch dates.
   - Search by name, Biometric No. or Member ID in **Review daily shifts**. Filter workdays by missing code, suggested shift or punch issue. **Apply visible suggestions** only updates matching days for the selected employee. Filters do not limit processing or exports.
   - Daily shifts suggests one coded shift per workday when consecutive punches match uniquely. The arrival window runs from two hours early through the configured grace period. Exits must be within two hours of shift end. Grace never adds pay. Existing dated assignments and remarks are preserved. Apply suggestions individually or together, or choose a shift manually. Changes save to the client directory immediately. Review can continue with missing shift codes, but staff Excel downloads require codes for scheduled work and unscheduled punches. Resolve codes before attendance corrections and OT approval to avoid replacing a reviewed cutoff.
   - Under **DTR processing → Show → Missing punches**, staff with direct access can choose **Correct attendance** on a scheduled shift. Check the original scans, enter only the verified missing time or times in Philippine time, confirm the date for overnight shifts, and give a reason. **Apply correction** saves immediately. Conflicting or ambiguous scans still need investigation.
   - If the entire import is missing, choose **Power outage without scans** on a new cutoff. Each shift stays held until individually verified. If some punches exist, import them first and choose **Power outage** on affected shifts.
   - **Request correction** sends verified times and a reason for review. Staff with both rights can choose the action in the dialog. Open **Corrections** inside the cutoff to track or withdraw your request. Authorized reviewers can approve or reject someone else’s request. Rejection requires a reason. Pending requests leave the original hours unchanged. Approval rechecks the saved proposal and updates the DTR. Reopen the cutoff to see another staff member’s edits.
   - **Correction history** shows authorized reviewers with audit access the actor, time, reason and original and revised times. **Undo correction** requires a reason and clears that shift’s OT decision. Assigned timekeepers see corrected hours. Excel shows original and corrected times separately and keeps private reasons out. Replacing the import archives its corrections.
5. Each admin OT decision and valid pay setting change saves automatically. Watch for **Saved** before leaving. Only admins can change an import with corrections, outage records, OT decisions or pay settings. Verify the daily rate after renaming an employee. To replace punches, reopen the period, return to inputs and confirm replacement after processing. Replacement uses current directory data and clears previous decisions and pay options. It also archives requests and corrections. Exports require no finalization. A conflict leaves the newer database record intact. Reopen it before applying your edits again.
   - In **Reports**, review one combined preview and download **Schedule (.xlsx)** and **Timekeeping (.xlsx)**. Both files use the cutoff’s Member IDs, grouped by employee and date. Sheet2 carries MEMBERID, DATE, NOWORK and SCHEDULE. DAILIES carries MemberId, Date, TimeIn, TimeOut and DateTimeOut. Worked rest days keep RD alongside their shift code. Held shifts have blank times. Resolve holds before sending. Matched device times retain seconds and corrections use whole minutes. Neither upload includes rates, OT decisions, internal notes or names. The separate internal Excel review remains optional. A missing Member ID, missing shift code or arrival outside the work date blocks uploads. After updating the directory, an admin can use **Fill missing IDs** in Reports to complete matching records without changing existing IDs or hours.
6. **Activity** shows the latest 50 change events. History includes private records. Establish retention and recovery procedures before real payroll use. Verify your client rules and estimates. Only the staff authentication session and inactivity deadline use tab session storage. Refresh checks staff access and reopens the selected screen. The current history entry holds opaque client and cutoff IDs and the screen name. Files, form drafts and unsaved date filters do not survive a reload. Sign out on shared devices. The app signs out after 30 minutes of inactivity. Use a dedicated origin for confidential workloads, since projects sharing a GitHub Pages origin share its browser security boundary.

Only admins can delete an unused client. Linked employees, time rules, assignments or cutoffs prevent deletion. Unassign timekeepers under **Access** first.

### Staff deployment and verification

Use Node 24, npm and Python 3. Run `npm ci`, `npm test`, `npm run pages` and `npm run test:browser`. Install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH` to its location. The role tests run PostgreSQL locally with simulated Auth identities, and the browser tests use simulated API responses. Use `npm run dev:staff` to run the staff app against the configured project. Keep production data out of tests.

The SQL migrations live in `supabase/migrations`. Apply them once in order for a new dedicated project, and update both the public connection in `portal/connection.mjs` and the staff CSP in `vite.config.mjs` when changing projects. Restrict public signups in the Supabase Auth dashboard and configure the staff site URL and approved email flows before onboarding. The staff app has no self-registration or password reset screen. Use the Auth dashboard for account administration. Use `npm run build:staff` to refresh only the staff build and the root entry page. Never copy staff assets into the offline build.

### Email codes for staff

The default build uses passwords. To enable email codes, first set up an authorized SMTP sender in the Tipon Supabase Auth dashboard. Keep SMTP credentials there. The default Supabase sender restricts recipients and this project's free tier cannot customize the default magic link email without a custom sender.

1. Under **Authentication → Email templates → Magic link or OTP**, include `{{ .Token }}` in place of the link. Set a short expiry and confirm your rate limits. The app requests codes for existing accounts only and still checks the staff grant and client assignments after verification.
2. Run `VITE_TIPON_EMAIL_OTP=true npm run pages` and `VITE_TIPON_EMAIL_OTP=true npm run test:browser`. The browser tests simulate delivery. Before publishing, verify delivery and sign-in with an approved staff mailbox.
3. Publish the updated root and staff build. Keep the flag enabled on future builds. Staff with no receiving mailbox can select **Use a password instead**. To revert, rebuild with the flag unset and redeploy.

## Run the demo locally

Use Node.js 22.12 or newer (tested with Node 24).

```sh
npm ci
npm test
npm run build
npm start
```

Open [the local preview](http://localhost:3000). For development, run `npm run dev`. For hosting, serve only the contents of `dist/` on a static host. The build uses relative asset paths for subdirectories.

For a standalone copy, run `npm run offline` after the build. Copy `dist/Tipon-DTR.html` to a trusted computer and open it in a browser that allows local HTML. This embeds the app, Excel library, fonts, artwork and examples. The regular build replaces the contents of `dist/`.

## Admin

Open [Admin](https://seirios-aster.github.io/tipon-dtr/demo/#admin) to manage the current session. The employee directory starts with Froneri. Under **Clients**, select or add a client and choose a cutoff before loading records. **Settings** controls grace and OT rounding. Client selection locks while files or employees are loaded. Clearing the session removes all added clients, settings and records.

For a one-person test, leave **Entire file** selected, choose **Add employee**, enter your biometric ID, name, optional daily rate, work date and shift, then save. Choose **Process DTR** and import just your own punches as Excel or CSV. Use the exact same ID and include the next day's exit for an overnight shift. Review attendance, approve or reject eligible shifts under **Overtime** and export from **Reports**. Only approved OT contributes to the optional gross estimate.

For a team, import a master or choose a dated cutoff before adding the first employee. Each employee has one schedule row per work date. Under **Schedules**, select a date cell to edit that shift. Leave both times blank for an unassigned day and use the remark field for rest days or leave. An end earlier than the start means an overnight shift.

**Save employee** updates the current tab. **Process DTR** uses the loaded master with a RAWLOGS file. **Download master** writes a new workbook of supported fields for all employees and dates, including position, rate, rate check, department and remark. Additional sheets, custom columns, formulas and formatting from the original file are not copied. Keep your original. The Admin view has no sign-in or server-side storage. Download changes before closing the tab or clearing the session.

## Process a cutoff

1. Select the client and cutoff on the same screen. **Froneri** is available by default.
2. Choose the first day for Weekly or Biweekly, any date in the desired half for Semi-monthly, or both dates for Custom. Confirm the displayed range. **Entire file** uses all work dates and is useful for trying sample data.
3. Once file import unlocks, load the client's XLSX or CSV export. Provide the schedule file for rotating shifts or assign default and per-employee weekly shifts during review. **Try sample data** uses fictional records.
4. Check the worksheet, header row, columns and date order. Preview the shifts and verify each person's hours. Approve OT individually. An ID search only filters the display.
5. Export the selected cutoff to Excel. Verify the download before choosing **Clear session**. Reloading or closing the page also discards the working data. Downloaded files stay on your device.

## Direct biometric exports

Try **Froneri → Entire file → Try sample data → Device punches and pay**. The example has a day shift, an overnight shift, a missing punch and 30 minutes of potential overtime. Match the columns, review the exception and approve OT if appropriate. Enable **Include gross pay estimate** to add pay and the daily breakdown of unpaid breaks, regular minutes after breaks and total minutes including approved OT. A held shift has blank paid-time fields.

For a device export, supply the Excel employee master through Admin or Import files and a CSV or XLSX with one row per punch. Load either first. Select **Match device columns**. Pick the worksheet and first data row, confirm the employee ID and timestamp columns, and choose a separate date column if necessary. Choose month-first or day-first explicitly for regional date strings. Use Philippine local time. The two-column template with ISO or Excel timestamps goes straight to review.

If the scanner has direction codes, select the direction column and enter the device’s actual IN and OUT values. Unknown codes stop the import. Conflicts with the matched shift boundary are held for review. For unlabeled punches, select **Infer from schedule**. Unrecognized IDs need a matching master entry. Tipon preserves scan times to the second and uses whole minutes to match the shift. Check the file against the original export and confirm the matching windows and pay rules before relying on it for payroll.

## Froneri two-file workflow

Choose the client and cutoff, then supply these files in either order. Download matching fictional examples under **Templates**.

- **Biometric file** accepts RAWLOGS with exactly two columns in order, Employee ID and Timestamp. Use Excel date-times or YYYY-MM-DD HH:MM:SS in Philippine time. Preserve adjacent scans for overnight shifts.
- **Standalone Froneri report** can replace the two-column biometric file. Upload a single A–G worksheet with repeated employee blocks. Column A holds the ID five rows above each DATE / TIME IN / TIME OUT / RAWLOGS header. B holds Excel or ISO dates. G holds the raw times separated by spaces. The app ignores existing D–F results, preserves the source row for each punch and uses the separate master for schedules. This layout is based on the example register and needs confirmation against the upstream system.
- **Employee master & schedules** accepts one Excel workbook. Employees requires Employee ID, Name and Client. Position is optional. Schedules requires Employee ID, Date, Shift start and Shift end, with optional Department and Remark. Use one row per employee per date. Leave both times blank when no shift is assigned. Keep leading zeros as text. Daily rate (PHP) and Rate check are optional and do not affect attendance.

Matching uses the same whole-minute scan windows as workbook comparison and includes employees without scans. Missing and ambiguous pairs are held. Review **Exceptions and OT** first or switch to **All dates**. Review regular overlap before break deductions and approve post-shift OT individually. Export includes the whole cutoff, even when filtered. Verify breaks and exceptions before payroll. This workflow needs no existing ALL workbook. The three-column ALL row extract remains available for comparing a completed workbook.

The separate **Schedules (.xlsx)** and **Schedules (.csv)** templates work with labeled scans or daily biometric files.

## Gross pay estimate

Excel Summary times are numeric elapsed durations such as **108h 00m**. Daily time columns marked **min** still contain minutes. Formulas that previously expected minute totals in Summary should multiply the new values by 1,440.

In the two-file Froneri review, turn on **Include gross pay estimate** to preview all employees and add a separate **Gross estimate** worksheet. Leave it off to export attendance without rates or pay. Edit **Daily rate (PHP)** in Admin before processing. Use a positive amount with up to two decimals and clear **Rate check** only after verification. Missing or flagged rates and employees without paired shifts leave pay blank. A subtotal may cover only part of the cutoff. Check held shifts, scan warnings and missing dates.

The editable examples divide each daily rate by 8 paid hours. The divisor does not cap scheduled time or move the OT threshold. A shift of up to 8 hours has no unpaid break by default. Longer shifts have a centered 60-minute break. Only its overlap with attendance is deducted. The estimate adds approved OT at 1.25× the hourly rate. Regular and OT pay are each rounded once per employee per cutoff to the nearest centavo. Rules and amounts are a snapshot. Change inputs in Tipon and export again. Confirm the rules with the client.

## Accepted inputs

| Layout | Required fields | Optional fields |
| --- | --- | --- |
| Individual scans | Employee ID, Timestamp, Event | Terminal |
| Daily rows | Employee ID, Date, Time in, Time out | Break start and end, Terminal |
| Schedule file | Employee ID, Shift start, Shift end, Unpaid minutes | Date, Rest day |

- Preserve IDs as text, including leading zeros. Use native Excel date and time cells, ISO dates or four-digit-year dates in the chosen date order. Individual events use IN, OUT, BREAK_START or BREAK_END. Check unlabeled scans with the device operator before converting them.
- Use one shift per employee per clock-in date, shorter than 24 hours. Include the next day's OUT for overnight shifts. For daily rows, an earlier time out means the next day. Files support up to 10 MB each and batches of up to 10,000 scans.
- In the schedule file, use ISO dates or native Excel dates. A blank date or * repeats the shift daily. A dated row overrides it. Enter zero for a fully paid break. A rest-day row uses Yes with blank shift times. If you provide a schedule file it must cover every employee and work date in the scans.
- Missing punches, conflicting scans, incomplete breaks and unknown schedules require correction before processing. Exact duplicate scans count once.
- When reviewing a weekly or biweekly cutoff without a configured cycle start, the first work date in the file starts the first cycle. Return to import settings to change the cycle start.

## Calculations and review

Regular minutes cover worked time within the scheduled window, capped at the scheduled duration less unpaid minutes. Recorded breaks take precedence. Otherwise, the app centers the scheduled unpaid break in the shift and deducts only the overlap with attendance. Grace changes the late flag only. Late and early exit minutes remain visible.

On the biometric import path, time worked outside the shift and on explicit rest days is potential OT. Rounding is down to a complete increment (default 30 minutes). A scheduled shift with no overlap is marked **Check shift** and receives no payable time. Verify or correct it before using the report. Only checked overtime counts toward the total. Reports include Summary, Daily, Scans and Rules sheets.

### Optional comparison with a completed register

A recognized ALL worksheet with repeated employee blocks opens a separate review. Recalculate and save the workbook in Excel first, as this reader uses cached results. The app reads A for ID, B for date, G for RAWLOGS and I/J for the schedule. D/E/V, K and L supply the workbook's recorded punches, scheduled span and OT for comparison.

The comparison matches whole-minute scans to the nearest scheduled boundary before cutoff filtering. Arrival windows are two hours either side of the start. Departure windows run from two hours before the end to twelve hours after. Repeated minutes retain original evidence. Missing, ambiguous and intervening scans are held for review. Only paired shifts with both values contribute to each comparison.

This register's OT comparison uses completed increments after shift end. Workbook checks assume 30-minute blocks. A separate scenario lets reviewers apply break minutes by shift length and approve overtime on clear matches. Held rows have no reconstructed payable hours. Verify the matching windows and rounding with the client.

## Privacy and limits

There is no login, application backend, database or browser storage of records. Input files are read in memory and stay on the device. Use a trusted copy and keep all downloads private. This is a time review tool. Estimates exclude allowances, holiday, rest-day and night premiums, and payroll deductions. There is no formal approval history. Confirm the client's rules and actual scanner format before payroll use.

### Fill an existing Excel register from device logs

Load the raw CSV or XLSX first. Choose **Use existing workbook for output** and supply a trusted, recalculated XLSX with the same employee IDs and dates as the scans. The supported ALL format has one block per employee, the ID five rows above the TIME IN header, dated rows in B, scans in G and shift times in I/J. Other client formats remain unverified.

By default, the processor uses shifts from ALL with the unpaid break set in **Time rules**. An explicit RD means a rest day. Supply a separate schedule file to override the workbook, or turn off workbook shifts to assign shifts manually. Check ID and date matches, then approve any OT and choose **Export completed workbook**.

The download is a new copy. On ALL, D/E are the actual punches, G contains scans by calendar day, I/J reflect assigned shifts, K contains net regular hours, L contains approved OT hours, V is the exit date, and W counts a matched day. The original K/L/V calculations are replaced with reviewed values. Unmatched attendance rows across the register are cleared, including dates outside the selected cutoff. Existing employee information, remarks, rates, allowance figures, other worksheets and underlying Excel data remain in this file. It is confidential and is not an anonymized report. Check those fields separately and open in Excel to recalculate dependent formulas.

### Replay a RAWLOGS extract

Load the completed register as the biometric file and choose **Download all raw scans** in the review. This private CSV contains Employee ID, Timestamp and ALL row. It includes repeats and neighboring dates needed for overnight matching. No IN or OUT labels are invented.

To test the extract, load that CSV first and choose the original comparison workbook. Select the entire file and continue to review. The CSV replaces every scan in memory. The original workbook supplies the roster, schedules, and comparison values. All rows are checked against the original ID, date and worksheet position. Held shifts are excluded from paired totals. The review export covers the selected period, while the raw download always includes the full source. Keep both files private.

## GitHub Pages

This repository publishes the root of main. Edit source.html for the application shell. Run `npm run pages` after changing the app. Commit the generated `index.html`, `staff/` and `demo/` together. The root page uses the assets in `staff/`. Keep `.nojekyll` so all Vite chunks are served. Only fictional files belong in the published builds.
