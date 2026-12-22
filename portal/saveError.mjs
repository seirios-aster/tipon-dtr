export function saveError(error) {
  if (error.code === "PT409" || error.code === "PGRST116")
    return "Changes weren’t saved. Another edit or an access change was detected. Reopen the latest records before editing again.";
  if (error.code === "PT424")
    return "This shift has a pending request. Resolve it before applying another change.";
  if (error.code === "PT423")
    return "That Member ID is already linked to a different biometric number for this client.";
  if (error.code === "23505")
    return "This period already exists. Open it from Cutoffs to review or replace punches.";
  if (error.code === "PT422")
    return "Check for overlapping shifts, including overnight shifts on adjacent dates.";
  if (error.code === "42501")
    return "Access denied. Check your client assignment or ask an admin to review this period.";
  return "Couldn’t save. Check your connection and try again.";
}
