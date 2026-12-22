// Invite codes: 10 characters since 2026-12-22, 6 before that (those keep working). The database makes and checks them.
export const isJoinCode = (code: string) => /^(?:[A-Z0-9]{6}|[A-Z0-9]{10})$/.test(code);
