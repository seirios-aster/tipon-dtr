# Tipon interface design

Tipon staff spend most of their time comparing names, shifts and punches. Keep routine work quick. Give consequential actions enough context to make a deliberate choice.

## When to ask

| Situation | Interaction |
| --- | --- |
| Manual sign-out | Ask **Sign out of Tipon?** Offer **Stay signed in** and **Sign out**. Use the blue exit icon. |
| Inactivity timeout or revoked access | End the session immediately. A dialog must never delay access checks or sign-out. |
| Delete a client | Show the saved name and explain that deletion is permanent. Require an exact match, including spaces and capitalization. Keep the confirmation disabled until the name matches. |
| Discard edits, replace punches, clear the demo or remove staff | Name what will be lost, which records are affected and what stays available. Use a warning icon and a red action. |
| Change an identifier or review an attendance decision | Show the employee, date, times or old and new values relevant to the decision. Explain its effect on the DTR. Keep OT approval separate. |
| Open a view, search, filter or save routine edits | Show the result or inline progress. Ask before leaving only when there are unsaved changes to lose. |

## Dialogs

- Use Radix UI and the shared `DialogHeading` in `Confirmation.jsx` for headings. Use `useConfirmation` for a simple choice. Use a dedicated form for a required reason, an exact name or a preview.
- Lead with a short title and one Lucide icon in a softly tinted square. Use Tipon blue for ordinary actions and red for destructive decisions. Pair color with explicit wording.
- Use `danger-action` for Remove, Delete, Unassign, Clear session and actions that reverse or reject a decision. Pair row actions with Edit using the same `quiet` button shape, dark red text and a soft red background that deepens on hover or keyboard focus. Reserve solid red for the confirmation. Keep dismissing dialogs and clearing filters neutral.
- Put the consequence first. Emphasize the affected name, ID or irreversible outcome. Keep secondary details quieter and allow long names to wrap.
- Keep the title and any close button together above the scrollable `.modal-body`. Clip the outer dialog at its rounded corners and inset the scrollbar. Check the close button at the bottom of long forms.
- Pin Cancel and the primary action in a separate `.dialog-actions` row below the scrollable body. Connect submit buttons to their form and check the last field stays reachable on small screens.
- Separate employee selection from assignment options with a divider and a labeled group. Explain the effect of each option next to its checkbox.
- Use a white surface, 20 px corners, a dimmed backdrop and responsive padding. Simple confirmations use up to 440 px. Forms and table previews can be wider. Separate actions with a fine divider and leave space between buttons.
- Use specific verbs such as **Remove staff** or **Discard changes**. Put the safe action first, such as **Keep editing**. Avoid generic OK buttons and browser JavaScript dialogs.
- Start simple confirmations on the safe action. Focus the relevant field for data entry. Escape cancels, and closing returns focus to the initiating control when it still exists. Keep actions reachable by keyboard and touch.
- Show validation near the field. Explain how to fix a mismatch, avoid flagging a valid partial entry, and announce changes to assistive technology. Keep feedback from moving the controls.

## Dropdowns

Reserve the tinted row and checkmark for the selected option. Hover changes only the text color. Use a visible outline for keyboard focus.

## Navigation and verification

Keep the current client selected after returning to the directory. Show progress in the clicked control without shifting the page. Reveal secondary actions on hover and keyboard focus, and keep them available on touchscreens.

Check desktop and 320 px layouts, long labels, keyboard focus, cancellation, errors and confirmed actions with fictional data. Verify staff and demo behavior separately. Keep the offline copy usable without a network connection.

## Dates

Use the shared Tailwind-styled calendar for date fields and ranges. Keep direct keyboard entry available. Use Philippine time for today, begin weeks on Monday and mark today with a label and a visible highlight. Keep calendar navigation independent of the DTR cutoff.

## Assignments

- Keep times aligned at the top of each row. Place the shift code and any remarks such as SH below the hours. Show RD in a neutral badge and use a dashed **+ Assign** button for empty days.
- Use blue for starts before noon and amber for later starts. Use purple and +1 whenever a shift ends the following day. Keep the color key visible below the calendar.
- In **Assign shift**, show matching dates, the employee count and reasons for skipping dates. Keep the totals beside the pinned actions. Use the same plan for the live summary and preview. Write changes only on **Apply shifts** or **Apply remarks**.
- Keep dates and employees selected when switching between shifts and remarks. Reset replacement options. Show existing and proposed remarks in the preview, including the days that will be skipped. Keep hours and codes unchanged when applying remarks.
- Use the same **Remark** dropdown for individual dates and bulk assignments. Show the text field only for **Custom remark**. Offer **No remark** only on a single date to clear its note without changing the shift.

## Motion

- Use the shared 800 ms slide for tab indicators and navigation highlights. Match the active tab’s width. Keep keyboard focus visible with a separate text underline.
- Use the shared 640 ms entrance for dialogs, menus and success icons. Start gently below the final position for dialogs and expand menus from the trigger. Close immediately.
- Update labels, errors and save state immediately. Keep table rows still. Never wait for an animation to accept input, navigate or save.
- Respect reduced motion. Verify keyboard focus and the selected state with motion disabled.
