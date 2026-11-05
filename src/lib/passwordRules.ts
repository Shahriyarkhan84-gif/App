/** The checklist under the fields (design D · Simple list); the same rules `save` enforces. */
export function passwordChecks(next: string, again: string) {
  return [
    { label: 'At least 8 characters', ok: next.length >= 8 },
    { label: 'Letters and numbers', ok: /[A-Za-z]/.test(next) && /\d/.test(next) },
    { label: 'Both match', ok: next.length > 0 && next === again },
  ];
}
