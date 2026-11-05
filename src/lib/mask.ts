/** s••••••4@gmail.com: enough to recognise your own address, not enough to read someone else's. */
export function maskEmail(email: string) {
  const [name, domain] = email.split('@');
  if (!domain || name.length < 3) return email;
  return `${name[0]}${'•'.repeat(Math.min(name.length - 2, 8))}${name[name.length - 1]}@${domain}`;
}

/** +44747•••••03 */
export function maskPhone(phone: string) {
  return phone.length > 6 ? `${phone.slice(0, 5)}•••••${phone.slice(-2)}` : phone;
}
