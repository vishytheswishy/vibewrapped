/** The ticket code a request carries, if it carries one. */
export const codeIn = (request: Request): string | undefined =>
  /^Bearer ([0-9a-f]{32})$/.exec(request.headers.get("authorization") ?? "")?.[1];
