// Invite codes: 10 characters since 2026-12-22, 6 before that (those keep working). The database makes and checks them.
export const isJoinCode = (code: string) => /^(?:[A-Z0-9]{6}|[A-Z0-9]{10})$/.test(code);
// What someone typed or pasted: small letters, spaces and dashes are fine, and so is the whole invite link.
export const cleanJoinCode = (typed: string) => (/\/join\/([^/?#\s]+)/i.exec(typed)?.[1] ?? typed).replace(/[\s-]/g, "").toUpperCase();
