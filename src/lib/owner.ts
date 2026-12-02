/** The site has one owner, identified by OWNER_EMAIL. Every "is this the owner?" check goes through here. */
export function isOwnerEmail(email: string): boolean {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return !!owner && email.trim().toLowerCase() === owner;
}
